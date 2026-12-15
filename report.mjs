import { createHash } from 'node:crypto';

// Compare returned lines, not requested offsets. The digest stays inside this run.
function windowKey(meta) {
  const lines = meta?.lines;
  if (!Array.isArray(lines) || lines.length === 0) return;
  const start = lines[0]?.number;
  if (!Number.isSafeInteger(start) || start < 1 || !Number.isSafeInteger(start + (lines.length - 1))) return;
  const hash = createHash('sha256');
  for (const [i, line] of lines.entries()) {
    if (line?.number !== start + i || typeof line.text !== 'string') return;
    hash.update(JSON.stringify(line.text)).update('\n');
  }
  return { range: start + '-' + lines.at(-1).number, digest: hash.digest('hex') };
}

function outcome(isError, code) {
  if (code === 'TOOL_OUTCOME_UNKNOWN') return 'unknown';
  if (code === 'TOOL_NOT_STARTED' || code === 'ABORTED_BEFORE_DISPATCH') return 'skipped';
  if (isError === true) return 'failed';
  return isError === false && !code ? 'ok' : 'unknown';
}

function newSegment(index, startSeq) {
  return { index, startSeq, reads: 0, same: 0, afterCompaction: 0, fromPrevious: 0, changed: 0 };
}

export async function analyze(events, { paths = false, top = 20, repeats = false } = {}) {
  const requests = { read: 0, grep: 0, glob: 0 };
  const reads = { ok: 0, failed: 0, skipped: 0, unknown: 0, noPath: 0, noWindow: 0 };
  const compactions = { started: 0, completed: 0, failed: 0, unfinished: 0, summaries: 0 };
  const pending = new Map();
  const compacting = new Set();
  const files = new Map();
  const segments = [newSegment(0, 0)];
  const matches = [], changes = [], readHistory = [];
  let seeded, count = 0;

  function start(key, data) {
    if (typeof data.name !== 'string' || !Object.hasOwn(requests, data.name)) return;
    requests[data.name]++;
    if (data.name === 'read') {
      if (pending.has(key)) throw Error('读取请求编号重复。');
      pending.set(key, { callId: data.callId, turn: data.turn, step: data.step,
        root: data.rootCallId, parent: data.parentCallId });
    }
  }

  function settle(key, data, message, seq) {
    const call = pending.get(key);
    if (!call || !message) return;
    if (key.startsWith('ptc:')) {
      if (data.name !== 'read' || data.parentCallId !== call.parent || data.rootCallId !== call.root) return;
    } else if (message.toolCallId !== call.callId || data.turn !== call.turn || data.step !== call.step) {
      return;
    }
    pending.delete(key);
    const status = outcome(message.isError, data.error?.code);
    reads[status]++;
    if (status !== 'ok') return;
    const segment = segments.at(-1);
    segment.reads++;
    const path = data.meta?.path;
    if (typeof path !== 'string' || !path) { reads.noPath++; return; }
    if (!files.has(path)) {
      files.set(path, { id: 'F' + (files.size + 1), reads: 0, same: 0,
        afterCompaction: 0, changed: 0, noWindow: 0, last: new Map() });
    }
    const file = files.get(path);
    file.reads++;
    const current = windowKey(data.meta);
    if (repeats) readHistory.push({ id: file.id, resultSeq: seq, range: current?.range ?? null });
    if (!current) { file.noWindow++; reads.noWindow++; return; }
    const prior = file.last.get(current.range);
    if (prior) {
      const same = prior.digest === current.digest;
      const kind = same ? 'same' : 'changed';
      file[kind]++;
      segment[kind]++;
      if (repeats) {
        const gap = segment.index - prior.epoch;
        (same ? matches : changes).push({
          id: file.id, range: current.range, previousResultSeq: prior.seq, resultSeq: seq,
          compactions: gap,
          // All successful results in this segment count, including other files.
          ...(gap ? { readAfterCompaction: segment.reads } : {}),
          firstEndSeq: gap ? segments[prior.epoch + 1].startSeq - 1 : null,
          lastEndSeq: gap ? segment.startSeq - 1 : null,
        });
      }
      if (same && prior.epoch < segment.index) {
        file.afterCompaction++;
        segment.afterCompaction++;
        if (prior.epoch === segment.index - 1) segment.fromPrevious++;
      }
    }
    file.last.set(current.range, { digest: current.digest, epoch: segment.index, seq });
  }

  for await (const row of events) {
    if (seeded === undefined) {
      if (row.type !== 'session' || row.version !== 4) throw Error('需要带 session 头的 DSH v4 原始日志。');
      seeded = row.isSeeded === true;
      continue;
    }
    if (row.seq !== count || typeof row.type !== 'string' || row.type === 'session') {
      throw Error('事件顺序不完整或格式有误，预期序号 ' + count + '。');
    }
    count++;
    const data = row.data ?? {};
    switch (row.type) {
      case 'tool/call':
        if (data.name === 'read' && !data.callId) throw Error('读取请求缺少调用编号。');
        start('call:' + row.seq, data);
        break;
      case 'tool/result':
        // A later replace operation can trim a result. It is not another read.
        if (row.surfaceOp === 'append' && row.sourceEventSeqs?.length === 1)
          settle('call:' + row.sourceEventSeqs[0], data, data.message, row.seq);
        break;
      case 'tool/ptc-dispatch-start':
        if (data.name === 'read' && !data.subCallId) throw Error('嵌套读取缺少调用编号。');
        start('ptc:' + data.subCallId, data);
        break;
      case 'tool/ptc-dispatch':
        settle('ptc:' + data.subCallId, data, data, row.seq);
        break;
      case 'compaction/start':
        if (!data.compactionId || compacting.has(data.compactionId)) throw Error('压缩任务编号缺失或重复。');
        compacting.add(data.compactionId);
        compactions.started++;
        break;
      case 'compaction/summary':
        compactions.summaries++;
        break;
      case 'compaction/end':
        if (!compacting.delete(data.compactionId)) throw Error('压缩结束事件缺少匹配的开始事件。');
        if (data.error !== undefined) compactions.failed++;
        else {
          compactions.completed++;
          segments.push(newSegment(compactions.completed, row.seq + 1));
        }
        break;
    }
  }
  if (seeded === undefined) throw Error('输入为空。');
  compactions.unfinished = compacting.size;
  reads.unknown += pending.size;
  const list = Array.from(files, ([path, { last, ...stats }]) =>
    paths ? { ...stats, path } : stats);
  const sum = field => list.reduce((n, item) => n + item[field], 0);
  const totals = { files: list.length, multipleReads: list.filter(f => f.reads > 1).length,
    same: sum('same'), afterCompaction: sum('afterCompaction'), changed: sum('changed') };
  list.sort((a, b) => b.reads - a.reads || b.same - a.same);
  return { events: count, seeded, requests, reads, compactions, totals, segments,
    files: list.slice(0, top), ...(repeats ? { repeats: matches, changes, readHistory } : {}) };
}
