import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { codexActivity } from './codex.mjs';
import { readEvents } from './input.mjs';

const header = { type: 'session_meta', payload: { id: 'synthetic' } };
const event = item => ({ type: 'event_msg', payload: { type: 'item_completed', item } });
const response = payload => ({ type: 'response_item', payload });
const run = (...rows) => codexActivity([header, ...rows]);
const command = (...parsed_cmd) => event({ type: 'CommandExecution', parsed_cmd });
const read = path => ({ type: 'read', path });
const counts = result => Object.fromEntries(result.groups.map(g => [g.kind, g.count]));
const call = (id, name, args = {}) => response({
  type: 'function_call', call_id: id, name, arguments: JSON.stringify(args),
});
const output = id => response({ type: 'function_call_output', call_id: id, output: 'PRIVATE_OUTPUT' });

test('Codex synthetic stream and inlined browser implementation agree', async () => {
  const demo = new URL('./example.codex.jsonl', import.meta.url);
  const expected = {
    format: 'codex', events: 12, compactions: 1, basis: 'mixed',
    reconciliation: { recorded: 2, added: 1, matched: 1, unresolved: 1, wrappers: 1, pending: 1 },
    groups: [{ kind: 'edit', count: 1 }, { kind: 'read', count: 2 }],
    files: [{ id: 'F1', path: '/demo/src/parser.ts', count: 2 }],
  };
  assert.deepEqual(await codexActivity(readEvents(demo)), expected);
  const source = await readFile(new URL('./codex.mjs', import.meta.url), 'utf8');
  const browser = runInNewContext(source.replace('export async function', 'async function') + '\ncodexActivity');
  assert.deepEqual(structuredClone(await browser(readEvents(demo))), expected);
});

test('One operation per parsed action, stable first-seen IDs, no messages or duplicated native calls', async () => {
  const image = event({ type: 'ImageView', id: 'image', path: 'PRIVATE_IMAGE' });
  const report = await run(
    call('a', 'read_file', { path: 'PRIVATE_EXTRA' }), output('a'),
    command(read('/a'), read('/b'), { type: 'search', query: 'PRIVATE_QUERY' }),
    command(read('/b'), read('/b'), { type: 'unknown', cmd: 'PRIVATE_CMD' }),
    event({ type: 'CommandExecution', status: 'failed' }),
    event({ type: 'McpToolCall', tool: 'PRIVATE_TOOL', status: 'failed' }),
    event({ type: 'FileChange', changes: [{ path: 'PRIVATE_EDIT' }] }),
    event({ type: 'SubAgentActivity', kind: 'PRIVATE_AGENT' }),
    event({ type: 'Reasoning' }), event({ type: 'AgentMessage' }), event({ type: 'UserMessage' }),
    image, image, call('b', 'apply_patch'), output('b'),
  );
  assert.equal(report.basis, 'mixed');
  assert.deepEqual(report.reconciliation, { recorded: 11, added: 0, matched: 0, unresolved: 2, wrappers: 0, pending: 0 });
  assert.deepEqual(counts(report), { command: 2, edit: 1, mcp: 1, agent: 1, other: 1, read: 4, search: 1 });
  assert.deepEqual(report.files, [{ id: 'F2', path: '/b', count: 3 }, { id: 'F1', path: '/a', count: 1 }]);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE/);
});

test('Mixed logs match by ID in either order and keep distinct runs of the same command', async () => {
  const cmd = { cmd: "Get-Content '/demo'" };
  const items = [
    event({ type: 'AgentMessage', id: 'a' }), event({ type: 'ContextCompaction', id: 'a' }),
    event({ type: 'CommandExecution', id: 'a', parsed_cmd: [read('/demo')] }),
    event({ type: 'FileChange', id: 'item-edit', call_id: 'patch' }),
  ];
  const calls = [
    call('a', 'exec_command', cmd), call('b', 'exec_command', cmd),
    call('patch', 'apply_patch'), output('b'), output('patch'), output('a'), output('b'),
  ];
  const report = await run(...items, ...calls);
  assert.deepEqual(await run(...calls, ...items), report);
  assert.equal(report.basis, 'mixed');
  assert.equal(report.compactions, 1);
  assert.deepEqual(report.reconciliation, { recorded: 2, added: 1, matched: 2, unresolved: 0, wrappers: 0, pending: 0 });
  assert.deepEqual(counts(report), { edit: 1, read: 2 });
  assert.deepEqual(report.files, [{ id: 'F1', path: '/demo', count: 2 }]);
});

test('Mixed logs keep unlinked same-kind records, missing call IDs and kind conflicts unresolved', async () => {
  const report = await run(
    event({ type: 'CommandExecution', id: 'item-id', parsed_cmd: [read('/demo')] }),
    call('unlinked', 'read_file', { path: '/demo' }), output('unlinked'),
    event({ type: 'McpToolCall', id: 'conflict' }),
    call('conflict', 'apply_patch'), output('conflict'),
    response({ type: 'function_call', id: 'response-id', name: 'spawn_agent', status: 'completed' }),
  );
  assert.deepEqual(report.reconciliation, { recorded: 2, added: 0, matched: 0, unresolved: 3, wrappers: 0, pending: 0 });
  assert.deepEqual(counts(report), { mcp: 1, read: 1 });
  assert.deepEqual(report.files, [{ id: 'F1', path: '/demo', count: 1 }]);
});

test('Mixed logs separate wrappers and pending calls from terminal direct tools', async () => {
  const report = await run(
    event({ type: 'FileChange', id: 'change' }),
    response({ type: 'custom_tool_call', call_id: 'outer', name: 'exec', input: 'PRIVATE' }),
    response({ type: 'custom_tool_call_output', call_id: 'outer' }),
    response({ type: 'function_call', namespace: 'functions', name: 'wait', call_id: 'wait' }), output('wait'),
    response({ type: 'function_call', namespace: 'mcp__demo', name: 'exec', call_id: 'm', status: 'failed' }),
    response({ type: 'function_call', name: 'wait_agent', call_id: 'w', status: 'cancelled' }),
    call('r', 'read_file', { path: '/PRIVATE_PENDING' }),
    response({ type: 'custom_tool_call_output', call_id: 'r' }), output('orphan'),
  );
  assert.deepEqual(report.reconciliation, { recorded: 1, added: 2, matched: 0, unresolved: 0, wrappers: 2, pending: 1 });
  assert.deepEqual(counts(report), { edit: 1, mcp: 1, agent: 1 });
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE|outer|orphan/);
});

test('An item with multiple parsed actions covers one call, preserving file IDs before additional reads', async () => {
  const shell = event({ type:'CommandExecution', id:'local', call_id:'cmd',
    parsed_cmd:[read('/first'),read('/second'),{type:'search'}] });
  const report = await run(call('extra','read_file',{path:'/third'}), output('extra'),
    shell, shell, call('cmd','exec_command'), output('cmd'),
    call('extra','read_file',{path:'/third'}), output('extra'));
  assert.deepEqual(counts(report),{read:3,search:1});
  assert.deepEqual(report.files.map(f => [f.id,f.path]),[['F1','/first'],['F2','/second'],['F3','/third']]);
  assert.deepEqual(report.reconciliation,{recorded:3,added:1,matched:1,unresolved:0,wrappers:0,pending:0});
});

test('One parent call can carry two distinct completed items', async () => {
  const part = id => event({type:'CommandExecution', id, call_id:'parent', parsed_cmd:[read('/demo')]});
  const report = await run(call('parent','exec_command'),part('a'),part('b'),part('a'),output('parent'));
  assert.deepEqual(report.reconciliation,{recorded:2,added:0,matched:1,unresolved:0,wrappers:0,pending:0});
  assert.deepEqual(report.files,[{id:'F1',path:'/demo',count:2}]);
});

test('Conflicting records stay unresolved and never expose a disputed path', async () => {
  const report = await run(event({type:'FileChange',id:'edit'}),
    call('x','read_file',{path:'/PRIVATE1'}), call('x','read_file',{path:'/PRIVATE2'}), output('x'),
    call('y','read_file',{path:'/PRIVATE3'}),output('y'),
    event({type:'CommandExecution',id:'y'}), event({type:'FileChange',id:'y'}),
    response({type:'function_call',name:'exec',namespace:'other',call_id:'z',status:'completed'}));
  assert.deepEqual(report.reconciliation,{recorded:2,added:0,matched:0,unresolved:3,wrappers:0,pending:0});
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE/);
});

test('Standalone agent completion notifications do not swallow direct list requests', async () => {
  const report = await run(event({type:'SubAgentActivity',kind:'completed',id:'notification'}),
    call('list','list_agents'),output('list'));
  assert.deepEqual(counts(report),{agent:2});
  assert.equal(report.reconciliation.added,1);
});

test('Compacted records take precedence over ContextCompaction mirrors', async () => {
  const compact = event({ type: 'ContextCompaction', id: 'x' });
  const another = event({ type: 'ContextCompaction', id: 'y' });
  assert.equal((await run(compact, compact, another)).compactions, 2);
  assert.equal((await run(compact, another, { type: 'compacted' })).compactions, 1);
  assert.equal((await run(compact, { type: 'compacted' }, { type: 'compacted' })).compactions, 2);
});

test('Fallback pairs tool outputs once, never evaluates inputs, and skips pending calls', async () => {
  const report = await run(
    event({ type: 'Reasoning' }), event({ type: 'ContextCompaction' }),
    call('a', 'read_file', { path: '/demo' }), output('a'), output('a'),
    call('b', 'mcp__PRIVATE__tool'), output('b'),
    call('c', 'spawn_agent'), output('c'),
    call('d', 'exec_command', { cmd: 'PRIVATE' }), output('d'),
    call('e', 'read_file', { path: 'PRIVATE_UNFINISHED' }),
    response({ type: 'custom_tool_call', call_id: 'patch', name: 'apply_patch', input: 'PRIVATE_PATCH' }),
    output('patch'), response({ type: 'custom_tool_call_output', call_id: 'patch' }),
    response({ type: 'custom_tool_call', call_id: 'f', name: 'PRIVATE', status: 'completed', input: 'throw Error()' }),
    response({ type: 'custom_tool_call_output', call_id: 'f' }),
    response({ type: 'web_search_call', status: 'completed' }), output('orphan'),
  );
  assert.equal(report.basis, 'calls');
  assert.deepEqual(counts(report), { command: 1, edit: 1, mcp: 1, agent: 1, other: 1, read: 1, search: 1 });
  assert.deepEqual(report.files, [{ id: 'F1', path: '/demo', count: 1 }]);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE/);
});

test('Parallel call output order does not affect IDs or tie order', async () => {
  const report = await run(
    call('a', 'read_file', { path: '/a' }), call('b', 'read_file', { path: '/b' }),
    output('b'), output('a'), output('b'),
  );
  assert.deepEqual(report.files, [{ id: 'F1', path: '/a', count: 1 }, { id: 'F2', path: '/b', count: 1 }]);
});

test('PowerShell accepts one literal only, no expressions or compound commands', async () => {
  const root = 'X:' + '\\';
  const path = root + 'demo folder\\sample.md';
  const literal = "Get-Content -LiteralPath '" + path + "'";
  const ps = (cmd, shell = 'pwsh.exe') => event({
    type: 'CommandExecution', command: [shell, '-Command', cmd], parsed_cmd: [{ type: 'unknown', cmd }],
  });
  const rejects = [
    literal + '; Write-Output x', literal + ' | Select-Object -First 1', literal + '\n' + literal,
    literal + ' -Tail 2 -Raw', literal + ' -Raw -Raw',
    ...['$env:TEMP\\x','$x',String.fromCharCode(96)+'x','*.md','[ab].md'].map(s => 'Get-Content -LiteralPath "' + root + s + '"'),
    "Get-Content -LiteralPath '.\\sample.md'", "Get-Content -Path '" + path + "'",
    "Get-Content -LiteralPath '" + root + "one','" + root + "two'",
  ];
  const report = await run(
    ps(literal + ' -Encoding UTF8 -TotalCount 2'),
    ps('get-content -literalpath "' + path + '" -Raw'),
    ...rejects.map(cmd => ps(cmd)), ps(literal, 'cmd.exe'),
    command({ type: 'unknown', cmd: literal }, { type: 'unknown', cmd: literal }),
  );
  assert.deepEqual(counts(report), { read: 2, command: rejects.length + 3 });
  assert.deepEqual(report.files, [{ id: 'F1', path, count: 2 }]);
});

test('Codex keeps relative reads in separate working directories distinct and skips missing roots', async () => {
  const local = cwd => event({type:'CommandExecution', cwd, parsed_cmd:[read('src/index.ts')]});
  const report = await run(local('/one'),local('file:///two'),local('/one/'),local(),
    local('file://server/share'),local('file:///bad%2Fpath'),local('file:///bad%zz'),local('relative'),
    command(read('/two/src/index.ts'),read('../other.ts'),read('~/demo.ts')));
  assert.deepEqual(counts(report),{read:11});
  assert.deepEqual(report.files, [
    {id:'F1',path:'/one/src/index.ts',count:2},{id:'F2',path:'/two/src/index.ts',count:2}
  ]);
  const fallback = await run(call('r','read_file',{workdir:'/one',path:'src/index.ts'}),output('r'),
    call('s','read_file',{path:'src/index.ts'}),output('s'));
  assert.deepEqual(fallback.files,[{id:'F1',path:'/one/src/index.ts',count:1}]);
});

test('A single explicit Codex working directory enables simple PowerShell paths and flag order', async () => {
  const root = 'X:' + '\\';
  const cwd = 'file:///X%3A/demo%20%E7%A4%BA%E4%BE%8B/';
  const path = root + 'demo 示例\\src\\index.ts';
  const ps = cmd => event({type:'CommandExecution', cwd,
    command:['pwsh','-Command',cmd], parsed_cmd:[{type:'unknown',cmd}]});
  const rejects = [
    'a.ts,b.ts', "'a.ts','b.ts'", "'a.ts'junk", '"a"b', "'a", "a'", 'a b', '-Raw', 'a -Encoding',
    '-LiteralPath -Raw', '-Path a.ts', 'a.ts -Encoding UTF8 -Encoding ascii', '-Tail 1 a.ts -Raw',
    'a*.ts', 'a?b.ts', 'a.ts | Write-Output', 'a; b', '$env:PATH', '@args', '..\\a.ts', 'foo:bar',
    'a # comment', 'a.ts -Tail 1; cat c', './', 'a -Encoding OEM', 'a -TotalCount -1', 'a -Raw -Raw'
  ];
  const report = await run(
    ps('Get-Content -Encoding UTF8 -Raw src/index.ts'),
    ps(" Get-Content  -LiteralPath '.\\src\\index.ts' -Encoding utf8 -TotalCount 2  "),
    ps('Get-Content "src/index.ts" -Tail 3'),
    ...rejects.map(arg => ps('Get-Content ' + arg)));
  assert.deepEqual(counts(report),{read:3,command:rejects.length});
  assert.deepEqual(report.files,[{id:'F1',path,count:3}]);
});

test('Invalid envelopes and concatenated sessions fail with a fixed message', async () => {
  for (const rows of [[], [null], [{ type: 'session', version: 4 }], [header, header],
    [header, { type: 'event_msg', payload: { type: 'item_completed', item: 'PRIVATE' } }]]) {
    await assert.rejects(codexActivity(rows), { message: '不支持这份活动日志。' });
  }
});
