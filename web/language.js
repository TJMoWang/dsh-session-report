// The only labels captured here are from the blank template, before a report
// is rendered. Never translate filenames, search text, or imported content.
'use strict';
let english = false;
const ui = (zh, en) => english ? en : zh;
const englishLabels = new Map([
  ['洄读 · 会话体检', 'Session Report'],
  ['会话体检', 'Session Report'],
  ['查看方式', 'View'],
  ['文件排行', 'File ranking'],
  ['返回排行', 'Back to ranking'],
  ['切换示例', 'Demo'],
  ['排序', 'Sort by'],
  ['仅在本机处理', 'Processed locally'],
  ['导出不含路径和正文的 JSON 报告', 'Export JSON without paths or log text'],
  ['导出匿名报告', 'Export report'],
  ['打开日志', 'Open log'],
  ['压缩与重读', 'Compactions and rereads'],
  ['返回示例', 'Back to demo'],
  ['怎么看这份报告', 'How to read this report'],
  ['压缩时间线', 'Compaction timeline'],
  ['仅跨一次', 'One compaction'],
  ['跨多次', 'Multiple'],
  ['选择成功压缩，左右方向键可切换', 'Choose a completed compaction with the left and right arrow keys'],
  ['这份会话没有成功压缩。下方可查看同一段内的重读。', 'No completed compactions. Rereads within the session appear below.'],
  ['同一对重读可能跨过多次压缩，请勿把各柱相加。', 'A pair can span several bars. Adding them would overcount rereads.'],
  ['上一次压缩', 'Previous compaction'],
  ['下一次压缩', 'Next compaction'],
  ['重读范围', 'Reread scope'],
  ['跨过本次', 'Across this'],
  ['仅相邻两段', 'Adjacent only'],
  ['整份会话', 'Full session'],
  ['比较结果', 'Comparison result'],
  ['搜索文件或行号', 'Search files or lines'],
  ['最近一次压缩后的成功读取顺序', 'Successful read position after the last compaction'],
  ['读取顺序不限', 'All read positions'],
  ['压缩后第 1 次', 'First after compaction'],
  ['压缩后前 3 次', 'First 3 after compaction'],
  ['压缩后前 5 次', 'First 5 after compaction'],
  ['显示路径', 'Show paths'],
  ['文件', 'File'],
  ['行号', 'Lines'],
  ['上次读取', 'Prior read'],
  ['再次读取', 'Reread'],
  ['间隔', 'Compactions'],
  ['上一页', 'Previous'],
  ['下一页', 'Next'],
  ['同文重读按相同路径、相同行号和相同文字核对。重读本身无法证明内容遗忘。', 'A reread matches the path, line range and text. It cannot prove the agent forgot something.'],
  ['可拖入 .jsonl、.zstd、.zst 或报告 .json', 'Drop .jsonl, .zstd, .zst or a .json report'],
  ['松开以分析这份本机日志', 'Drop to analyze locally'],
  ['正在本机分析', 'Analyzing locally'],
  ['日志留在这台设备上。', 'Your log stays on this device.'],
  ['取消分析', 'Cancel'],
  ['关闭', 'Close'],
  ['选择一根柱子，查看哪些读取分别发生在这次压缩之前和之后。相同文件、起止行和返回文字都一致才计一次重读。展开行可查看两次结果的事件序号。',
    'Select a bar to compare reads before and after that compaction. A pair must match in file path, line range and returned text. Expand a row to see both result event numbers.'],
  ['三个范围', 'Three views'],
  ['包含中间还经历过其他压缩的记录。', ' includes pairs that also span other compactions. '],
  ['只保留中间恰好一次压缩的记录。', ' limits results to pairs separated by just this compaction. '],
  ['还包含同段重读，每对只算一次。每次成功压缩开启下一段。', ' counts each pair once, including pairs within a segment. A completed compaction starts a new segment.'],
  ['本次统计', 'Session details'],
  ['使用本地文件', 'Local files'],
  ['文件排行按完整路径分开计数。点击文件或选择「整份会话」可切换同文重读和同行已变。后者表示连续两次读同一行段时返回的文字不同，无法据此判断谁改了文件。柱状图只统计同文重读。',
    'File ranking counts each full path separately. Select a file or Full session to switch between Identical and Changed. Changed means consecutive results for the same lines returned different text. This cannot identify an editor. The chart counts only identical rereads.'],
  ['读取顺序从两次读取之间最后一次成功压缩结束算起。按结果返回顺序统计所有文件的成功读取，搜索、失败和未执行的请求不占位。筛选只影响明细，旧报告缺少顺序时可重开原日志。',
    'Position counts successful read results across all files after the last completed compaction between the reads. Searches, failed and skipped requests do not count. Filters only affect the list. Open the original log to recover positions missing from older reports.'],
  ['打开或拖入 DSH v4、Codex、Claude Code 的 JSONL 日志，或导出的 JSON 报告。真实路径默认隐藏，仅对当前文件开启。导出时移除路径和正文。返回示例可移除当前报告。',
    'Open or drop a DSH v4, Codex or Claude Code JSONL log or an exported JSON report. Paths start hidden. Show paths applies only to this file. Exports omit paths and log text. Back to demo clears the current report.'],
  ['命令行生成可导入的报告', 'Generate a report for this viewer'],
]);

function bindLabels(doc) {
  const labels = [];
  function capture(node) {
    const original = node.nodeValue;
    const en = englishLabels.get(original);
    if (en) labels.push({ node, original, en });
  }
  const walk = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!node.parentElement.closest('script, style, svg')) capture(node);
  }
  for (const node of doc.querySelectorAll('[title], [aria-label], [placeholder]')) {
    for (const key of ['title', 'aria-label', 'placeholder']) {
      const attribute = node.getAttributeNode(key);
      if (attribute) capture(attribute);
    }
  }
  return () => {
    doc.documentElement.lang = ui('zh-CN', 'en');
    const button = doc.getElementById('language');
    button.lang = ui('en', 'zh-CN');
    button.textContent = ui('English', '中文');
    for (const { node, original, en } of labels) node.nodeValue = ui(original, en);
  };
}
