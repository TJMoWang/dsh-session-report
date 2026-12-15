import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { englishDiagnostic } from './diagnostics.mjs';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const code = await read('web/language.js');
const html = await read('web/template.html');

test('the English dictionary covers every Chinese template label except the brand', () => {
  const dict = runInNewContext(code + '\nenglishLabels');
  const text = Array.from(html.matchAll(/>([^<>]+)</g), m => m[1]);
  const attributes = Array.from(html.matchAll(/(?:aria-label|title|placeholder)="([^"]+)"/g), m => m[1]);
  const labels = new Set([...text, ...attributes].filter(x => /\p{Script=Han}/u.test(x) && x !== '洄读'));
  assert.ok(labels.size > 35);
  assert.deepEqual([...dict.keys()].sort(), [...labels].sort());
  for (const label of labels) assert.match(dict.get(label), /[A-Za-z]/);
});

test('viewer terms have bilingual names and explanations for each report format', () => {
  const terms = runInNewContext(code + '\ntermHelp');
  const expected = [...Array.from(html.matchAll(/data-term="([^"]+)"/g), m => m[1]),
    'dsh','codex','claude','log','report','snapshot','reads','completed','same','changed','first',
    'afterCompaction','noWindow','segment','comparison','records','identified','markers','readHint',
    'readRequest','activity','experimental','calls','claudeCalls','recorded','added','total','excluded','matched',
    'wrappers','unresolved','pending','command','mcp','agent','edit','other','search'];
  for (const key of expected) {
    assert.ok(Object.hasOwn(terms,key),key);
    const [zh,en,definition,translation] = terms[key];
    assert.ok(zh && en);
    assert.match(definition,/\p{Script=Han}/u);
    assert.match(translation,/[A-Za-z]/);
    assert.doesNotMatch(en + translation,/\p{Script=Han}/u);
  }
  assert.match(terms.readHint[2],/无法确认/);
  assert.match(terms.readRequest[2],/无法确认/);
  assert.match(terms.same[2],/不能证明/);
});

test('switching language twice restores the template and ignores later user data', () => {
  const text = value => ({ nodeValue:value, parentElement:{closest:() => false} });
  const nodes = [text('打开日志')], placeholder = text('搜索文件或行号');
  const button = {};
  const doc = {
    documentElement:{},
    createTreeWalker() {
      let i = 0;
      return { nextNode:() => nodes[i++] };
    },
    querySelectorAll:() => [{getAttributeNode:name => name === 'placeholder' ? placeholder : null}],
    getElementById:() => button,
  };
  const update = runInNewContext(code + '\nconst refresh = bindLabels(doc); flag => {english = flag; refresh()}', {
    doc, NodeFilter:{SHOW_TEXT:4},
  });
  nodes.push(text('打开日志'));
  update(true);
  assert.deepEqual(nodes.map(n => n.nodeValue), ['Open log','打开日志']);
  assert.equal(placeholder.nodeValue,'Search files or lines');
  assert.equal(button.textContent,'中文');
  assert.equal(doc.documentElement.lang,'en');
  update(false);
  assert.deepEqual(nodes.map(n => n.nodeValue), ['打开日志','打开日志']);
  assert.equal(placeholder.nodeValue,'搜索文件或行号');
  assert.equal(button.textContent,'English');
  assert.equal(doc.documentElement.lang,'zh-CN');
});

test('browser diagnostics translate known numeric positions and discard unrecognized content', () => {
  assert.match(englishDiagnostic('Zstd 帧解压或校验失败（字节 351）。'), /byte 351/);
  assert.match(englishDiagnostic('第 13 行的 JSON 损坏。'), /line 13/);
  assert.match(englishDiagnostic('报告缺少重读明细，请用 --json --repeats 重新生成。'), /--json --repeats/);
  assert.doesNotMatch(englishDiagnostic('第 13 行的 JSON 损坏。 PRIVATE_LOG_TEXT'), /13|PRIVATE_LOG_TEXT/);
});
