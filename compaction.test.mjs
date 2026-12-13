import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from './report.mjs';

function fixture() {
  const rows = [{ type: 'session', version: 4, isSeeded: false }];
  function emit(type, data, extra) {
    const seq = rows.length - 1;
    rows.push({ type, seq, data, ...extra });
    return seq;
  }
  function begin() {
    const callId = 'read-' + rows.length;
    const seq = emit('tool/call', { name: 'read', callId, step: 1, turn: 1 });
    return (number, text = 'PRIVATE_TEXT', isError = false) =>
      emit('tool/result', {
        step: 1, turn: 1, message: { toolCallId: callId, isError },
        meta: number ? { path: '/PRIVATE_PATH', lines: [{ number, text }] } : {},
      }, { sourceEventSeqs: [seq], surfaceOp: 'append' });
  }
  function compact(error) {
    const compactionId = 'job-' + rows.length;
    emit('compaction/start', { compactionId });
    if (!error) emit('compaction/summary', { compactionId, summary: [{ text: 'PRIVATE_SUMMARY' }] });
    return emit('compaction/end', { compactionId, error }) + 1;
  }
  return { rows, begin, read: (...args) => begin()(...args), emit, compact };
}

const metrics = segments => segments.map(s =>
  [s.index, s.startSeq, s.reads, s.same, s.afterCompaction, s.fromPrevious, s.changed]);

test('failed and unfinished compactions do not create boundaries', async () => {
  const s = fixture();
  s.read(1);
  s.compact('failed');
  s.read(1);
  s.emit('compaction/start', { compactionId: 'open' });
  s.read(1);
  assert.deepEqual(metrics((await analyze(s.rows)).segments), [[0, 0, 3, 2, 0, 0, 0]]);
});

test('distinguish adjacent, distant and within-segment repeats independent of top', async () => {
  const s = fixture();
  s.read(1); s.read(2); s.read(3);
  const first = s.compact();
  s.read(1); s.read(1);
  const second = s.compact();
  s.read(1); s.read(2); s.read(3, 'changed');
  const r = await analyze(s.rows, { top: 0 });
  assert.deepEqual(metrics(r.segments), [
    [0, 0, 3, 0, 0, 0, 0],
    [1, first, 2, 2, 1, 1, 0],
    [2, second, 3, 2, 2, 1, 1],
  ]);
  assert.deepEqual(r.segments, (await analyze(s.rows)).segments);
  for (const key of ['same', 'afterCompaction', 'changed']) {
    assert.equal(r.segments.reduce((sum, segment) => sum + segment[key], 0), r.totals[key]);
  }
  assert.doesNotMatch(JSON.stringify(r), /PRIVATE_/);
});

test('count successes at result time, including missing paths, and preserve empty segments', async () => {
  const s = fixture();
  const finish = s.begin();
  const first = s.compact();
  finish(1);
  s.read();
  s.read(1, 'failed', true);
  const second = s.compact();
  const r = await analyze(s.rows);
  assert.equal(r.reads.ok, 2);
  assert.deepEqual(metrics(r.segments), [
    [0, 0, 0, 0, 0, 0, 0],
    [1, first, 2, 0, 0, 0, 0],
    [2, second, 0, 0, 0, 0, 0],
  ]);
});

test('opt-in repeat evidence uses result seqs, skips failed boundaries, and redacts text', async () => {
  const s = fixture();
  const a = s.read(11);
  const b = s.read(11);
  const start = s.compact() - 1;
  s.compact('fail');
  const end = s.compact() - 1;
  const c = s.read(11);
  const boundary = s.compact() - 1;
  const d = s.read(11);
  assert.equal((await analyze(s.rows)).repeats, undefined);
  const r = await analyze(s.rows, { top: 0, repeats: true });
  assert.equal(r.repeats.length, r.totals.same);
  assert.doesNotMatch(JSON.stringify(r), /PRIVATE_/);
  assert.deepEqual(r.repeats.map(m => [m.id, m.range, m.previousResultSeq, m.resultSeq,
    m.compactions, m.firstEndSeq, m.lastEndSeq, m.readAfterCompaction]), [
    ['F1', '11-11', a, b, 0, null, null, undefined],
    ['F1', '11-11', b, c, 2, start, end, 1],
    ['F1', '11-11', c, d, 1, boundary, boundary, 1],
  ]);
});

test('rank reads by successful return since the last completed compaction, even for a distant pair', async () => {
  const s = fixture();
  s.read(1); s.read(2);
  s.compact();
  s.read(3); s.read(4);
  const finishSecond = s.begin();
  const finishFirst = s.begin();
  const end = s.compact() - 1;
  s.read(1, 'failed', true);
  s.read(); // A successful result with no path still occupies position 1.
  const first = finishFirst(1);
  s.compact('failed');
  const local = s.read(1);
  s.emit('compaction/start', { compactionId: 'open' });
  const second = finishSecond(2);
  const r = await analyze(s.rows, { top: 0, repeats: true });
  assert.deepEqual(r.repeats.map(m => [m.resultSeq, m.compactions, m.lastEndSeq, m.readAfterCompaction]), [
    [first, 2, end, 2], [local, 0, null, undefined], [second, 2, end, 4],
  ]);
  assert.equal(Object.hasOwn(r.repeats[1], 'readAfterCompaction'), false);
  assert.deepEqual(r.files, []);
});
