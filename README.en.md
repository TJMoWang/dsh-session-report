# DSH Session Report · 洄读

[中文](README.md) · [One-minute walkthrough](START.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md)

When an agent opens the same file again, did it see new lines, edited text, or exactly what it saw before? DSH Session Report checks one DeepSeek Harness v4 session log and shows which identical rereads crossed a context compaction.

The viewer runs offline in desktop Chrome or Edge. It needs no account, server, or network connection. Both the viewer and the command line default to Chinese.

## Try the viewer

- **Offline bundle** — Download `dsh-session-report-viewer.zip` from [Releases](https://github.com/TJMoWang/dsh-session-report/releases). To verify it, compare its SHA-256 digest with the corresponding entry in `SHA256SUMS.txt` from the same release. Extract the archive, open `session-report.html` and select **English**.
- **Source checkout** — With Node.js 24, run `node build-viewer.mjs` in the project directory to create `session-report.html`. Open it and select **English**.

Start with the built-in synthetic session. Select compaction **9** on the timeline. Use the arrow keys to move between compactions. Switching languages keeps the selected compaction, search, page, and expanded rows.

| View | What it counts |
| --- | --- |
| **Across this** | All 9 pairs of identical reads that span compaction 9. Expand `parser.ts` to see lines 73–91 returned at event #229, compaction ending at #252, and the same text returned at #254. |
| **Adjacent only** | The 6 pairs with results in the two segments immediately before and after compaction 9. The other 3 pairs span additional compactions. |
| **Full session** | Each identical reread once, including those within a single segment. A pair spanning three compactions appears in three timeline bars, so adding the bar heights would overcount it. |

Select **Open log** or drag in a complete `.jsonl`, `.jsonl.zstd`, or `.zst` file. You can also open a `.json` report with reread details. The viewer selects the compaction crossed by the most pairs. If no pairs cross a compaction, it opens **Full session**.

## Privacy and sharing

Files from your log appear as IDs by default. Turn on **Show paths** and expand a row to see the full path when available. The demo uses fictional names.

**Export report** downloads a JSON report with paths removed, even when paths are visible. It retains counts, file IDs, line ranges, and event numbers. Review those details before sharing. To see paths again, reopen the original log.

From the source directory, you can also create a standalone HTML snapshot containing the viewer and a report without original filenames, paths, or text. Choose a new output filename. The command refuses to overwrite an existing file.

```sh
node build-viewer.mjs --snapshot "session.v4.jsonl.zstd" "my-session.html"
```

The tools read the log locally without modifying it or writing a decompressed copy to disk. Keep private logs, snapshots, screenshots, and reports with paths outside the project directory.

## Use the command line

Use Node.js 24 (tested on 24.14.0). There are no packages to install. Run these commands from the source directory.

```sh
node session-report.mjs example.jsonl --lang en --segments --repeats
```

This small fixture reads line 1, then line 2, then line 1 again after a successful compaction. Expect **3 successful reads, 1 identical reread, and 1 reread across a compaction**. For file F1, the first result, compaction end, and second result have event numbers 1, 6, and 8. Look for the `seq` field in the log. It differs from the line number in the file.

Replace the input filename below with the path to your own log.

```sh
node session-report.mjs "session.v4.jsonl.zstd" --lang en --top 10
node session-report.mjs "session.v4.jsonl.zstd" --lang en --paths
node session-report.mjs "session.v4.jsonl.zstd" --lang en --json --repeats
```

| Option | Effect |
| --- | --- |
| `--lang en` | English output. Use `--lang zh` for Chinese. |
| `--top N` | List up to N files, ranked by successful reads and then identical rereads. The default is 20. Use 0 to hide the table. Totals and reread details stay complete. |
| `--paths` | Include actual paths in text or JSON output. Keep this output private. The default report omits paths, search terms, source text, summaries, and content hashes. |
| `--segments` | Show counts by segment. Segment 0 starts at the beginning. Each successful compaction ends one segment and starts the next. A read belongs to the segment in which its result arrived. |
| `--repeats` | List file IDs, line ranges, both result events, the number of compactions crossed, and the first and last intervening compaction end events. |
| `--json` | Print structured data including `segments`. Add `--repeats` for a viewer-compatible report. |

## How the counts work

- **Reads** include native and nested `read` requests. Native results match by event sequence and call ID, nested results by subcall ID. Missing or unconfirmed outcomes count as unknown. The report counts `grep` and `glob` searches separately.
- **Files** use the exact path returned by a successful read. Renamed files and different path spellings count separately. IDs follow the order of first successful reads and apply only to that log.
- **Identical rereads** compare returned text with the previous result for the same path and exact start and end lines. A changed result for that range counts as changed. Partial overlaps, missing line numbers, and empty results cannot establish an identical reread.
- **Compactions** match starts and ends by ID. An end with an error counts as failed. A missing end counts as unfinished. Neither starts a new segment. Summary events have their own count.
- **Reread totals** split into three groups by where the earlier result occurred. Within a segment, `same - afterCompaction` counts pairs in that segment, `fromPrevious` counts pairs from the immediately preceding segment, and `afterCompaction - fromPrevious` counts pairs from earlier segments.

The log can show when a reread happened. It cannot establish why the agent reread a file, whether it remembered the text, or how much a different workflow would save. Forked sessions may include inherited events. Reads made independently by shell commands, scripts, or plugins are outside these counts.

## Input limits and tests

Use a finished DSH v4 log with a `session` header and consecutive event numbers starting at 0. Truncated frames, corrupt JSON, and sequence gaps stop analysis without a partial report.

The viewer uses a cancellable background worker. It streams plain text in chunks and loads compressed input into memory before decoding each frame. Browser decoding requires WebAssembly and supports frames up to 256 MiB. If WebAssembly is unavailable or a frame exceeds this limit, use plain JSONL or the command line.

Run `node --test` against synthetic fixtures. The viewer source lives in `web/` and shares the analyzer in `report.mjs` with the CLI. After editing the source, run `node build-viewer.mjs` again.

The embedded WebAssembly decoder comes from zstddec 0.1.0. The MIT and BSD license notices for zstddec and Zstandard are in [web/vendor/LICENSE.zstddec](web/vendor/LICENSE.zstddec) and embedded in the generated HTML.

## Report a problem

Use [Issues](https://github.com/TJMoWang/dsh-session-report/issues) to describe your release, browser or Node.js version, steps, expected result and actual result. Try to reproduce the problem with the built-in demo or `example.jsonl`. Keep original logs, real paths, tokens and private screenshots out of public reports.
