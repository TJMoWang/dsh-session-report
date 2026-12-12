// Produce one offline file with just the UI, analyzer, decoder and synthetic data.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { analyze } from './report.mjs';
import { demoEvents } from './web/demo.mjs';
import { readEvents } from './input.mjs';

const url = name => new URL(name, import.meta.url);
const read = name => readFile(url(name), 'utf8');

export async function buildViewer(initial = null) {
  const demo = await analyze(demoEvents(), { paths: true, repeats: true, top: Number.MAX_SAFE_INTEGER });
  const core = (await read('report.mjs')).replace("import { createHash } from 'node:crypto';", '')
    .replace('export async function analyze', 'async function analyze');
  if (/^(?:import|export) /m.test(core)) throw Error('Unexpected worker dependency in report.mjs');
  const parts = {
    STYLES: await read('web/style.css'),
    CODE: [(await read('diagnostics.mjs')).replace('export function englishDiagnostic', 'function englishDiagnostic'),
      await read('web/model.js'), await read('web/language.js'), await read('web/app.js')].join('\n'),
    SAMPLE: JSON.stringify(demo).replaceAll('<', '\\u003c'),
    INITIAL: JSON.stringify(initial).replaceAll('<', '\\u003c'),
    WORKER: [await read('web/vendor/zstd.js'), core, await read('web/worker.js')].join('\n'),
  };
  let html = await read('web/template.html');
  // Keep the charset declaration in the first 1024 bytes, ahead of the full license.
  const license = (await read('LICENSE')).trim();
  if (!html.includes('</head>') || !license || license.includes('--')) throw Error('Invalid HTML license block');
  html = html.replace('</head>', () => '<!--\n' + license + '\n-->\n</head>');
  for (const [part, source] of Object.entries(parts)) {
    const marker = '/* ' + part + ' */';
    if (!html.includes(marker) || /<\/(?:script|style)\b/i.test(source)) throw Error('Invalid inline block ' + part);
    html = html.replace(marker, () => source);
  }
  return html;
}

async function main() {
  const args = process.argv.slice(2);
  const snapshot = args[0] === '--snapshot';
  if (args.length && (!snapshot || args.length !== 3 || !/\.html$/i.test(args[2]))) {
    console.error('node build-viewer.mjs [--snapshot <input.jsonl.zstd> <output.html>]');
    process.exit(1);
  }
  // Only the path-free aggregate and event sequence numbers are embedded.
  let initial = null;
  if (snapshot) {
    try {
      initial = await analyze(readEvents(args[1]), {paths:false, repeats:true, top:Number.MAX_SAFE_INTEGER});
    } catch {
      console.error('无法生成快照，请检查 DSH v4 日志是否完整。\nCannot create snapshot. Check that the DSH v4 log is complete.');
      process.exit(1);
    }
  }
  const html = await buildViewer(initial);
  if (snapshot) {
    try {
      await writeFile(args[2], html, {flag:'wx'});
      console.log('匿名快照已生成。\nCreated a snapshot without paths or log text.');
    } catch {
      console.error('无法写入快照，请检查目录和权限，选择未使用的文件名。\nCannot write snapshot. Check directory permissions and choose a new filename.');
      process.exit(1);
    }
  } else {
    await writeFile(url('session-report.html'), html);
    console.log('Built session-report.html');
  }
}

// Node 24.0 and 24.1 predate import.meta.main.
if (import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)) {
  await main();
}
