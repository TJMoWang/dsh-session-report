// Only interpolate numeric positions from known diagnostics. Do not echo log data.
export function englishDiagnostic(message) {
  const n = message.match(/\d+/)?.[0];
  const english = new Map([
    ['--top 需要非负整数。', '--top requires a non-negative integer.'],
    ['参数有误。请使用 --help 查看用法。', 'Invalid arguments. Run with --help for usage.'],
    ['读取日志失败，请检查文件及权限。', 'Cannot read the log. Check the file and its permissions.'],
    ['输入为空。', 'The log is empty.'],
    ['日志包含损坏的 UTF-8 文本。', 'The log contains invalid UTF-8.'],
    ['Zstd 文件为空。', 'The Zstd file is empty.'],
    ['Zstd 帧不完整（字节 ' + n + '）。', 'Truncated Zstd frame at byte ' + n + '.'],
    ['Zstd 帧损坏（字节 ' + n + '）。', 'Corrupt Zstd frame at byte ' + n + '.'],
    ['第 ' + n + ' 行的 JSON 损坏。', 'Invalid JSON on line ' + n + '.'],
    ['第 ' + n + ' 行需要 JSON 对象。', 'Expected a JSON object on line ' + n + '.'],
    ['需要带 session 头的 DSH v4 原始日志。', 'Expected a DSH v4 log with a session header.'],
    ['事件顺序不完整或格式有误，预期序号 ' + n + '。', 'Missing or invalid event. Expected sequence number ' + n + '.'],
    ['读取请求编号重复。', 'Duplicate read request ID.'],
    ['读取请求缺少调用编号。', 'Missing call ID for a read request.'],
    ['嵌套读取缺少调用编号。', 'Missing call ID for a nested read request.'],
    ['压缩任务编号缺失或重复。', 'Missing or duplicate compaction ID.'],
    ['压缩结束事件缺少匹配的开始事件。', 'Compaction ended without a matching start event.'],
    ['Zstd 帧解压或校验失败（字节 ' + n + '）。', 'Could not decode or verify the Zstd frame at byte ' + n + '.'],
    ['浏览器无法启用 WebAssembly，请改用解压后的 JSONL。', 'WebAssembly is unavailable. Open an uncompressed JSONL file.'],
    ['单个 Zstd 帧超过 256 MiB，请改用命令行。', 'A Zstd frame exceeds 256 MiB. Use the command line.'],
    ['解压内存不足，请改用命令行。', 'Insufficient memory for decompression. Use the command line.'],
    ['请选择 .jsonl、.jsonl.zstd 或 .zst 文件。', 'Choose a .jsonl, .jsonl.zstd or .zst file.'],
    ['文件为空。', 'The file is empty.'],
    ['无法读取日志，请检查文件内容及 UTF-8 编码。', 'Cannot read the log. Check the file and its UTF-8 encoding.'],
    ['报告字段缺失或统计不一致，请重新生成完整的 JSON 报告。', 'Missing fields or inconsistent counts. Generate a new JSON report.'],
    ['报告缺少重读明细，请用 --json --repeats 重新生成。', 'Missing reread details. Generate a report with --json --repeats.'],
    ['文件路径格式不安全，请用隐藏路径的报告。', 'Invalid path format. Use a report without file paths.'],
    ['报告无效，请检查文件。', 'Invalid report. Check the file.'],
    ['无法解析 JSON 报告。', 'Cannot parse the JSON report.'],
    ['本机解析遇到错误，请检查日志格式。', 'Cannot parse the file. Check the log format.'],
    ['当前浏览器无法运行离线解析，请使用新版 Chrome 或 Edge。', 'Offline analysis is unavailable. Use a recent version of Chrome or Edge.'],
    ['请一次拖入一份文件。', 'Drop one file at a time.'],
  ]);
  return english.get(message) ?? 'Unable to analyze the log. Check its format.';
}
