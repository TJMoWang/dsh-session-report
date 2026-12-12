// Synthetic file reads only. The regular analyzer computes every displayed value.
const paths = [
  'src/parser.ts', 'README.md', 'src/store.ts', 'src/index.ts', 'src/types.ts',
  'src/config.ts', 'src/format.ts', 'src/lexer.ts', 'src/cache.ts', 'src/cli.ts',
  'src/input.ts', 'src/resolve.ts', 'src/flags.ts', 'src/token.ts', 'src/watch.ts',
  'src/print.ts', 'src/decode.ts', 'src/encode.ts', 'src/paths.ts', 'src/errors.ts',
  'src/hash.ts', 'src/worker.ts', 'src/schema.ts', 'src/color.ts', 'src/rules.ts',
  'src/stream.ts', 'test/parser.ts', 'test/lexer.ts', 'test/cache.ts', 'test/store.ts',
  'test/format.ts', 'test/cli.ts', 'docs/usage.md', 'docs/syntax.md', 'docs/api.md',
];

// Each letter schedules a different file to consult again in the next segment.
// The parser refactor revisits some older windows too, over two or three compactions.
const followUps = [
  'abcd', 'ge', 'akihb', 'dfc', 'c', 'agdhje', 'ac', 'elg', 'abcdef',
  'ij', 'cdkfe', 'ifb', '', 'ehji', 'mno', 'bcdjkl', 'de', 'igh', 'abcdefg',
  'f', 'jlda', 'acd', 'je',
];
const older = [[1, 3, 'j'], [6, 9, 'g'], [7, 9, 'h'], [7, 9, 'i'],
  [9, 11, 'a'], [13, 15, 'g'], [16, 18, 'c'], [20, 23, 'f']];

export function demoEvents() {
  const rows = [{ type: 'session', version: 4, isSeeded: false }];
  const emit = (type, data, extra) => {
    const seq = rows.length - 1;
    rows.push({ seq, type, data, ...extra });
    return seq;
  };
  const segments = Array.from({ length: followUps.length + 1 }, () => []);
  const nextLine = paths.map((_, i) => 1 + i * 3 % 11);
  let serial = 0;
  function excerpt(index) {
    const offset = nextLine[index];
    const limit = 8 + (serial++ * 7 % 19);
    nextLine[index] += limit + 3;
    return { path: paths[index], offset, limit };
  }
  function revisit(from, to, key) {
    const part = excerpt(key.charCodeAt(0) - 97);
    segments[from].push(part);
    segments[to].push(part);
  }
  followUps.forEach((keys, i) => {
    for (const key of keys) revisit(i, i + 1, key);
  });
  for (const [from, to, key] of older) revisit(from, to, key);

  let cursor = 0;
  for (const [index, jobs] of segments.entries()) {
    const turn = index + 1;
    if (index) {
      const compactionId = 'summary-' + index;
      emit('compaction/start', { compactionId, turn });
      emit('compaction/summary', { compactionId, summary: [{ type: 'text', text: 'Demo' }] });
      emit('compaction/end', { compactionId, turn });
    }
    // Look at new code, then occasionally recheck a local edit or read it unchanged.
    const extra = 3 + index * 7 % 5;
    for (let i = 0; i < extra; i++) jobs.push(excerpt(cursor++ % paths.length));
    if (index % 3 === 1) jobs.push(jobs.at(-extra));
    if (index % 4 === 0) jobs.push({ ...jobs.at(-1), edited: true });
    for (const [i, { path, offset, limit, edited }] of jobs.entries()) {
      const callId = 'read-' + rows.length;
      const position = { turn, step: i + 1 };
      const seq = emit('tool/call', { ...position, name: 'read', callId,
        arguments: JSON.stringify({ file_path: path, offset, limit }) });
      const lines = Array.from({ length: limit }, (_, n) => ({
        number: offset + n, text: 'Demo line ' + (offset + n) + (edited && !n ? ' changed' : ''),
      }));
      emit('tool/result', { ...position, message: { toolCallId: callId, isError: false },
        meta: { path, offset, lines } }, { surfaceOp: 'append', sourceEventSeqs: [seq] });
    }
  }
  return rows;
}
