import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises';
import { Script, runInNewContext } from 'node:vm';
import { demoEvents } from './web/demo.mjs';
import { analyze } from './report.mjs';
import { buildViewer } from './build-viewer.mjs';

const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const view = runInNewContext((await read('web/model.js')) + '\nbuildView');
const build = (...args) => spawnSync(process.execPath, [
  fileURLToPath(new URL('build-viewer.mjs',import.meta.url)), '--snapshot', ...args,
], { encoding: 'utf8' });

async function checkLicenses(html) {
  const normalize = text => text.replaceAll('\r\n', '\n').trim();
  const license = normalize(await read('LICENSE'));
  const vendor = normalize(await read('web/vendor/LICENSE.zstddec'));
  const page = normalize(html);
  assert.ok(Buffer.from(page).subarray(0, 1024).includes('<meta charset="utf-8">'));
  assert.match(license, /^MIT License\n\nCopyright \(c\) 2026 TJMoWang\n/);
  assert.ok(page.includes('<!--\n' + license + '\n-->'), 'project MIT notice missing');
  assert.ok(page.includes(vendor), 'zstddec MIT and Zstandard BSD notices missing');
}

test('the standalone viewer carries the project and third-party licenses', async () => {
  await checkLicenses(await buildViewer());
});

test('the walkthrough uses measured data from the bundled synthetic session', async () => {
  const model = view(await analyze(demoEvents(), { repeats:true, top:100, paths:true }));
  const peak = model.boundaries.reduce((a,b) => a.crossingCount >= b.crossingCount ? a : b);
  assert.equal(peak.index, 9);
  assert.equal(peak.direct.length, 6);
  assert.equal(peak.crossingCount, 9);
  const first = peak.direct[0];
  assert.equal(model.files.get(first.id).path, 'src/parser.ts');
  assert.deepEqual([first.previousResultSeq,peak.seq,first.resultSeq],[229,252,254]);
  assert.equal(first.readAfterCompaction,1);
  const store = model.pairs.filter(m => m.id === 'F3');
  assert.equal(store.find(m => m.resultSeq === 24).readAfterCompaction,3);
  assert.deepEqual(Array.from(store.filter(m => m.readAfterCompaction === 1),m => m.resultSeq),[136,318]);
  assert.equal(model.files.get('F30').changed,1);
  assert.deepEqual(Array.from(model.history.get('F30'), m =>
    [m.resultSeq, m.range, m.segment, m.kind, m.previousResultSeq]), [
    [179,'11-18',6,'first',undefined], [367,'22-46',12,'first',undefined],
    [369,'22-46',12,'changed',367], [576,'50-72',19,'first',undefined],
  ]);
  assert.equal(model.history.get('F3').length,25);
  assert.equal(model.pairs.length,93);
  assert.equal(model.changes.length,6);
  assert.deepEqual(Array.from(model.changes.filter(m => ['F3','F30'].includes(m.id)),
    m => [m.id,m.range,m.previousResultSeq,m.resultSeq,m.compactions]), [
    ['F3','219-227',13,15,0], ['F30','22-46',367,369,0],
  ]);
});

test('a self-contained snapshot is anonymous, valid and never overwrites an existing file', async t => {
  const dir = await mkdtemp(join(tmpdir(),'viewer-'));
  const input = join(dir,'SECRET.jsonl'), out = join(dir,'report.html');
  t.after(async () => {
    for (const f of [input,out]) await unlink(f).catch(e=>{if(e.code!=='ENOENT') throw e});
    await rmdir(dir);
  });
  await writeFile(input,(await read('example.jsonl')).replaceAll('demo.txt','SECRET_PATH').replaceAll('SYNTHETIC','SECRET_TEXT'));
  assert.equal(build(input,out).status,0);
  const html = await readFile(out,'utf8');
  await checkLicenses(html);
  assert.doesNotMatch(html,/SECRET_|SECRET\.jsonl|<script[^>]+src=|\/\* (?:CODE|WORKER|STYLES|SAMPLE|INITIAL) \*\//);
  assert.match(html,/connect-src 'none'/);
  const scripts = Array.from(html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g),m=>m[1]);
  assert.equal(scripts.length,4);
  assert.equal(view(JSON.parse(scripts[0])).boundaries.length,23);
  const snapshot = JSON.parse(scripts[1]);
  assert.equal(view(snapshot).pairs.length,1);
  assert.equal(snapshot.readHistory.length,snapshot.reads.ok - snapshot.reads.noPath);
  for (const row of snapshot.readHistory) assert.deepEqual(Object.keys(row).sort(),['id','range','resultSeq']);
  for (const code of scripts.slice(2)) new Script(code);
  await writeFile(input,demoEvents().map(row=>JSON.stringify(row)).join('\n'));
  assert.equal(build(input,out).status,1);
  assert.equal(await readFile(out,'utf8'),html);
  await writeFile(input,'SECRET_TEXT');
  const bad=build(input,join(dir,'bad.html'));
  assert.equal(bad.status,1);
  assert.doesNotMatch(bad.stderr,/SECRET/);
});
