import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { readEvents } from './input.mjs';
import { analyze } from './report.mjs';

const source = await readFile(new URL('./web/model.js', import.meta.url), 'utf8');
const browser = {};
runInNewContext(source, browser);
const { buildView } = browser;
const example = () => analyze(readEvents(new URL('./example.jsonl', import.meta.url)), { repeats: true });
const seqs = rows => Array.from(rows, row => row.resultSeq);

test('plain inline script maps the example to its adjacent windows', async () => {
  assert.doesNotMatch(source, /<\/script/i);
  const report = await example();
  const view = buildView(report);
  assert.equal(view.files.get('F1'), report.files[0]);
  assert.equal(view.boundaries.length, 1);
  const [b] = view.boundaries;
  assert.equal(b.index, 1);
  assert.equal(b.seq, 6);
  assert.equal(b.before, report.segments[0]);
  assert.equal(b.after, report.segments[1]);
  assert.deepEqual(seqs(b.direct), [8]);
  assert.deepEqual(seqs(b.crossing), [8]);
  assert.deepEqual(seqs(b.returning), [8]);
  assert.equal(b.crossingCount, 1);
  assert.deepEqual({ ...view.pairs[0] }, { ...report.repeats[0], from: 0, to: 1 });
});

function fixture() {
  const rows = [{ type: 'session', version: 4, isSeeded: false }];
  const emit = (type, data, extra) => rows.push({ seq: rows.length - 1, type, data, ...extra }) - 2;
  function read(number) {
    const callId = 'r' + rows.length;
    const seq = emit('tool/call', { name: 'read', callId, turn: 1, step: 1 });
    return emit('tool/result', { turn: 1, step: 1, message: { toolCallId: callId, isError: false },
      meta: { path: '/demo.txt', lines: [{ number, text: 'sample' }] } },
    { surfaceOp: 'append', sourceEventSeqs: [seq] });
  }
  function compact() {
    const compactionId = 'c' + rows.length;
    emit('compaction/start', { compactionId });
    emit('compaction/end', { compactionId });
  }
  return { rows, read, compact };
}

test('long gaps cross every boundary but return once, local repeats stay in the full list', async () => {
  const { rows, read, compact } = fixture();
  read(1); read(2); compact();
  const direct1 = read(2);
  const local = read(2);
  compact();
  const distant = read(1);
  const direct2 = read(2);
  compact();
  const report = await analyze(rows, { repeats: true, paths: true });
  report.repeats.reverse();
  const before = structuredClone(report);
  const { boundaries: [a, b, c], files, pairs } = buildView(report);
  assert.deepEqual(report, before);
  assert.equal(files.get('F1').path, '/demo.txt');
  assert.deepEqual(seqs(pairs), [direct1, local, distant, direct2]);
  assert.deepEqual(Array.from(pairs, p => p.readAfterCompaction), [1, undefined, 1, 2]);
  assert.deepEqual(Array.from(pairs, p => [p.from, p.to]), [[0, 1], [1, 1], [0, 2], [1, 2]]);
  assert.deepEqual(seqs(a.crossing), [direct1, distant]);
  assert.deepEqual(seqs(a.returning), [direct1]);
  assert.deepEqual(seqs(b.crossing), [distant, direct2]);
  assert.deepEqual(seqs(b.direct), [direct2]);
  assert.deepEqual(seqs(b.returning), [distant, direct2]);
  assert.deepEqual(seqs(c.crossing), []);
  for (const boundary of [a, b, c]) assert.equal(boundary.crossingCount, boundary.crossing.length);
});

test('no compactions and a truncated file ranking preserve local pairs by ID', async () => {
  const { rows, read } = fixture();
  read(1); read(1);
  const view = buildView(await analyze(rows, { repeats: true, top: 0 }));
  assert.equal(view.files.size, 0);
  assert.equal(view.boundaries.length, 0);
  assert.equal(view.pairs[0].id, 'F1');
  assert.equal(view.pairs[0].from, view.pairs[0].to);
});

test('older reports without read positions remain readable without inferring positions from repeat order', async () => {
  const { rows, read, compact } = fixture();
  read(1); compact(); read(2); read(1);
  const report = await analyze(rows, { repeats: true });
  delete report.repeats[0].readAfterCompaction;
  const view = buildView(report);
  assert.equal(view.boundaries[0].returning.length, 1);
  assert.equal(view.pairs[0].readAfterCompaction, undefined);
  assert.equal(Object.hasOwn(report.repeats[0], 'readAfterCompaction'), false);
});

test('reject impossible read positions, including duplicate or reversed positions in a segment', async () => {
  const { rows, read, compact } = fixture();
  read(1); read(2); compact(); read(1); read(2); read(2);
  const report = await analyze(rows, { repeats: true });
  for (const [i, value] of [[0, 0], [0, -1], [0, 1.5], [0, '1'], [0, null], [0, 4], [2, 3]]) {
    const copy = structuredClone(report);
    copy.repeats[i].readAfterCompaction = value;
    assert.throws(() => buildView(copy), undefined, 'pair ' + i + ' with position ' + JSON.stringify(value));
  }
  for (const positions of [[1, 1], [2, 1]]) {
    const copy = structuredClone(report);
    positions.forEach((value, i) => { copy.repeats[i].readAfterCompaction = value; });
    assert.throws(() => buildView(copy));
  }
});

test('reject malformed JSON structures, leaked fields and inconsistent evidence without echoing inputs', async () => {
  const valid = await example();
  for (const mutate of [
    r => delete r.repeats, r => r.repeats.pop(), r => r.segments.pop(),
    r => r.requests.read++, r => r.reads.ok++, r => r.totals.multipleReads--,
    r => r.compactions.started++, r => r.segments[1].fromPrevious--,
    r => r.files[0].same++, r => r.files[0].path = '<img src=PRIVATE>',
    r => r.files[0].id = 'constructor', r => r.files[0].path = 'PRIVATE\u0000',
    r => r.repeats[0].range = '2-1', r => r.repeats[0].id = 'PRIVATE',
    r => r.repeats[0].previousResultSeq = 6, r => r.repeats[0].resultSeq = r.events,
    r => r.repeats[0].firstEndSeq++, r => r.repeats[0].lastEndSeq = null,
    r => r.repeats[0].compactions++, r => r.repeats[0].text = 'PRIVATE',
    r => Object.defineProperty(r, '__proto__', { value: 'PRIVATE', enumerable: true }),
  ]) {
    const report = structuredClone(valid);
    mutate(report);
    assert.throws(() => buildView(report), e => /[一-龥]/.test(e.message) && !/PRIVATE/.test(e.message), String(mutate));
  }
});

test('long-distance matches are not copied into each boundary', async () => {
  const { rows, read, compact } = fixture();
  for (let i = 1; i <= 50; i++) read(i);
  for (let i = 0; i < 1000; i++) compact();
  for (let i = 1; i <= 50; i++) read(i);
  const { boundaries } = buildView(await analyze(rows, { repeats: true }));
  assert.ok(boundaries.every(b => b.crossingCount === 50 && Object.getOwnPropertyDescriptor(b, 'crossing').get));
  assert.equal(boundaries[400].crossing.length, 50);
  assert.equal(boundaries[400].returning.length, 0);
  assert.equal(boundaries.at(-1).returning.length, 50);
});
