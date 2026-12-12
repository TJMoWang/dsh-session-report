# 洄读 · DSH Session Report

**一分钟试用**　解压后用桌面版 Chrome 或 Edge 打开 `session-report.html`。无需联网或登录。源码包请先在解压目录用 Node.js 24 运行 `node build-viewer.mjs`。

1. 页面自带合成会话。第 9 次压缩有 **9 对**重读。点「仅相邻两段」剩 **6 对**。另 3 对跨过了多次压缩。
2. 展开 `parser.ts`。第 73–91 行在事件 #229 和 #254 返回了同样的文字，中间的压缩结束于 #252。
3. 拖入随包的 `example.jsonl`。这是另一份更短的合成日志，预期 **3 次成功读取、1 对重读**。点「返回示例」回到大例子。

**换成自己的日志**　拖入一份完整的 DeepSeek Harness v4 会话日志（JSONL 或 Zstd）。真实路径默认隐藏。要反馈问题，优先描述操作、期望结果和实际结果，并说明浏览器版本。请勿附原日志或含路径的截图。导出的 JSON 去掉了路径和正文，仍保留文件编号、行号、事件序号和统计，分享前请复核。

## Try it in a minute

Extract the archive, open `session-report.html` in desktop Chrome or Edge and select **English**. No network or account is needed. With the source bundle, first run `node build-viewer.mjs` in the extracted folder using Node.js 24.

1. In the built-in demo, **9 pairs** span compaction 9. Select **Adjacent only** to see **6 pairs**. The other 3 span multiple compactions.
2. Expand `parser.ts`. Events #229 and #254 returned identical text for lines 73–91. Compaction 9 ended at #252.
3. Drop the included `example.jsonl` onto the page. This smaller synthetic log has **3 successful reads and 1 pair**. Use **Back to demo** to restore the larger sample.

Try a complete DeepSeek Harness v4 log in JSONL or Zstd format. Paths start hidden. For feedback, describe the steps, expected and actual results, and browser version. Leave out raw logs and screenshots with paths. Exported JSON omits paths and log text but keeps file IDs, line ranges, event numbers and counts. Review it before sharing.

[项目许可 · MIT license](LICENSE) · [解码器许可 · Decoder licenses](web/vendor/LICENSE.zstddec)
