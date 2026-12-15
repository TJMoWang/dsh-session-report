# 洄读 · DSH Session Report

**开发版 · 一分钟试用**　解压后，用桌面版 Chrome 或 Edge 打开 `session-report.html`。无需登录或联网，三种示例都已内置。源码包请先在解压目录用 Node.js 24 运行 `node build-viewer.mjs`。

遇到带虚线下划线的词，悬停、按 Tab 聚焦或轻点即可查看含义和用途，按 Esc 收起。也可在「怎么看这份报告」里查术语。

1. 在「切换示例」选 DSH v4，点「文件排行」，搜索 `store.ts`。`src/store.ts` 成功读取 25 次，其中 10 次同文重读。`test/store.ts` 成功读取 4 次，同文重读 0 次。点后者选「全部读取」，逐次核对 #179、#367、#369、#576。搜 `22-46`，可看到 #367 和 #369 读了同样的行，文字却变了。
2. 选「压缩时间线」第 9 次压缩。共 9 对重读，点「仅相邻两段」剩 6 对。展开 `parser.ts`，第 73–91 行在事件 #229 和 #254 返回了同样的文字，中间的压缩结束于 #252。
3. 切换到 Codex。操作记录 2 项，补计调用 1 次，合计 3 项，其中有 2 条读取线索。切换到 Claude Code 看读取请求。两种实验性报告都无法确认读取成功或同文重读。

点「打开日志」或拖入一份完整的 JSONL，页面自动识别格式。真实路径默认隐藏，「显示路径」只对当前文件生效。「导出匿名报告」移除路径和正文，导出的 JSON 可以拖回页面。分享前请复核统计、编号和逐次读取的行号与事件序号。旧报告缺少明细时请重开原日志。反馈问题请用合成示例，别附上私人日志。

## Development build · Try it in a minute

Unzip the viewer, open `session-report.html` in desktop Chrome or Edge and select **English**. All three demos work offline without an account. With the source bundle, first run `node build-viewer.mjs` in the extracted folder using Node.js 24.

Hover over a term with a dashed underline, focus it with Tab or tap it for an explanation. Press Esc to dismiss it. You can also look up terms in **How to read this report**.

1. Choose **DSH v4** from **Demo**. Open **File ranking** and search for `store.ts`. The agent read `src/store.ts` 25 times with 10 identical rereads, and `test/store.ts` 4 times with none. Open the latter and select **All reads** to see #179, #367, #369 and #576. Search for `22-46` to see that #367 and #369 returned different text for the same lines.
2. On the **Compaction timeline**, select compaction 9. **Adjacent only** narrows 9 pairs to 6. Expand `parser.ts`. Events #229 and #254 returned identical text for lines 73–91. Compaction ended at #252.
3. Switch **Demo** to **Codex**. Two recorded actions plus one additional call give 3 entries, including 2 read hints. Select **Claude Code** to see read requests. Neither experimental report establishes successful reads or identical rereads.

Select **Open log** or drop a complete JSONL file onto the page. The viewer detects the format. Paths start hidden. **Show paths** applies only to the current file. **Export report** omits paths and log text. Drop the exported JSON onto the viewer to reopen it. Review counts, IDs, line ranges and event numbers for individual reads before sharing. Reopen the original log for details missing from an older report. Use synthetic examples for feedback and keep personal logs private.

[公开反馈 · Public feedback](https://github.com/TJMoWang/dsh-session-report/issues) · [项目许可 · MIT license](LICENSE) · [解码器许可 · Decoder licenses](web/vendor/LICENSE.zstddec)
