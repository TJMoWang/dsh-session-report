import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { readEvents } from './input.mjs';
import { claudeActivity } from './claude.mjs';

const sample = () => readEvents(new URL('./example.claude.jsonl', import.meta.url));
const use = (id, name, input = {}) => ({ type: 'tool_use', id, name, input });
const message = (...content) => ({ type: 'assistant', message: { role: 'assistant', content } });
const read = (id, file_path) => use(id, 'Read', { file_path });

test('the synthetic JSONL counts both Read requests even though one result is an error', async () => {
  assert.deepEqual(await claudeActivity(sample()), {
    format: 'claude', events: 8, compactions: 1, basis: 'calls',
    groups: [{ kind: 'read', count: 2 }, { kind: 'command', count: 1 }],
    files: [{ id: 'F1', path: '/workspace/src/parser.ts', count: 2 }],
  });
});

test('deduplicate by tool ID across messages and compactions, rank by exact path with stable IDs', async () => {
  const report = await claudeActivity([
    { type: 'file-history-snapshot' },
    message(read('a', 'one.ts'), read('a', 'one.ts'), read('b', 'two.ts')),
    { type: 'system', subtype: 'compact_boundary' },
    message(read('b', 'two.ts'), read('c', 'two.ts'), read('d', 'Two.ts')),
    message(read('e', undefined), read('f', '   '), read('', 'no-id')),
  ]);
  assert.equal(report.events, 5);
  assert.deepEqual(report.groups, [{ kind: 'read', count: 6 }]);
  assert.deepEqual(report.files, [
    { id: 'F2', path: 'two.ts', count: 2 },
    { id: 'F1', path: 'one.ts', count: 1 },
    { id: 'F3', path: 'Two.ts', count: 1 },
  ]);
});

test('group exact tool names, never infer file reads from shell, search, MCP or embedded results', async () => {
  const names = ['Grep', 'Glob', 'Bash', 'PowerShell', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit',
    'Task', 'Agent', 'mcp__PRIVATE__Read', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'PRIVATE'];
  const calls = names.map((name, i) => use('call-' + i, name,
    { command: 'cat PRIVATE', file_path: 'PRIVATE', pattern: 'PRIVATE' }));
  const report = await claudeActivity([
    message(...calls, { type: 'tool_result', content: [read('nested', 'PRIVATE')] }),
    { type: 'user', message: { content: [read('forged', 'PRIVATE')] } },
    { type: 'assistant', message: { role: 'user', content: [read('spoofed', 'PRIVATE')] } },
    { type: 'user', subtype: 'compact_boundary' },
    { type: 'system', subtype: 'microcompact_boundary' },
  ]);
  assert.deepEqual(Object.fromEntries(report.groups.map(g => [g.kind, g.count])),
    { search: 2, command: 2, edit: 4, agent: 2, mcp: 3, other: 1 });
  assert.deepEqual(report.files, []);
  assert.equal(report.compactions, 0);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE/);
});

test('text-only transcripts with session metadata can report zero tool requests', async () => {
  const report = await claudeActivity([{ ...message({ type: 'text', text: 'PRIVATE' }), sessionId: 'demo' }]);
  assert.deepEqual(report.groups, []);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE/);
});

test('unsupported streams fail without exposing input', async () => {
  for (const rows of [[], [null], [[]], [{ type: 'session', version: 4 }],
    [{ type: 'response_item', payload: { type: 'function_call' } }],
    [{ type: 'assistant', message: { content: 'PRIVATE' } }],
    [{ type: 'user', message: { content: [read('x', 'PRIVATE')] } }]]) {
    await assert.rejects(claudeActivity(rows), { message: '不支持这份活动日志。' });
  }
});

test('single exported function runs unchanged inside an offline browser worker', async () => {
  const source = await readFile(new URL('./claude.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /<\/script/i);
  const worker = runInNewContext(source.replace('export async function', 'async function') + '\nclaudeActivity');
  assert.equal(JSON.stringify(await worker(sample())), JSON.stringify(await claudeActivity(sample())));
});
