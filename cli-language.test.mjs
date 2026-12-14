import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoEvents } from './web/demo.mjs';

const run = (...args) => spawnSync(process.execPath, ['session-report.mjs', ...args], {
  cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8',
});
function output(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  return result.stdout;
}

test('help uses Chinese by default and accepts --lang en before or after help', () => {
  const zh = output('--help');
  assert.match(zh, /会话体检/);
  assert.equal(output('--lang', 'zh', '-h'), zh);
  const en = output('--help', '--lang', 'en');
  assert.equal(output('--lang', 'en', '-h'), en);
  for (const flag of ['--lang', '--top', '--segments', '--repeats', '--paths', '--json']) {
    assert.ok(en.includes(flag) && zh.includes(flag));
  }
  assert.match(en, /DSH Session Report/);
  assert.doesNotMatch(en, /\p{Script=Han}/u);
});

test('English translates summaries, headings and path warning while preserving anonymous defaults', () => {
  const args = ['example.jsonl', '--segments', '--repeats'];
  const zh = output(...args);
  assert.equal(output(...args, '--lang', 'zh'), zh);
  const en = output(...args, '--lang', 'en');
  assert.match(en, /Read requests 3/);
  assert.match(en, /Identical rereads 1/);
  assert.match(en, /Previous segment/);
  assert.match(en, /Successful read # after last compaction/);
  assert.match(en, /F1\t1-1\t1\t8\t1\t6\t6\t1$/m);
  assert.match(zh, /末次压缩后第几次成功读取/);
  assert.doesNotMatch(en, /demo\.txt|SYNTHETIC|\p{Script=Han}/u);
  const paths = output('--lang', 'en', '--paths', ...args);
  assert.match(paths, /keep private/);
  assert.match(paths, /demo\.txt/);
  assert.doesNotMatch(paths, /SYNTHETIC|\p{Script=Han}/u);
});

test('DSH lists changed results separately from identical rereads even with no ranking', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-changes-'));
  const file = join(dir, 'demo.jsonl');
  t.after(async () => { await unlink(file); await rmdir(dir); });
  await writeFile(file, demoEvents().map(row => JSON.stringify(row)).join('\n'));
  const args = [file, '--top', '0'];
  assert.doesNotMatch(output(...args), /重读明细|已变明细/);
  for (const [lang, heading] of [['zh', '同行已变明细'], ['en', 'Changed text for the same lines']]) {
    const text = output(...args, '--repeats', '--lang', lang);
    const [before, after] = text.split(heading);
    assert.doesNotMatch(text, /store\.ts|SYNTHETIC/);
    assert.equal(before.match(/^F\d+\t/gm).length, 93);
    assert.equal(after.match(/^F\d+\t/gm).length, 6);
    assert.match(after, /^F30\t22-46\t367\t369\t0\t-\t-\t-$/m);
  }
});

test('language never changes JSON or its redaction', () => {
  const args = ['example.jsonl', '--repeats', '--json', '--top', '0'];
  const json = output(...args);
  assert.equal(output('--lang', 'en', ...args), json);
  assert.equal(output(...args, '--lang', 'zh'), json);
  const report = JSON.parse(json);
  assert.deepEqual(report.files, []);
  assert.equal(report.repeats[0].resultSeq, 8);
  assert.doesNotMatch(json, /demo\.txt|SYNTHETIC/);
});

test('English diagnostics preserve location details without echoing file names or input', () => {
  for (const [args, expected] of [
    [[], /DSH Session Report/],
    [['--bad'], /Invalid arguments/],
    [['example.jsonl', '--top', '-1'], /non-negative integer/],
    [['PRIVATE-missing.jsonl', '--json'], /Cannot read the log/],
    [['session-report.mjs'], /Invalid JSON on line 1/],
  ]) {
    const r = run(...args, '--lang', 'en');
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, expected);
    assert.doesNotMatch(r.stderr, /PRIVATE|readEvents|at file:|\p{Script=Han}/u);
  }
});

test('reject unsupported, missing or duplicate language options', () => {
  for (const flags of [['--lang'], ['--lang', 'PRIVATE'], ['--lang', 'en', '--lang', 'zh']]) {
    const r = run('example.jsonl', ...flags);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /--lang/);
    assert.doesNotMatch(r.stderr, /PRIVATE/);
  }
});
