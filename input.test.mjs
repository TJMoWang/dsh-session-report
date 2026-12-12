import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { constants, zstdCompressSync as zip } from 'node:zlib';
import { readEvents } from './input.mjs';

async function sample(t, suffix, contents) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-input-'));
  const file = join(dir, 'SECRET.' + suffix);
  t.after(async () => {
    if (contents !== undefined) await unlink(file);
    await rmdir(dir);
  });
  if (contents !== undefined) await writeFile(file, contents);
  return file;
}

const collect = file => Array.fromAsync(readEvents(file));
const checksum = { params: { [constants.ZSTD_c_checksumFlag]: 1 } };

test('JSONL includes header, BOM, blank lines, CRLF and an unterminated final line', async t => {
  const file = await sample(t, 'jsonl', '\uFEFF{"version":4}\r\n \r\n{"seq":1}');
  assert.deepEqual(await collect(file), [{ version: 4 }, { seq: 1 }]);
});

test('A UTF-8 code point and a record span multiple independent frames', async t => {
  const text = '测试'.repeat(100000);
  const row = Buffer.from(JSON.stringify({ text }));
  const at = row.indexOf('测') + 1;
  const file = await sample(t, 'jsonl.zstd', Buffer.concat([
    zip('{"type":"session"}\n'), zip(row.subarray(0, at), checksum),
    zip(row.subarray(at), checksum), zip('\n{}\n'),
  ]));
  assert.deepEqual(await collect(file), [{ type: 'session' }, { text }, {}]);
});

test('Skippable frames can contain magic bytes', async t => {
  const skip = Buffer.from('502a4d180400000028b52ffd', 'hex');
  const file = await sample(t, 'zst', Buffer.concat([zip('{}\n'), skip, zip('{"ok":1}')]));
  assert.deepEqual(await collect(file), [{}, { ok: 1 }]);
});

test('A torn last frame is rejected at every truncation offset', async t => {
  const first = zip('{}\n');
  const last = zip('{"seq":2}\n', checksum);
  const file = await sample(t, 'zstd', '');
  await assert.rejects(collect(file), /为空/);
  for (let end = 1; end < last.length; end++) {
    await writeFile(file, Buffer.concat([first, last.subarray(0, end)]));
    await assert.rejects(collect(file), /不完整/);
  }
});

test('Corruption in the middle cannot silently discard events', async t => {
  const bad = zip('{"secret":"SECRET"}\n', checksum);
  bad[bad.length - 1] ^= 1;
  const file = await sample(t, 'zst', Buffer.concat([zip('{}\n'), bad, zip('{}\n')]));
  await assert.rejects(collect(file), /^Error: Zstd 帧损坏（字节 \d+）。$/);
});

test('Malformed UTF-8, broken JSON, non-objects and file errors disclose no raw data', async t => {
  for (const [input, expected] of [
    [undefined, /读取日志失败/], [Buffer.from([0xe5]), /UTF-8/],
    ['{}\n\n{"SECRET":invalid}', /第 3 行/], ['null', /JSON 对象/],
    ['["SECRET"]', /JSON 对象/], ['"SECRET"', /JSON 对象/],
  ]) {
    const file = await sample(t, 'jsonl', input);
    await assert.rejects(collect(file), error => {
      assert.match(error.message, expected);
      assert.doesNotMatch(error.message, /SECRET|dsh-input-/);
      return true;
    });
  }
});
