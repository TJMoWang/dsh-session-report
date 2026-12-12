# 洄读 · DSH Session Report

[English](README.en.md) · [一分钟试用](START.md) · [MIT 许可](LICENSE) · [第三方许可与来源](THIRD_PARTY.md)

同一个文件被打开了好几次，工具读的是新行、改过的文字，还是同一段原文？洄读在本机分析一份会话日志，自动识别格式。

**本机 Preview 2** 新增 DSH 文件排行，以及 Codex 和 Claude Code 的实验性活动报告。[已公开的 Preview 1](https://github.com/TJMoWang/dsh-session-report/releases/tag/v0.1.0-preview.1) 网页只支持 DSH v4 压缩时间线和重读明细，不含这三项新增功能。

## 先看一份示例

用桌面版 Chrome 或 Edge 打开离线包里的 `session-report.html`。不用登录、联网或启动服务器。只有源码时，先在工程目录用 Node.js 24 运行 `node build-viewer.mjs`。如需校验下载包，运行 `Get-FileHash .\dsh-session-report-viewer.zip -Algorithm SHA256`，与同一版本的 `SHA256SUMS.txt` 比对。

1. 在「切换示例」里选 **DSH v4**。点「文件排行」，搜索 `store.ts`。`src/store.ts` 成功读取 25 次，同文重读 10 次。`test/store.ts` 成功读取 4 次，同文重读 0 次。点文件看整份会话的重读明细，点「返回排行」保留搜索和页码。
2. 回「压缩时间线」选第 9 次压缩。9 对重读跨过本次，点「仅相邻两段」还剩 6 对，另 3 对跨过多次压缩。展开 `parser.ts`，第 73–91 行先后在事件 #229 和 #254 返回，中间的压缩结束于 #252。序号对应日志里的 `seq`。
3. 「整份会话」每对重读只算一次。跨过 3 次压缩的同一对重读会出现在 3 根柱上，所以不能把柱高相加当作总数。
4. 切换到 **Codex** 或 **Claude Code** 看活动分布。两份示例都列出两次与 `parser.ts` 有关的活动，Claude Code 示例里有一次请求后来失败了。

## 哪些数字可以比较

| 日志 | 文件列表统计什么 | 识别范围 |
| --- | --- | --- |
| DeepSeek Harness v4 | 成功读取、同文重读、跨压缩重读、同行已变 | 按结果里的完整路径分组，可按四列排序。仅此格式能核对返回的行号和文字。 |
| Codex rollout | 可辨认的读取线索 | 识别结构化读取和部分只含单个路径的 PowerShell `Get-Content` 命令。相对路径需要本次操作明确记录工作目录。 |
| Claude Code | 按调用编号去重的 `Read` 请求 | 包括后来失败的请求。只列有明确路径的文件，不解析 Bash 或 PowerShell 内部的文件操作。 |

Codex 以整份日志为单位选来源。优先统计已完成的操作记录，含失败操作。没有操作记录时，才统计有结果或终态的工具调用。这样可以避免重复计数，但混合日志中只出现在调用里的读取可能漏计。复合命令和脚本里的路径也可能无法识别。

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
| `--repeats` | 仅 DSH。列出每对重读的文件编号、起止行、两次结果的事件序号、跨过的压缩次数及首末结束序号。 |

## DSH 怎样算一次重读

- DSH v4 日志需带 `session` 头，事件从 0 连续编号。遇到断帧、损坏的 JSON 或序号缺口会停止，不输出部分报告。
- 原生 `read` 按事件序号和调用编号核对结果，嵌套调用按子调用编号匹配。结果不明单列。`grep`、`glob` 另计。脚本或插件自行打开的文件可能未记录，分叉会话可能含继承历史。
- 对同一路径、同一起止行，比较最近两次返回的文字。相同计同文重读，不同计同行已变。部分重叠、缺行号或空结果无法认定同文重读。路径拼写变化会分开统计。
- 第 0 段从日志开头开始。每次成功压缩结束后另起一段，失败或未结束的压缩不分段，摘要事件单列。读取按结果返回时归段。上次读取在同段、紧邻上一段或更早的段，分别计入 `same - afterCompaction`、`fromPrevious`、`afterCompaction - fromPrevious`。
- 跨压缩只说明事件先后，不能据此判断模型是否遗忘或能节省多少费用。

## 测试与反馈

运行 `node --test` 验证合成样本。网页源码在 `web/`，修改后重新运行 `node build-viewer.mjs`。网页内嵌 zstddec 0.1.0 的解码器及[许可](web/vendor/LICENSE.zstddec)。

在 [Issues](https://github.com/TJMoWang/dsh-session-report/issues) 说明工具版本、日志格式、浏览器或 Node.js 版本、操作步骤、预期和实际结果。尽量用合成样本复现。私人日志、快照、路径、令牌和含私人内容的截图请留在工程目录及公开反馈之外。
