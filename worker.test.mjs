import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { zstdCompressSync as zip, constants } from 'node:zlib';
import { analyze } from './report.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const worker = [
  read('./web/vendor/zstd.js'),
  read('./report.mjs').replace(/^import .*$/gm, '').replace(/^export /gm, ''),
  ...['codex.mjs','claude.mjs','formats.mjs'].map(name => read(name).replace(/^import .*$/gm,'').replace(/^export /gm,'')),
  read('./web/worker.js'),
].join('\n');
const sample = read('./example.jsonl').replaceAll('SYNTHETIC', '合成数据');
const expected = await analyze(sample.trim().split('\n').map(JSON.parse), {
  top: Number.MAX_SAFE_INTEGER, paths: true, repeats: true,
});
const checked = { params: { [constants.ZSTD_c_checksumFlag]: 1 } };

function startWorker(options = {}) {
  const messages = [];
  const self = { postMessage(value) { messages.push(structuredClone(value)); } };
  const hash = runInNewContext(worker + '\ncreateHash', { self, atob, TextEncoder, TextDecoder, ...options });
  const send = async data => {
    messages.length = 0;
    await self.onmessage({ data });
    const last = messages.pop();
    let progress = 0;
    for (const message of messages) {
      assert.ok(message.progress > progress && message.progress <= 1);
      progress = message.progress;
    }
    return last;
  };
  return {
    hash, send,
    fromFile: (data, suffix = 'jsonl.zstd') => send({ file: new File([data], 'SECRET.' + suffix) }),
  };
}

test('Worker SHA-256 matches Node across UTF-8 and SHA block boundaries', () => {
  const { hash } = startWorker();
  for (const value of ['', 'abc', ...[55,56,63,64,65,1000].map(n => 'x'.repeat(n)), sample]) {
    const pivot = Math.floor(value.length / 2);
    const actual = hash('sha256').update(value.slice(0, pivot)).update(value.slice(pivot)).digest('hex');
    assert.equal(actual, createHash('sha256').update(value).digest('hex'));
  }
});

test('Text and plain file both match Node without WebAssembly', async () => {
  const { send, fromFile } = startWorker({ WebAssembly: undefined });
  assert.deepEqual(await send({ text: sample }), { report: expected });
  assert.deepEqual(await fromFile('\uFEFF\n' + sample.trim().replaceAll('\n','\r\n'), 'jsonl'), { report: expected });
  assert.match((await fromFile(zip(sample))).error, /WebAssembly/);
});

test('Worker separates changed lines from identical rereads without exposing either text', async () => {
  const rows = sample.trim().split('\n').map(JSON.parse);
  rows.at(-1).data.meta.lines[0].text = 'SECRET';
  const { report } = await startWorker().fromFile(zip(rows.map(row => JSON.stringify(row)).join('\n')));
  assert.deepEqual(report.repeats, []);
  assert.deepEqual(report.readHistory, [
    { id:'F1', resultSeq:1, range:'1-1' }, { id:'F1', resultSeq:3, range:'2-2' },
    { id:'F1', resultSeq:8, range:'1-1' },
  ]);
  assert.deepEqual(report.changes, [{ id: 'F1', range: '1-1', previousResultSeq: 1, resultSeq: 8,
    compactions: 1, firstEndSeq: 6, lastEndSeq: 6, readAfterCompaction: 1 }]);
  assert.doesNotMatch(JSON.stringify(report), /合成数据|SECRET/);
});

test('Many Zstd frames can split JSON records and UTF-8 code points', async () => {
  const { fromFile } = startWorker();
  const bytes = Buffer.from(sample.trim());
  const frames = [Buffer.from('502a4d180400000028b52ffd', 'hex')];
  const split = bytes.indexOf('合') + 1;
  assert.ok(split > 0);
  frames.push(zip(bytes.subarray(0, split), checked));
  for (let i = split; i < bytes.length; i += 12) frames.push(zip(bytes.subarray(i, i + 12), checked));
  assert.deepEqual(await fromFile(Buffer.concat(frames)), { report: expected });
  assert.deepEqual(await fromFile(zip(sample), 'ZST'), { report: expected });
});

test('Streaming frame with no output size and large uncompressed blocks', async () => {
  const { fromFile } = startWorker();
  const content = '\n' + ' '.repeat(1024 * 1024 + 2) + sample;
  const noSize = zip(content, { params: { ...checked.params, [constants.ZSTD_c_contentSizeFlag]: 0 } });
  assert.deepEqual(await fromFile(noSize), { report: expected });
  assert.deepEqual(await fromFile(content, 'jsonl'), { report: expected });
});

test('Bad checksums, truncated final frames and invalid UTF-8 fail without partial reports', async () => {
  const { fromFile } = startWorker();
  const last = zip('{}\n', checked);
  const broken = Buffer.from(last);
  broken[broken.length - 1] ^= 1;
  for (const chunk of [broken, last.subarray(0, 2), last.subarray(0, -1), zip(Buffer.from([0xe4]))]) {
    const result = await fromFile(Buffer.concat([zip(sample), chunk]));
    assert.deepEqual(Object.keys(result), ['error']);
    assert.match(result.error, /Zstd|UTF-8/);
    assert.doesNotMatch(result.error, /SECRET/);
  }
});

test('Worker does not leak raw JSON, log paths, or engine errors', async () => {
  const { fromFile, send } = startWorker();
  for (const input of ['{"SECRET":', '["SECRET"]', '{"type":"session","version":"SECRET"}', '{}', '']) {
    const result = await fromFile(input, 'jsonl');
    assert.deepEqual(Object.keys(result), ['error']);
    assert.doesNotMatch(result.error, /SECRET/);
  }
  const result = await send({ file: {
    name: 'SECRET.zst', size: 1, arrayBuffer() { throw Error('SECRET'); },
  } });
  assert.deepEqual(Object.keys(result), ['error']);
  assert.doesNotMatch(result.error, /SECRET/);
});
