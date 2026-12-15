import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze } from './report.mjs';

function session() {
  const rows = [{ type: 'session', version: 4, isSeeded: false }];
  function emit(type, data, extra) {
    const seq = rows.length - 1;
    rows.push({ seq, type, data, ...extra });
    return seq;
  }
  const step = { step: 1, turn: 2 };
  function start(name = 'read') {
    const callId = 'c' + rows.length;
    const seq = emit('tool/call', { ...step, name, callId, arguments: '{"file_path":"PRIVATE"}' });
    return { seq, callId };
  }
  function finish(call, meta, isError = false, code, op = 'append') {
    return emit('tool/result', { ...step, message: { isError, toolCallId: call.callId }, meta,
      error: code ? { code } : undefined }, { sourceEventSeqs: [call.seq], surfaceOp: op });
  }
  function read(meta) { return finish(start(), meta); }
  function compact(compactionId, error) {
    emit('compaction/start', { compactionId });
    if (!error) emit('compaction/summary', { compactionId, summary: [{ text: 'PRIVATE' }] });
    return emit('compaction/end', { compactionId, error });
  }
  return { rows, emit, start, finish, read, compact };
}
function window(start = 1, text = 'PRIVATE', path = '/PRIVATE/file') {
  return { path, lines: [{ number: start, text }, { number: start + 1, text: 'ok' }] };
}

test('distinguish searches, verified reads, non-executions and unknown results', async () => {
  const s = session();
  s.start('grep'); s.start('glob');
  const first = s.start();
  s.finish(s.start(), window(), true);
  s.finish(first, window());
  s.finish(first, window(), false, undefined, { op: 'replace' });
  s.finish(s.start(), null, true, 'TOOL_OUTCOME_UNKNOWN');
  s.finish(s.start(), null, true, 'ABORTED_BEFORE_DISPATCH');
  s.finish(s.start(), null, true, 'TOOL_NOT_STARTED');
  s.start();
  s.finish({ ...s.start(), callId: 'mismatch' }, window());
  s.finish(s.start(), window(), null);
  const r = await analyze(s.rows);
  assert.deepEqual(r.requests, { read: 8, grep: 1, glob: 1 });
  assert.deepEqual(r.reads, { ok: 1, failed: 1, skipped: 2, unknown: 4, noPath: 0, noWindow: 0 });
  assert.equal(r.files[0].reads, 1);
});

test('same file, distinct ranges, overlapping windows, changed text and matching returns', async () => {
  const s = session();
  s.read(window()); s.read(window(2)); s.read(window(3));
  s.compact('failed', 'error');
  s.read(window());
  s.read(window(1, 'updated'));
  s.compact('ok');
  s.read(window(1, 'updated'));
  s.read(window(1, 'updated'));
  s.emit('compaction/start', { compactionId: 'pending' });
  const r = await analyze(s.rows);
  assert.deepEqual(r.compactions, { started: 3, completed: 1, failed: 1, unfinished: 1, summaries: 1 });
  assert.deepEqual(r.totals, { files: 1, multipleReads: 1, same: 3, afterCompaction: 1, changed: 1 });
  for (const key of ['changes', 'repeats', 'readHistory']) assert.ok(!Object.hasOwn(r, key));
  assert.equal(r.files[0].reads, 7);
  assert.doesNotMatch(JSON.stringify(r), /PRIVATE/);
});

test('detailed history covers only successful known files in result order, independent of ranking and paths', async () => {
  const s = session();
  const pending = s.start();
  s.finish(s.start(), window(), true);
  s.finish(s.start(), window(), true, 'TOOL_NOT_STARTED');
  s.finish(s.start(), window(), true, 'TOOL_OUTCOME_UNKNOWN');
  s.read();
  const first = s.read(window(7, 'PRIVATE', '/other'));
  const other = s.finish(pending, window(10));
  s.finish(pending, window(10), false, undefined, 'replace');
  const incomplete = s.read({ path: '/other', lines: [] });
  const unsafe = s.read(window(Number.MAX_SAFE_INTEGER));
  const again = s.read(window(7, 'PRIVATE', '/other'));
  s.start();
  const report = await analyze(s.rows, { repeats: true, top: 0 });
  assert.deepEqual(report.files, []);
  assert.deepEqual(report.readHistory, [
    { id: 'F1', resultSeq: first, range: '7-8' },
    { id: 'F2', resultSeq: other, range: '10-11' },
    { id: 'F1', resultSeq: incomplete, range: null },
    { id: 'F2', resultSeq: unsafe, range: null },
    { id: 'F1', resultSeq: again, range: '7-8' },
  ]);
  assert.equal(report.repeats[0].previousResultSeq, first);
  assert.equal(report.readHistory.length, report.reads.ok - report.reads.noPath);
  assert.equal(report.reads.noWindow, 2);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE|\/other|[a-f0-9]{64}/);
  assert.deepEqual((await analyze(s.rows, { repeats: true, paths: true })).readHistory, report.readHistory);
});

test('changes and identical rereads follow the last successful result for the same path and range', async () => {
  const s = session();
  const a = s.read(window());
  const b = s.read(window());
  const c = s.read(window(1, 'PRIVATE_NEW'));
  const d = s.read(window(1, 'PRIVATE_NEW'));
  const first = s.compact('first');
  s.compact('failed', 'error');
  const last = s.compact('last');
  s.finish(s.start(), window(), true);
  s.start(); // No result.
  s.read(window(1, 'PRIVATE', '/other'));
  s.read({ path: '/PRIVATE/file', lines: window().lines.slice(0, 1) });
  const e = s.read(window()); // Returning to the original text is another change.
  const r = await analyze(s.rows, { top: 0, repeats: true });
  assert.deepEqual(r.repeats.map(m => [m.previousResultSeq, m.resultSeq]), [[a, b], [c, d]]);
  assert.deepEqual(r.changes, [
    { id: 'F1', range: '1-2', previousResultSeq: b, resultSeq: c,
      compactions: 0, firstEndSeq: null, lastEndSeq: null },
    { id: 'F1', range: '1-2', previousResultSeq: d, resultSeq: e,
      compactions: 2, firstEndSeq: first, lastEndSeq: last, readAfterCompaction: 3 },
  ]);
  assert.equal(r.totals.changed, 2);
  assert.equal(r.totals.afterCompaction, 0);
  assert.doesNotMatch(JSON.stringify(r), /PRIVATE|\/other|[a-f0-9]{64}/);
});

test('PTC reads use their own subcall IDs and can match native results', async () => {
  const s = session();
  for (const subCallId of ['a', 'b']) {
    const d = { subCallId, name: 'read', rootCallId: 'root', parentCallId: 'p' };
    s.emit('tool/ptc-dispatch-start', d);
    if (subCallId === 'a') s.emit('tool/ptc-dispatch', { ...d, meta: window(), isError: false });
  }
  s.read(window());
  const r = await analyze(s.rows);
  assert.equal(r.requests.read, 3);
  assert.equal(r.reads.ok, 2);
  assert.equal(r.reads.unknown, 1);
  assert.equal(r.totals.same, 1);
});

test('read order counts all successful files and nested results, excluding skipped, unknown and search calls', async () => {
  const s = session();
  s.read(window());
  s.compact('ok');
  s.finish(s.start('grep'), window());
  s.finish(s.start('glob'), window());
  s.finish(s.start(), null, true, 'TOOL_NOT_STARTED');
  s.finish(s.start(), null, true, 'TOOL_OUTCOME_UNKNOWN');
  s.read({ path: '/other', lines: [] });
  const nested = { subCallId: 'a', name: 'read', rootCallId: 'root', parentCallId: 'p' };
  s.emit('tool/ptc-dispatch-start', nested);
  s.emit('tool/ptc-dispatch', { ...nested, meta: window(5, 'new', '/other'), isError: false });
  s.read(window());
  const r = await analyze(s.rows, { repeats: true });
  assert.equal(r.segments[1].reads, 3);
  assert.deepEqual(r.readHistory.map(row => [row.id, row.range]),
    [['F1', '1-2'], ['F2', null], ['F2', '5-6'], ['F1', '1-2']]);
  assert.equal(r.repeats.length, 1);
  assert.deepEqual(r.changes, []);
  assert.equal(r.repeats[0].readAfterCompaction, 3);
});

test('absent metadata is not evidence of repetition, and top never changes totals', async () => {
  const s = session();
  s.read(); s.read({ path: 'PRIVATE', lines: [] }); s.read({ path: 'PRIVATE' });
  s.read(window()); s.read(window());
  const r = await analyze(s.rows, { top: 0 });
  assert.equal(r.reads.noPath, 1);
  assert.equal(r.reads.noWindow, 2);
  assert.equal(r.totals.files, 2);
  assert.equal(r.totals.same, 1);
  assert.deepEqual(r.files, []);
  // Both files have two reads. The one with a verified repeat sorts first.
  assert.deepEqual((await analyze(s.rows, { paths: true })).files.map(f => f.path),
    ['/PRIVATE/file', 'PRIVATE']);
});

test('reject wrong headers and incomplete event sequences', async () => {
  await assert.rejects(analyze([]), /为空/);
  await assert.rejects(analyze([{ type: 'session', version: 3 }]), /DSH v4/);
  const s = session();
  s.read(window()); s.rows.splice(1, 1);
  await assert.rejects(analyze(s.rows), /事件顺序/);
});

const run = (...args) => spawnSync(process.execPath, ['session-report.mjs', ...args], {
  cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8',
});

test('default CLI and JSON output never print the example path or content', () => {
  const plain = run('example.jsonl');
  assert.equal(plain.status, 0);
  assert.doesNotMatch(plain.stdout, /demo\.txt|SYNTHETIC/);
  const json = run('--top', '1', 'example.jsonl', '--json');
  assert.equal(json.status, 0);
  assert.doesNotMatch(json.stdout, /demo\.txt|SYNTHETIC/);
  assert.equal(JSON.parse(json.stdout).totals.afterCompaction, 1);
  assert.match(run('--paths', 'example.jsonl').stdout, /demo\.txt/);
  const expanded = run('example.jsonl', '--segments', '--repeats', '--top', '0');
  assert.equal(expanded.status, 0);
  assert.match(expanded.stdout, /来自上段/);
  assert.match(expanded.stdout, /F1\t1-1\t1\t8\t1\t6\t6/);
  assert.doesNotMatch(expanded.stdout, /demo\.txt|SYNTHETIC/);
  const [pair] = JSON.parse(run('example.jsonl', '--json', '--repeats').stdout).repeats;
  assert.equal(pair.resultSeq, 8);
  assert.equal(pair.readAfterCompaction, 1);
});

test('CLI fails without partial output, private file names or a stack trace', () => {
  for (const args of [['PRIVATE.jsonl'], ['example.jsonl', '--top', '-1'], ['--bad']]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /PRIVATE|at file:/);
  }
});
