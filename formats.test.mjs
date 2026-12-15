import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFile, mkdtemp, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { analyzeLog } from './formats.mjs';
import { analyze } from './report.mjs';
import { demoEvents } from './web/demo.mjs';
import { readEvents } from './input.mjs';
import { buildViewer } from './build-viewer.mjs';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const { buildView, rankFiles } = runInNewContext((await readFile(new URL('web/model.js',import.meta.url),'utf8')) +
  '\n({buildView,rankFiles})');
const run = (...args) => spawnSync(process.execPath,args,{cwd,encoding:'utf8'});
const from = format => readEvents(new URL('example.'+format+'.jsonl',import.meta.url));

test('DSH auto-detection preserves all statistics. File ranking includes zero-repeat files and exact IDs',async () => {
  const settings = {top:100,paths:true,repeats:true};
  const data = await analyzeLog(demoEvents(),settings);
  assert.deepEqual(data,await analyze(demoEvents(),settings));
  const files = data.files;
  const found = rankFiles(files,'reads','store.ts',true);
  assert.deepEqual(found.map(f=>[f.id,f.reads,f.same,f.afterCompaction,f.changed]),[['F3',25,10,10,1],['F30',4,0,0,1]]);
  assert.equal(rankFiles(files,'same','store.ts',false).length,0);
  assert.equal(rankFiles(files,'reads','F3',false).length,1);
  assert.equal(rankFiles(files,'reads','',true)[0].reads,26);
  assert.equal(rankFiles(files,'changed','',true)[0].changed,Math.max(...files.map(f=>f.changed)));
  assert.equal(buildView(data).pairs.filter(p=>p.id==='F3').length,10);
  assert.equal(buildView(data).pairs.filter(p=>p.id==='F30').length,0);
});

for (const format of ['codex','claude']) {
  test(format+' activity reports are anonymous, importable, and never claim a successful read',async () => {
    const report = await analyzeLog(from(format));
    assert.equal(report.format,format);
    assert.equal(report.compactions,1);
    assert.equal(report.fileCount,1);
    assert.deepEqual(report.files,[{id:'F1',count:2}]);
    assert.equal(buildView(report).activity,true);
    assert.doesNotMatch(JSON.stringify(report), /parser|sessionId|toolu_|SECRET|output|success|repeats/i);
    const truncated = await analyzeLog(from(format),{top:0});
    assert.equal(truncated.fileCount,1);
    assert.equal(buildView(truncated).files.size,0);
    const file = 'example.'+format+'.jsonl';
    const json = run('session-report.mjs',file,'--json');
    assert.equal(json.status,0,json.stderr);
    assert.deepEqual(JSON.parse(json.stdout),report);
    assert.equal(run('session-report.mjs',file,'--json','--lang','en').stdout,json.stdout);
    assert.match(run('session-report.mjs',file,'--paths').stdout,/parser\.ts/);
    assert.doesNotMatch(run('session-report.mjs',file,'--lang','en').stdout,/\p{Script=Han}|parser\.ts/u);
  });
  test(format+' snapshots retain activity counts but no source paths',async t => {
    const folder=await mkdtemp(join(tmpdir(),'session-activity-')), out=join(folder,'report.html');
    t.after(async()=>{ await unlink(out).catch(e=>{if(e.code!=='ENOENT') throw e;}); await rmdir(folder); });
    const result=run('build-viewer.mjs','--snapshot','example.'+format+'.jsonl',out);
    assert.equal(result.status,0,result.stderr);
    const html=await readFile(out,'utf8');
    const embedded=JSON.parse(html.match(/<script id="initial"[^>]*>(.*?)<\/script>/s)[1]);
    assert.deepEqual(embedded,await analyzeLog(from(format)));
    assert.equal(buildView(embedded).activity,true);
  });
}

test('Codex CLI explains the mixed total without printing IDs, paths or arguments',() => {
  const zh=run('session-report.mjs','example.codex.jsonl','--top','0');
  const en=run('session-report.mjs','example.codex.jsonl','--lang','en');
  assert.equal(zh.status,0);
  assert.equal(en.status,0);
  assert.match(zh.stdout,/操作记录 2 \+ 补计调用 1 = 活动合计 3/);
  assert.match(en.stdout,/Recorded actions 2 \+ added calls 1 = total 3/);
  assert.match(en.stdout,/Matched 1.*Wrappers 1.*Unresolved 1.*No end record 1/);
  assert.doesNotMatch(zh.stdout+en.stdout,/demo-|parser\.ts|read_file|apply_patch/);
});

test('unusable display paths never prevent the rest of the activity report from opening',async () => {
  const path = '/demo/\u202eprivate.txt';
  for (const rows of [
    [{type:'session_meta'}, {type:'event_msg',payload:{type:'item_completed',item:{
      type:'CommandExecution',parsed_cmd:[{type:'read',path}]}}}],
    [{type:'assistant',message:{content:[{type:'tool_use',id:'x',name:'Read',input:{file_path:path}}]}}]
  ]) {
    const report = await analyzeLog(rows,{paths:true});
    assert.deepEqual(report.groups,[{kind:'read',count:1}]);
    assert.equal(buildView(report).files.size,0);
  }
});

test('activity imports reject extra data, duplicate counts, invalid IDs and impossible totals',async () => {
  const data=await analyzeLog(from('claude'));
  for (const change of [
    {format:'other'}, {basis:'items'}, {fileCount:3}, {files:[{id:'F2',count:1}]},
    {groups:[...data.groups,...data.groups]}, {groups:[{kind:'PRIVATE',count:3}]},
    {files:[{id:'F1',count:4}]}, {files:[{id:'F1',count:1,path:'<path>'}]},
    {files:[{id:'F1',count:1,extra:'PRIVATE'}]}, {other:'PRIVATE'},
  ]) assert.throws(()=>buildView({...data,...change}),/活动报告/);
  await assert.rejects(analyzeLog([{type:'not-a-log',secret:'PRIVATE'}]),/不支持/);
  await assert.rejects(analyzeLog([]),/输入为空/);
});

test('Codex mixed imports validate actions and calls independently, preserving older reports', () => {
  const report = {format:'codex',basis:'mixed',events:9,compactions:0,
    groups:[{kind:'command',count:10},{kind:'read',count:1}],files:[],fileCount:1};
  const counts = {recorded:10,added:1,matched:2,unresolved:1,wrappers:1,pending:1};
  const mixed = {...report,reconciliation:counts};
  assert.equal(buildView(mixed).activity,true); // More parsed actions than rows.
  for (const basis of ['items','calls']) {
    assert.equal(buildView({...report,basis,events:30}).activity,true);
    assert.throws(() => buildView({...mixed,basis}),/活动报告/);
  }
  const reject = data => assert.throws(() => buildView(data),{message:'活动报告字段缺失或无效。'});
  reject(report);
  reject({...mixed,format:'claude'});
  reject({...mixed,events:8});
  const unmatched = {...report,events:6,reconciliation:{...counts,matched:0}};
  assert.equal(buildView(unmatched).activity,true);
  reject({...unmatched,events:5});
  reject({...mixed,reconciliation:null});
  for (const key of Object.keys(counts)) {
    const copy = {...counts};
    delete copy[key];
    reject({...report,reconciliation:copy});
  }
  for (const changes of [
    {extra:'PRIVATE'}, {pending:'PRIVATE'}, {wrappers:0.5}, {unresolved:-1},
    {added:0}, {recorded:9}, {recorded:0,added:11,matched:0},
    {recorded:1,added:10,matched:2},
    {recorded:11,added:0,matched:0,unresolved:0,wrappers:0,pending:0},
  ]) reject({...report,events:30,reconciliation:{...counts,...changes}});
});

test('the shipped worker parses both activity formats with the same result as the CLI',async () => {
  const html=await buildViewer();
  const worker=html.match(/<script id="worker-src"[^>]*>([\s\S]*?)<\/script>/)[1];
  const self={postMessage(data){this.result=structuredClone(data)}};
  runInNewContext(worker,{self,TextEncoder,TextDecoder});
  for (const format of ['codex','claude']) {
    const text=await readFile(new URL('example.'+format+'.jsonl',import.meta.url),'utf8');
    await self.onmessage({data:{text}});
    assert.deepEqual(self.result.report,await analyzeLog(from(format),{paths:true}));
  }
});
