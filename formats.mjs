import { analyze } from './report.mjs';
import { codexActivity } from './codex.mjs';
import { claudeActivity } from './claude.mjs';

// Keep DSH reports backward compatible. Activity reports describe a different
// level of evidence and must never be interpreted as successful DSH reads.
export async function analyzeLog(events, options = {}) {
  const stream = (async function* () { yield* events; })();
  const first = await stream.next();
  if (first.done) throw Error('输入为空。');
  const rows = (async function* () { yield first.value; yield* stream; })();
  if (first.value?.type === 'session') return analyze(rows, options);
  const report = first.value?.type === 'session_meta'
    ? await codexActivity(rows) : await claudeActivity(rows);
  const fileCount = report.files.length;
  const files = report.files.slice(0,options.top ?? 20).map(({id, count, path}) =>
    options.paths ? {id, count, path} : {id, count});
  return {...report, fileCount, files};
}
