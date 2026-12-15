# 洄读 · DSH Session Report

[English](README.en.md) · [一分钟试用](START.md) · [MIT 许可](LICENSE) · [第三方许可与来源](THIRD_PARTY.md)

同一个文件被打开了好几次，工具读的是新行、改过的文字，还是同一段原文？洄读在本机分析一份会话日志，自动识别格式。

**[下载 Preview 2 离线版](https://github.com/TJMoWang/dsh-session-report/releases/download/v0.1.0-preview.2/dsh-session-report-viewer.zip)** · [版本说明、源码和校验值](https://github.com/TJMoWang/dsh-session-report/releases/tag/v0.1.0-preview.2) · [反馈试用体验](https://github.com/TJMoWang/dsh-session-report/issues/new?title=%5BPreview%202%5D%20%E8%AF%95%E7%94%A8%E5%8F%8D%E9%A6%88&body=%E8%AF%B7%E5%8F%AA%E6%8F%8F%E8%BF%B0%E6%93%8D%E4%BD%9C%EF%BC%8C%E5%8B%BF%E9%99%84%E7%9C%9F%E5%AE%9E%E6%97%A5%E5%BF%97%E3%80%81%E8%B7%AF%E5%BE%84%E3%80%81%E5%BF%AB%E7%85%A7%E6%88%96%E4%BB%A4%E7%89%8C%E3%80%82%E6%8F%90%E4%BA%A4%E5%90%8E%E5%86%85%E5%AE%B9%E5%85%AC%E5%BC%80%E3%80%82%0A%0A%E4%BD%BF%E7%94%A8%E7%9A%84%E7%A4%BA%E4%BE%8B%E5%92%8C%E6%B5%8F%E8%A7%88%E5%99%A8%E7%89%88%E6%9C%AC%EF%BC%9A%0A%E6%83%B3%E6%9F%A5%E4%BB%80%E4%B9%88%EF%BC%9A%0A%E8%AF%95%E5%88%B0%E4%BA%86%E5%93%AA%E4%B8%80%E6%AD%A5%EF%BC%9A%0A%E7%9C%8B%E5%88%B0%E7%9A%84%E7%BB%93%E6%9E%9C%E5%92%8C%E9%A2%84%E6%9C%9F%E6%9C%89%E4%BD%95%E4%B8%8D%E5%90%8C%EF%BC%9A%0A)

Preview 2 新增 DeepSeek Harness v4 文件排行，以及 Codex 和 Claude Code 的实验性活动报告。三种格式都能用内置示例体验。

## 先看一份示例

**本机开发版新增**　从这份源码构建的网页可以筛选 DSH 压缩后的读取顺序、核对同行文字变化，还能对照 Codex 的操作记录和工具调用。上面的 Preview 2 下载包尚无这三项功能。

解压离线包，用桌面版 Chrome 或 Edge 打开 `session-report.html`。不需要账号、网络连接或自己的日志。只有源码时，先在工程目录用 Node.js 24 运行 `node build-viewer.mjs`。如需校验下载包，运行 `Get-FileHash .\dsh-session-report-viewer.zip -Algorithm SHA256`，与同一版本的 `SHA256SUMS.txt` 比对。

**一分钟试用**　在 DSH v4 示例里点「文件排行」，搜 `store.ts`。两个同名文件各读了几次？哪一个再次读到了相同文字？点进去，找出一对读取的事件序号。

<details>
<summary>展开看答案，再试压缩时间线和另外两种日志</summary>

1. 在「切换示例」里选 **DSH v4**。点「文件排行」，搜索 `store.ts`。`src/store.ts` 成功读取 25 次，同文重读 10 次。`test/store.ts` 成功读取 4 次，同文重读 0 次。点文件看整份会话的重读明细，点「返回排行」保留搜索和页码。`src/store.ts` 第 7–28 行先后在事件 `#5` 和 `#24` 返回，中间的压缩结束于 `#18`。
2. 回「压缩时间线」选第 9 次压缩。9 对重读跨过本次，点「仅相邻两段」还剩 6 对，另 3 对跨过多次压缩。展开 `parser.ts`，第 73–91 行先后在事件 `#229` 和 `#254` 返回，中间的压缩结束于 `#252`。序号对应日志里的 `seq`。
3. 「整份会话」每对重读只算一次。跨过 3 次压缩的同一对重读会出现在 3 根柱上，所以不能把柱高相加当作总数。
4. 切换到 **Codex** 或 **Claude Code** 看活动分布。两份示例都列出两次与 `parser.ts` 有关的活动，Claude Code 示例里有一次请求后来失败了。

开发版中，点 `src/store.ts` 再选「压缩后第 1 次」，可以找到 `#136` 和 `#318`。取消筛选后展开 `#24`，它排在压缩后的第 3 次。切换到「同行已变」，第 219–227 行在 `#13` 和 `#15` 返回了不同文字。

再打开 `test/store.ts`，直接显示第 22–46 行的 `#367` 和 `#369`。这两次读的行号一样，文字变了，所以同文重读仍是 0 次。要查所有文件，在「压缩时间线」选「整份会话」，可切换查看 93 对同文重读和 6 次同行已变。柱状图只统计同文重读。


</details>

## 哪些数字可以比较

| 日志 | 文件列表统计什么 | 识别范围 |
| --- | --- | --- |
| DeepSeek Harness v4 | 成功读取、同文重读、跨压缩重读、同行已变 | 按结果里的完整路径分组，可按四列排序。仅此格式能核对返回的行号和文字。 |
| Codex rollout | 可辨认的读取线索 | 识别结构化读取和部分只含单个路径的 PowerShell `Get-Content` 命令。相对路径需要本次操作明确记录工作目录。 |
| Claude Code | 按调用编号去重的 `Read` 请求 | 包括后来失败的请求。只列有明确路径的文件，不解析 Bash 或 PowerShell 内部的文件操作。 |

**Codex 混合日志怎样算**　开发版内置示例有 12 条日志。2 个已记录动作分别是读取和编辑。第一次读取的调用编号与操作对应，计一次。另一次读取同一文件，调用编号不同且有结果，补计一次。于是活动合计为 3，其中读取线索 2 条。另一个尚未返回结果的读取请求没有加入合计。

开发版先统计 `item_completed` 中的操作，一条命令可以拆成多个动作。遇到 `response_item` 中的直接工具调用，会先核对 `call_id` 和活动类别。操作上有 `call_id` 时优先用它，否则尝试匹配操作的 `id`。仅在有明确调用编号、已有结果或终态且能排除重复时补计。失败和取消也可能有终态。

混合报告的 `basis` 为 `mixed`，`reconciliation` 中的 `recorded + added` 等于活动合计。其余四项按调用统计，分别是同号已计、外层调度（一次 `exec` 可包含多个操作）、无法核对、缺结束记录。编号缺失或冲突、同类操作无法可靠配对时，相关调用可能留在“无法核对”。复合命令、脚本里的路径也可能无法识别。

只有操作或只有调用时仍分别使用 `items`、`calls`。Preview 2 会整份优先采用操作记录。新版能打开旧报告，需重开原日志才能核对旧报告没有保留的调用。含混合统计的 JSON 请使用新版查看。

两种活动报告分别列出工具活动和压缩标记。未列路径的命令也可能读过文件，不能据此推算成功读取或同文重读。Codex 用本机日志结构和合成样本核过。Claude Code 仅依据公开字段和合成样本验证，[官方说明](https://code.claude.com/docs/en/sessions#where-transcripts-are-stored)指出本地记录的内部格式可能变化。

## 打开自己的日志

点「打开日志」或拖入一份完整的 `.jsonl`、`.jsonl.zstd` 或 `.zst` 文件。页面也能重新打开「导出匿名报告」生成的 `.json`。点「返回示例」清除当前报告。右上角可切换中英文。

- **路径与分享**　真实日志默认只显示文件编号。「显示路径」只对当前文件生效。即使打开了路径，网页导出仍会移除路径和正文。统计、文件编号及 DSH 行号、事件序号会保留，分享前请复核。匿名报告无法还原路径。
- **读取限制**　建议选已写完的日志。浏览器后台处理时可取消。纯文本分块读，压缩文件整体读入内存后逐帧解码。浏览器单帧上限 256 MiB，若超限或 WebAssembly 不可用，改用命令行或未压缩的 JSONL。工具不回写日志，不生成解压后的明文文件。
- **匿名快照**　用源码目录里的命令生成一份内嵌报告和完整界面的 HTML。文件名另取，已存在时停止。

```powershell
node build-viewer.mjs --snapshot "session.v4.jsonl.zstd" "my-session.html"
```

## 使用命令行

使用 Node.js 24，无需安装第三方包。在源码目录运行下列合成样本，换成自己的日志时替换文件名即可。

```powershell
node .\session-report.mjs .\example.jsonl --segments --repeats
node .\session-report.mjs .\example.codex.jsonl --top 10 --lang en
node .\session-report.mjs .\example.claude.jsonl --paths
```

`example.jsonl` 比网页的 DSH 示例短。工具读第 1 行，再读第 2 行，压缩后又读了没变的第 1 行。预期 **3 次成功，1 次同文重读**。F1 的两次结果为 #1 和 #8，压缩结束于 #6。

| 选项 | 用法 |
| --- | --- |
| `--lang en` | 英文输出，默认中文（`--lang zh`）。JSON 字段不随语言改变。 |
| `--top N` | 三种命令行报告默认列出前 20 个文件。0 隐藏榜单，总数和重读明细不变。导入网页时，榜单只含报告带来的文件。 |
| `--paths` | 在文本或 JSON 中加入真实路径，仅供本机核对。 |
| `--json` | 输出结构化报告。Codex 和 Claude Code 用 `--json` 即可导入网页。DSH 请用 `--json --repeats`。 |
| `--segments` | 仅 DSH。展开分段统计，DSH 的 JSON 始终包含分段。 |
| `--repeats` | 仅 DSH。分列同文重读和同行已变，含文件编号、起止行、两次结果的事件序号、跨过的压缩次数及首末结束序号。 |

## DSH 怎样算一次重读

开发版的 `--json --repeats` 将同文重读放在 `repeats`，同行已变放在 `changes`。两组明细均不附文字或摘要值。只能确认两次返回的文字有差异，无法判断谁在何时编辑了文件。旧报告保留原有统计，缺少的事件序号和读取顺序可重开原日志补算。含新字段的 JSON 请用新版查看。

两组明细中，跨过成功压缩的一对结果带有 `readAfterCompaction`。只看两次结果之间最后一次成功压缩，从结束后的第 1 个成功读取结果开始计数，包含所有文件、无路径和缺行号的成功读取，按结果返回顺序排列。搜索、失败和结果未知的请求不占位。筛选仅改变明细列表，导出仍含完整统计。同段重读不提供这个字段。

- DSH v4 日志需带 `session` 头，事件从 0 连续编号。遇到断帧、损坏的 JSON 或序号缺口会停止，不输出部分报告。
- 原生 `read` 按事件序号和调用编号核对结果，嵌套调用按子调用编号匹配。结果不明单列。`grep`、`glob` 另计。脚本或插件自行打开的文件可能未记录，分叉会话可能含继承历史。
- 对同一路径、同一起止行，比较最近两次返回的文字。相同计同文重读，不同计同行已变。部分重叠、缺行号或空结果无法认定同文重读。路径拼写变化会分开统计。
- 第 0 段从日志开头开始。每次成功压缩结束后另起一段，失败或未结束的压缩不分段，摘要事件单列。读取按结果返回时归段。上次读取在同段、紧邻上一段或更早的段，分别计入 `same - afterCompaction`、`fromPrevious`、`afterCompaction - fromPrevious`。
- 跨压缩只说明事件先后，不能据此判断模型是否遗忘或能节省多少费用。

## 测试与反馈

运行 `node --test` 验证合成样本。网页源码在 `web/`，修改后重新运行 `node build-viewer.mjs`。网页内嵌 zstddec 0.1.0 的解码器及[许可](web/vendor/LICENSE.zstddec)。

在 [Issues](https://github.com/TJMoWang/dsh-session-report/issues) 说明工具版本、日志格式、浏览器或 Node.js 版本、操作步骤、预期和实际结果。尽量用合成样本复现。私人日志、快照、路径、令牌和含私人内容的截图请留在工程目录及公开反馈之外。
