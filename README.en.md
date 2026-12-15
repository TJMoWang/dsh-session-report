# DSH Session Report · 洄读

[中文](README.md) · [One-minute walkthrough](START.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md)

Did the agent read new lines, see an edit, or retrieve the same text again? Open one local session log and the viewer detects its format automatically.

**[Download the Preview 2 viewer](https://github.com/TJMoWang/dsh-session-report/releases/download/v0.1.0-preview.2/dsh-session-report-viewer.zip)** · [Release notes, source and checksums](https://github.com/TJMoWang/dsh-session-report/releases/tag/v0.1.0-preview.2) · [Share demo feedback](https://github.com/TJMoWang/dsh-session-report/issues/new?title=%5BPreview%202%5D%20Demo%20feedback&body=This%20issue%20will%20be%20public.%20Keep%20logs%2C%20paths%2C%20snapshots%20and%20tokens%20private.%0A%0ADemo%20and%20browser%20version%0A%0AWhat%20I%20wanted%20to%20find%0A%0ASteps%20I%20tried%0A%0AWhat%20I%20saw%20and%20what%20I%20expected%0A)

Preview 2 adds file rankings for DeepSeek Harness v4 and experimental activity reports for Codex and Claude Code. All three formats have built-in demos.

## Try the viewer

**Development build** — Rebuild the viewer from this source to look up terms, inspect every read of a DSH file, filter rereads by position after compaction, compare changed results and reconcile Codex actions with tool calls. The Preview 2 download above predates these features.

Hover over a term with a dashed underline, focus it with Tab or tap it to learn what it means and how to use it. Press Esc to dismiss the explanation. Buttons keep their usual actions. You can also look up terms in **How to read this report**.

Unzip the viewer, open `session-report.html` in desktop Chrome or Edge and select **English**. Try it offline without an account or your own logs. With the source bundle, first run `node build-viewer.mjs` in the project directory using Node.js 24. To check a downloaded archive, compare its SHA-256 digest with `SHA256SUMS.txt` from the same release.

**One-minute challenge** — In the DSH v4 demo, open **File ranking** and search for `store.ts`. How often did the agent read each file? Which one returned identical text again? Select it and find the event numbers for one pair of reads.

<details>
<summary>Check your answer and explore the timeline and other demos</summary>

1. Select **DSH v4** from **Demo**. In **File ranking**, search for `store.ts`. The agent read `src/store.ts` 25 times, including 10 identical rereads. It read `test/store.ts` 4 times with no identical rereads. Select either file for its details. **Back to ranking** restores your search and page. Events `#5` and `#24` returned the same text from lines 7–28 of `src/store.ts`. Compaction ended at `#18`.
2. On the **Compaction timeline**, choose compaction 9. **Across this** shows 9 pairs. **Adjacent only** shows the 6 pairs separated by just this compaction. Expand `parser.ts` to see lines 73–91 returned at event `#229`, compaction ending at `#252`, and the same text returned at `#254`.
3. **Full session** counts each pair once. A pair spanning three compactions appears in three timeline bars, so adding bar heights would overcount rereads.
4. Switch **Demo** to **Codex** or **Claude Code** to explore activity. Both examples show two operations involving `parser.ts`. In the Claude Code example, one request later failed.

In the development build, select `src/store.ts` and **First after compaction** to see `#136` and `#318`. Clear the filter and expand `#24` to see a third read after compaction. Select **Changed** to find lines 219–227 at `#13` and `#15`.

Open `test/store.ts` and choose **All reads** to see `#179`, `#367`, `#369` and `#576` in return order. Search for `L30` to find both reads covering line 30 or `#369` to locate the changed result. The text changed for those lines, so the identical reread count stays at zero.

**All reads** shows the event number, line range and segment for each successful read of the selected file. The first comparable read of each exact range sets a baseline. Later reads of that range can return identical or changed text. Reads without a comparable range still count. Reopen the original log if an older report lacks this history.

Choose **Full session** on the **Compaction timeline** to switch between 93 identical pairs and 6 changed results across all files. The bars count only identical pairs.

</details>

## What each format can tell you

| Log | File list | Scope |
| --- | --- | --- |
| DeepSeek Harness v4 | Successful reads, identical rereads, rereads across compactions, and changed text | Sort by any of the four counts. Only DSH compares actual returned lines. |
| Codex rollout | Identifiable read hints | Recognizes structured reads and some single-path PowerShell `Get-Content` commands. Relative paths require a working directory recorded on the action. |
| Claude Code | `Read` requests deduplicated by call ID | Includes requests that later failed. Lists identifiable paths and does not inspect commands inside Bash or PowerShell. |

**Mixed Codex logs** — The development demo has 12 records. Two actions describe a read and an edit. The first read also appears as a call with the same ID, so it counts once. Another call reads the same path with a distinct ID and a result. Adding this call brings the total to 3 entries, including 2 read hints. A pending read stays outside the total.

The development build counts actions in `item_completed` first. One command can contain multiple actions. Direct calls in `response_item` are checked against compatible action categories using `call_id`, falling back to the item's `id` when the item lacks a call ID. Only distinct direct calls with a call ID and a result or terminal status are added. Failures and cancellations can have a terminal status.

Mixed reports use `basis: "mixed"`. In `reconciliation`, `recorded + added` equals the activity total. The other four counts describe calls left out of that sum. These include matched calls, wrappers (one `exec` may contain several actions), unresolved calls and calls with no end record. Missing or conflicting IDs and unpaired actions of a compatible type can leave calls unresolved. Compound commands and scripts can hide file paths.

Single-source reports still use `items` or `calls`. Preview 2 selected one source for the whole log. The new viewer can open older reports. Reopen the original log to check for calls missing from those reports. Use the new viewer for mixed JSON.

Both activity reports show tool activity and compaction markers. Other commands may also read files. These records cannot establish successful reads or identical rereads. Codex support was checked against local log structure and synthetic samples. Claude Code support was checked only against public fields and synthetic samples. [Anthropic documents](https://code.claude.com/docs/en/sessions#where-transcripts-are-stored) that the internal transcript format can change.

## Open your own log

Select **Open log** or drop one complete `.jsonl`, `.jsonl.zstd`, or `.zst` file onto the page. You can also reopen a `.json` file created with **Export report**. **Back to demo** clears the current report.

- **Paths and sharing** — Real files appear as IDs by default. **Show paths** applies only to the current file. Browser exports omit paths and text even when paths are visible. Review counts, file IDs and DSH read history before sharing. Line ranges and event numbers can reveal the order of reads. To recover paths, reopen the original log.
- **Input limits** — Choose a finished log. The viewer uses a cancellable background worker. It streams plain text in chunks and loads compressed input into memory before decoding each frame. If WebAssembly is unavailable or a frame exceeds 256 MiB, use plain JSONL or the CLI. The tools leave the log untouched and never write a decompressed copy to disk.
- **Standalone snapshot** — Run this command in the source directory to embed a report without paths or original text in a self-contained viewer. Choose a new output filename to avoid overwriting an existing file.

```sh
node build-viewer.mjs --snapshot "session.v4.jsonl.zstd" "my-session.html"
```

## Use the command line

Use Node.js 24. There are no packages to install. Run these examples from the source directory, then substitute your own log path.

```sh
node session-report.mjs example.jsonl --lang en --segments --repeats
node session-report.mjs example.codex.jsonl --lang en --top 10
node session-report.mjs example.claude.jsonl --lang en --paths
```

The small DSH fixture `example.jsonl` reads line 1, then line 2, then line 1 again after compaction. Expect **3 successful reads and 1 identical reread**. For file F1, the two results are events #1 and #8. Compaction ended at #6. These numbers correspond to `seq` in the log.

| Option | Effect |
| --- | --- |
| `--lang en` | English output. The default is Chinese (`--lang zh`). JSON fields stay the same. |
| `--top N` | CLI reports list the top 20 files by default. Use 0 to hide the table. Totals and DSH details stay complete. Only listed files can be selected in an imported ranking. Open the original log for a full ranking. |
| `--paths` | Include actual paths in text or JSON output. Keep this output private. |
| `--json` | Print structured data. For viewer import, use `--json` for Codex or Claude Code and `--json --repeats` for DSH. |
| `--segments` | DSH only. Show counts by segment. DSH JSON always includes segments. |
| `--repeats` | DSH only. List identical and changed results separately with file IDs, line ranges, result event numbers, compaction counts and first and last intervening compaction end events. |

## How DSH counts rereads

In the development build, `--json --repeats` includes `readHistory` for all successful reads with known paths, in return order, even for files outside the ranking. Each entry contains only the file ID (`id`), result event number (`resultSeq`) and line range (`range`, or `null` if unavailable for comparison). Successful reads without paths count toward the total but cannot be assigned to a file. Use the new viewer for JSON with these fields.

The report lists identical results in `repeats` and changed results in `changes`. Both lists omit text and digests. A change indicates a difference between results. It cannot identify who edited the file or when. Older reports retain their counts. Reopen the original log to recover missing event numbers or read positions.

In both lists, pairs spanning a completed compaction include `readAfterCompaction`. Count successful results across all files starting at 1 after the last successful compaction between the reads. Results without paths or line numbers count. Searches, failures and unknown outcomes do not. Filtering only changes the list, leaving exported reports intact. Same-segment pairs omit this field.

- A DSH v4 log needs a `session` header and consecutive event numbers starting at 0. Truncated frames, corrupt JSON, and sequence gaps stop analysis without a partial report.
- Native `read` results match by event sequence and call ID, nested results by subcall ID. Unconfirmed outcomes count as unknown. Searches with `grep` and `glob` count separately. Forks may include inherited history. Independent reads by scripts or plugins may go unrecorded.
- The analyzer compares the last two results for the same exact path and line range. Matching text counts as an identical reread. Different text counts as changed. Partial overlaps, missing line numbers, and empty results cannot establish an identical reread. Different path spellings count separately.
- Segment 0 starts at the beginning. Each successful compaction starts a new segment. Failed or unfinished compactions do not. Summaries count separately. Reads belong to the segment in which their results arrive. The previous result can be in the same segment (`same - afterCompaction`), the preceding segment (`fromPrevious`), or an older segment (`afterCompaction - fromPrevious`).
- The timeline shows when each reread happened. It cannot establish whether the agent forgot something or how much a different workflow would save.

## Tests and feedback

Run `node --test` against synthetic fixtures. Viewer sources live in `web/`. After edits, rerun `node build-viewer.mjs`. The viewer embeds the zstddec 0.1.0 decoder and its [license notices](web/vendor/LICENSE.zstddec).

Use [Issues](https://github.com/TJMoWang/dsh-session-report/issues) to describe the release, log format, browser or Node.js version, steps, expected result, and actual result. Try to reproduce the problem with a synthetic sample. Keep private logs, snapshots, paths, tokens, and personal screenshots out of the project directory and public reports.
