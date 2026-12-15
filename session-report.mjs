import { englishDiagnostic } from './diagnostics.mjs';
import { readEvents, InputError } from './input.mjs';
import { analyzeLog } from './formats.mjs';

const args = process.argv.slice(2);
const langAt = args.indexOf('--lang');
const lang = langAt < 0 ? 'zh' : args[langAt + 1];
const en = lang === 'en';
const help = (en ? [
  'DSH Session Report · Development build',
  'node session-report.mjs <log> [--lang en|zh] [--top 20] [--segments] [--repeats] [--paths] [--json]',
  'Open a DSH v4 log, Codex rollout or Claude Code transcript (.jsonl, .jsonl.zstd or .jsonl.zst).',
  'Codex and Claude Code show activity only. --segments and --repeats apply only to DSH.',
  'For mixed Codex logs, the report separates recorded actions, additional calls and calls left out of the total.',
  '--lang en selects English. The default is Chinese (--lang zh).',
  '--paths adds local file paths alongside anonymous IDs. Keep this output private.',
  '--top N limits the file table. Use 0 to hide it. --segments compares segments between compactions.',
  '--repeats lists identical and changed results separately, with lines and event numbers for reads and compactions.',
  '--json exports activity reports directly. DSH reports include segments and need --repeats for the viewer.',
  'DSH --json --repeats includes readHistory for every successful read with a known path, even with --top 0.',
  'Review file IDs, line ranges and event numbers before sharing.',
] : [
  '洄读 · 会话体检 · 开发版',
  'node session-report.mjs <日志文件> [--lang en|zh] [--top 20] [--segments] [--repeats] [--paths] [--json]',
  '接受 .jsonl / .jsonl.zstd / .jsonl.zst。每次读取一份完整日志。DSH v4 需要 session 头。',
  '也可打开 Codex 或 Claude Code JSONL 查看活动统计。--segments 和 --repeats 仅适用于 DSH v4。',
  'Codex 混合日志分别列出操作记录、补计调用和未另计的调用。',
  '--lang en 切换英文，默认中文（--lang zh）。',
  '默认用编号代替路径，--paths 显示原始路径，仅供本机查看。',
  '--top N 控制榜单行数，0 隐藏榜单。--json 导出活动报告。DSH 报告含分段数据，导入页面时还需 --repeats。',
  '--repeats 分列同文重读和同行已变的行号、两次结果和中间成功压缩的事件序号。',
  'DSH 用 --json --repeats 时，readHistory 保留所有有路径的成功读取，即使指定 --top 0。',
  '分享前请复核文件编号、行号和事件序号。',
]).join('\n');

// Translate only known diagnostics. Never echo untrusted filenames or log excerpts.
function diagnostic(error) {
  const fallback = en ? 'Unable to analyze the log. Check its format.' : '无法分析这份日志，请检查格式。';
  if (error.constructor !== Error && !(error instanceof InputError)) return fallback;
  if (!en || error.message === help) return error.message;
  return englishDiagnostic(error.message);
}

function parseArgs(args) {
  const options = { top: 20 };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--lang') i++;
    else if (arg === '--paths') options.paths = true;
    else if (arg === '--segments') options.segments = true;
    else if (arg === '--repeats') options.repeats = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--top') {
      const n = args[++i];
      if (!/^\d+$/.test(n) || !Number.isSafeInteger(Number(n))) throw Error('--top 需要非负整数。');
      options.top = Number(n);
    } else if (arg.startsWith('-') || options.file) throw Error('参数有误。请使用 --help 查看用法。');
    else options.file = arg;
  }
  if (!options.file) throw Error(help);
  return options;
}

function render({ events, seeded, requests: q, reads: r, compactions: c, totals: t, files, segments, repeats, changes }, showSegments) {
  const previous = segments.reduce((sum, s) => sum + s.fromPrevious, 0);
  const lines = en ? [
    'DSH Session Report  ·  ' + events + ' events' + (seeded ? ' (includes inherited history)' : ''),
    '',
    'Read requests ' + q.read + '  ·  Successful ' + r.ok + '  ·  Failed ' + r.failed +
      '  ·  Skipped ' + r.skipped + '  ·  Unknown ' + r.unknown,
    'Content searches ' + q.grep + '  ·  File name searches ' + q.glob,
    'Known file paths ' + t.files + '  ·  Read more than once ' + t.multipleReads,
    'Identical rereads ' + t.same + '  ·  Across completed compactions ' + t.afterCompaction,
    'Previous read in the same segment ' + (t.same - t.afterCompaction) +
      '  ·  In the preceding segment ' + previous + '  ·  In older segments ' + (t.afterCompaction - previous),
    'Same line range with different text ' + t.changed,
    'Compactions started ' + c.started + '  ·  Completed ' + c.completed + '  ·  Failed ' + c.failed +
      '  ·  Unfinished ' + c.unfinished + '  ·  Summaries ' + c.summaries,
  ] : [
    'DSH v4 会话体检  ·  ' + events + ' 条事件' + (seeded ? '（含继承历史）' : ''),
    '',
    '读文件请求 ' + q.read + ' 次，成功 ' + r.ok + '，失败 ' + r.failed +
      '，未执行 ' + r.skipped + '，结果未知 ' + r.unknown + '。',
    '另有内容搜索 ' + q.grep + ' 次，文件名匹配 ' + q.glob + ' 次。',
    '成功读取涉及 ' + t.files + ' 个已知路径，其中 ' + t.multipleReads + ' 个读过多次。',
    '相同行段且文字相同的再次读取 ' + t.same + ' 次，其中跨成功压缩 ' + t.afterCompaction + ' 次。',
    '上次读到相同文字的位置：同段 ' + (t.same - t.afterCompaction) +
      ' 次，紧邻上一段 ' + previous + ' 次，更早的段 ' + (t.afterCompaction - previous) + ' 次。',
    '相同行段但文字已变 ' + t.changed + ' 次。',
    '压缩发起 ' + c.started + ' 次，完成 ' + c.completed + '，失败 ' + c.failed +
      '，未结束 ' + c.unfinished + '，生成摘要 ' + c.summaries + ' 份。',
  ];
  if (r.noPath || r.noWindow) lines.push(en
    ? 'Successful reads missing a path ' + r.noPath + '  ·  With a path but no comparable range ' + r.noWindow
    : '成功读取中，缺路径 ' + r.noPath +
    ' 次，路径已知但缺可比行段 ' + r.noWindow + ' 次。这些读取仅参与可核实的统计。');
  if (files.length) {
    const header = en ? 'ID\tReads\tIdentical\tIdentical across compactions\tChanged\tNo range'
      : '编号\t成功\t同文重读\t同文跨压缩\t同行已变\t缺行段';
    const pathLabel = en ? '\tLocal path (keep private)' : '\t本机路径（请勿转发）';
    lines.push('', header + (files[0].path ? pathLabel : ''));
    for (const f of files) {
      const cols = [f.id, f.reads, f.same, f.afterCompaction, f.changed, f.noWindow];
      if (f.path) cols.push(JSON.stringify(f.path));
      lines.push(cols.join('\t'));
    }
  }
  if (showSegments) {
    lines.push('', en ? 'Each completed compaction starts a new segment. Reads count when their results arrive.'
      : '每次成功压缩后另起一段，按读取结果返回的时间统计。',
      en ? 'Segment\tStart seq\tReads\tSame segment\tPrevious segment\tOlder segments\tChanged'
        : '段号\t起始序号\t成功\t同段重读\t来自上段\t来自更早\t同行文字已变');
    for (const s of segments) {
      lines.push([s.index, s.startSeq, s.reads, s.same - s.afterCompaction, s.fromPrevious,
        s.afterCompaction - s.fromPrevious, s.changed].join('\t'));
    }
  }
  for (const [pairs, title] of [
    [repeats, en ? 'Identical rereads' : '同文重读明细'],
    [changes, en ? 'Changed text for the same lines' : '同行已变明细'],
  ]) {
    if (!pairs?.length) continue;
    lines.push('', title + (en ? ' (event numbers match seq in the log)' : '（序号对应日志中的 seq）'),
      en ? 'ID\tLines\tPrior result\tNew result\tCompactions\tFirst end\tLast end\tSuccessful read # after last compaction'
        : '编号\t行号\t上次结果\t本次结果\t跨压缩次数\t首次压缩结束\t末次压缩结束\t末次压缩后第几次成功读取');
    for (const m of pairs) {
      lines.push([m.id, m.range, m.previousResultSeq, m.resultSeq, m.compactions,
        m.firstEndSeq ?? '-', m.lastEndSeq ?? '-', m.readAfterCompaction ?? '-'].join('\t'));
    }
  }
  lines.push('', en
    ? 'Each read is compared with the previous result for the same path and line range. A reread after compaction may be necessary.'
    : '逐次对比同路径、同起止行上次返回的文字。跨压缩只说明先后关系，重读也可能有必要。');
  return lines.join('\n');
}

function renderActivity(data) {
  const codex = data.format === 'codex';
  const names = {command:'命令',read:codex?'读取线索':'读取请求',search:'搜索',edit:'编辑',mcp:'MCP',agent:'子任务活动',other:'其他'};
  const labels = {read:codex?'Read hints':'Read calls',agent:'Agent activity'};
  const label = codex ? 'Codex' : 'Claude Code';
  const r = data.reconciliation;
  const basis = r ? (en ? 'Activity entries' : '活动条目') :
    data.basis === 'items' ? (en ? 'Recorded actions' : '记录的操作') : (en ? 'Tool calls' : '工具请求');
  const lines = [label + (en ? ' · Activity preview' : ' · 活动预览'),
    (en ? 'Records ' : '记录数 ') + data.events + (en ? ' · Compaction markers ' : ' · 压缩标记 ') + data.compactions,
    basis + '  ' + data.groups.map(g => (en ? labels[g.kind] ?? g.kind : names[g.kind]) + ' ' + g.count).join('  ·  ')];
  if (r) {
    lines.push((en ? 'Recorded actions ' : '操作记录 ') + r.recorded + (en ? ' + added calls ' : ' + 补计调用 ') +
      r.added + (en ? ' = total ' : ' = 活动合计 ') + (r.recorded + r.added),
      (en ? 'Not added  ·  Matched ' : '未另计  ·  同号已计 ') + r.matched +
      (en ? '  ·  Wrappers ' : '  ·  外层调度 ') + r.wrappers +
      (en ? '  ·  Unresolved ' : '  ·  无法核对 ') + r.unresolved +
      (en ? '  ·  No end record ' : '  ·  缺结束记录 ') + r.pending);
  }
  lines.push((en ? 'Paths shown ' : '已列路径 ') + data.files.length + ' / ' + data.fileCount);
  if (data.files.length) {
    lines.push('ID\t' + (codex ? (en ? 'Read hints' : '读取线索') : (en ? 'Read requests' : '读取请求')) +
      (data.files[0].path ? (en ? '\tLocal path (keep private)' : '\t本机路径（请勿转发）') : ''));
    for (const f of data.files) lines.push(f.id + '\t' + f.count + (f.path ? '\t' + JSON.stringify(f.path) : ''));
  }
  lines.push(en ? 'Only identifiable paths are listed. Successful reads and identical rereads cannot be inferred.'
    : '只列出可识别路径。未识别到路径不代表没读文件，无法据此统计成功读取或同文重读。');
  return lines.join('\n');
}

if (!['en', 'zh'].includes(lang) || args.lastIndexOf('--lang') !== langAt) {
  console.error(en ? 'Specify --lang only once.' : 'Use --lang en or --lang zh once. 请选择一次 --lang en 或 --lang zh。');
  process.exitCode = 1;
} else if (args.includes('--help') || args.includes('-h')) {
  console.log(help);
} else {
  try {
    const options = parseArgs(args);
    const report = await analyzeLog(readEvents(options.file), options);
    console.log(options.json ? JSON.stringify(report, null, 2) :
      report.format ? renderActivity(report) : render(report, options.segments));
  } catch (error) {
    console.error(diagnostic(error));
    process.exitCode = 1;
  }
}
