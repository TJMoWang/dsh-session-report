// Pure data layer shared by the offline viewer and its Node tests.
function buildView(report) {
  function check(ok, message = '报告字段缺失或统计不一致，请重新生成完整的 JSON 报告。') {
    if (!ok) throw new Error(message);
  }
  const integer = n => Number.isSafeInteger(n) && n >= 0;
  const own = (row, key) => Object.prototype.hasOwnProperty.call(row, key);
  function shape(row, required, optional = []) {
    check(row !== null && typeof row === 'object' && !Array.isArray(row));
    check(required.every(key => own(row, key)));
    check(Object.keys(row).every(key => required.includes(key) || optional.includes(key)));
  }
  function counts(row, keys, extras = [], optional = []) {
    shape(row, [...keys, ...extras], optional);
    check(keys.every(key => integer(row[key]) && row[key] <= report.events));
  }
  const sum = (items, key) => items.reduce((n, item) => n + item[key], 0);
  const validFileId = id => typeof id === 'string' && /^F[1-9]\d*$/.test(id)
    && Number(id.slice(1)) <= report.totals.files;

  shape(report, ['events', 'seeded', 'requests', 'reads', 'compactions', 'totals', 'segments', 'files'], ['repeats']);
  const { requests, reads, compactions, totals, files: listed, segments, repeats, events } = report;
  check(Array.isArray(repeats), '报告缺少重读明细，请用 --json --repeats 重新生成。');
  check(Array.isArray(listed) && Array.isArray(segments) && integer(events) && typeof report.seeded === 'boolean');
  counts(requests, ['read', 'grep', 'glob']);
  counts(reads, ['ok', 'failed', 'skipped', 'unknown', 'noPath', 'noWindow']);
  counts(compactions, ['started', 'completed', 'failed', 'unfinished', 'summaries']);
  counts(totals, ['files', 'multipleReads', 'same', 'afterCompaction', 'changed']);
  check(requests.read === reads.ok + reads.failed + reads.skipped + reads.unknown);
  check(compactions.started === compactions.completed + compactions.failed + compactions.unfinished);
  check(segments.length === compactions.completed + 1 && repeats.length === totals.same);
  check(requests.read + requests.grep + requests.glob + reads.ok + reads.failed + reads.skipped
    + compactions.started + compactions.completed + compactions.failed + compactions.summaries <= events);
  const knownReads = reads.ok - reads.noPath;
  check(totals.files + totals.multipleReads <= knownReads && totals.multipleReads <= totals.files);
  check(reads.noWindow + totals.same + totals.changed <= knownReads && listed.length <= totals.files);

  const files = new Map();
  const paths = new Set();
  for (const f of listed) {
    counts(f, ['reads', 'same', 'afterCompaction', 'changed', 'noWindow'], ['id'], ['path']);
    check(validFileId(f.id) && !files.has(f.id) && f.reads > 0);
    check(f.noWindow + f.same + f.changed <= f.reads && f.afterCompaction <= f.same);
    if (own(f, 'path')) {
      check(typeof f.path === 'string' && f.path.length > 0 && !paths.has(f.path)
        && !/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(f.path),
      '文件路径格式不安全，请用隐藏路径的报告。');
      paths.add(f.path);
    }
    files.set(f.id, f);
  }
  // --top can omit files, but never segments or matching read pairs.
  const missing = totals.files - listed.length;
  const extraReads = knownReads - sum(listed, 'reads');
  const extraMultiple = totals.multipleReads - listed.filter(f => f.reads > 1).length;
  check(extraMultiple >= 0 && extraMultiple <= missing && extraReads >= missing + extraMultiple);
  check(extraMultiple > 0 || extraReads === missing);
  for (const key of ['same', 'afterCompaction', 'changed', 'noWindow']) {
    const rest = (key === 'noWindow' ? reads.noWindow : totals[key]) - sum(listed, key);
    check(rest >= 0 && rest <= extraReads);
  }

  for (const [i, s] of segments.entries()) {
    counts(s, ['index', 'startSeq', 'reads', 'same', 'afterCompaction', 'fromPrevious', 'changed']);
    check(s.index === i && (i === 0 ? s.startSeq === 0 : s.startSeq > segments[i - 1].startSeq));
    check(s.same + s.changed <= s.reads && s.fromPrevious <= s.afterCompaction && s.afterCompaction <= s.same);
  }
  check(sum(segments, 'reads') === reads.ok);
  for (const key of ['same', 'afterCompaction', 'changed']) check(sum(segments, key) === totals[key]);
  function segmentOf(seq) {
    let left = 0, right = segments.length;
    while (left + 1 < right) {
      const mid = Math.floor((left + right) / 2);
      if (segments[mid].startSeq <= seq) left = mid;
      else right = mid;
    }
    // A compaction/end cannot also be a read result.
    check(right === segments.length || segments[right].startSeq - 1 !== seq);
    return left;
  }

  const pairs = repeats.map(row => {
    counts(row, ['previousResultSeq', 'resultSeq', 'compactions'], ['id', 'range', 'firstEndSeq', 'lastEndSeq']);
    check(validFileId(row.id) && typeof row.range === 'string' && /^[1-9]\d*-[1-9]\d*$/.test(row.range));
    const [a, b] = row.range.split('-').map(Number);
    check(integer(a) && integer(b) && a <= b);
    check(row.previousResultSeq < row.resultSeq && row.resultSeq < events);
    const from = segmentOf(row.previousResultSeq), to = segmentOf(row.resultSeq);
    check(row.compactions === to - from);
    check(row.firstEndSeq === (from === to ? null : segments[from + 1].startSeq - 1));
    check(row.lastEndSeq === (from === to ? null : segments[to].startSeq - 1));
    return { ...row, from, to };
  }).sort((a, b) => a.resultSeq - b.resultSeq);

  const buckets = segments.map(() => ({ direct: [], returning: [], same: 0, delta: 0, evidence: 0 }));
  const byFile = new Map(), seen = new Map(), latest = new Map();
  for (const pair of pairs) {
    const { id, from, to, previousResultSeq, resultSeq } = pair;
    const key = id + ':' + pair.range;
    const last = latest.get(key);
    check(!seen.has(resultSeq) && (last === undefined || last <= previousResultSeq));
    check(!seen.has(previousResultSeq) || last === previousResultSeq);
    const stats = byFile.get(id) || { same: 0, crossing: 0, evidence: 0 };
    if (!seen.has(previousResultSeq)) {
      buckets[from].evidence++;
      stats.evidence++;
    }
    seen.set(previousResultSeq, true);
    seen.set(resultSeq, true);
    latest.set(key, resultSeq);
    buckets[to].evidence++;
    stats.evidence++;
    buckets[to].same++;
    stats.same++;
    if (from !== to) {
      stats.crossing++;
      buckets[to].returning.push(pair);
      if (to === from + 1) buckets[to].direct.push(pair);
      buckets[from + 1].delta++;
      if (buckets[to + 1]) buckets[to + 1].delta--;
    }
    byFile.set(id, stats);
  }
  check(byFile.size <= totals.multipleReads);
  for (const f of listed) {
    const stats = byFile.get(f.id);
    check(f.same === (stats?.same ?? 0) && f.afterCompaction === (stats?.crossing ?? 0));
    check((stats?.evidence ?? 0) + f.noWindow <= f.reads);
  }

  let crossingCount = 0;
  const boundaries = [];
  for (const [index, after] of segments.entries()) {
    const { direct, returning, same, delta, evidence } = buckets[index];
    check(evidence <= after.reads && same === after.same);
    check(direct.length === after.fromPrevious && returning.length === after.afterCompaction);
    if (!index) continue;
    crossingCount += delta;
    boundaries.push({
      index, seq: after.startSeq - 1, before: segments[index - 1], after,
      direct, returning, crossingCount,
      // One long-gap pair can cross thousands of boundaries. Only expand a selected boundary.
      get crossing() { return pairs.filter(pair => pair.from < index && index <= pair.to); },
    });
  }
  return { boundaries, files, pairs };
}
