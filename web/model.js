// Pure data layer shared by the offline viewer and its Node tests.
// The history has one result per row. In a comparison, either endpoint can match.
function matchesRead(row, search, pair = false) {
  const { resultSeq, previousResultSeq, range } = row;
  if (search.startsWith('#')) return search === '#' + resultSeq || (pair && search === '#' + previousResultSeq);
  if (/^l\d/.test(search)) {
    if (!range) return false;
    const lines = search.slice(1);
    if (!/^\d+$/.test(lines)) return lines === range;
    const [first,last] = range.split('-').map(Number);
    return first <= Number(lines) && Number(lines) <= last;
  }
  return !!range?.includes(search) || String(resultSeq).includes(search) ||
    (pair && String(previousResultSeq).includes(search));
}

function activityView(report) {
  const check = ok => { if (!ok) throw Error('活动报告字段缺失或无效。'); };
  const shape = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).every(k => keys.includes(k));
  const integer = n => Number.isSafeInteger(n) && n >= 0;
  const mixed = report.format === 'codex' && report.basis === 'mixed';
  const keys = ['format','basis','events','compactions','groups','files','fileCount'];
  if (mixed) keys.push('reconciliation');
  check(shape(report,keys));
  check(['codex','claude'].includes(report.format) && (report.basis === 'calls' ||
    (report.format === 'codex' && report.basis === 'items') || mixed));
  check(integer(report.events) && report.events > 0 && integer(report.compactions) && report.compactions <= report.events);
  check(Array.isArray(report.files) && Array.isArray(report.groups) && integer(report.fileCount) && report.files.length <= report.fileCount);
  const allowed = new Set(['command','read','search','edit','mcp','agent','other']);
  let actions = 0;
  for (const g of report.groups) {
    check(shape(g,['kind','count']) && allowed.delete(g.kind) && integer(g.count) && g.count > 0);
    actions += g.count;
  }
  check(integer(actions));
  if (mixed) {
    const r = report.reconciliation;
    const fields = ['recorded','added','matched','unresolved','wrappers','pending'];
    check(shape(r,fields) && fields.every(k => Object.hasOwn(r,k) && integer(r[k])));
    check(r.recorded > 0 && r.recorded + r.added === actions && r.matched <= r.recorded);
    // One item may expand into many parsed actions. Bound calls by the rows
    // left after the session header and at least one item per matched call.
    const calls = r.added + r.matched + r.unresolved + r.wrappers + r.pending;
    check(calls > 0 && calls + 1 + Math.max(1,r.matched) <= report.events);
  }
  const reads = report.groups.find(g => g.kind === 'read')?.count || 0;
  let remaining = reads;
  const files = new Map(), paths = new Set();
  for (const f of report.files) {
    check(shape(f,['id','count','path']) && integer(f.count) && f.count > 0 && typeof f.id === 'string' &&
      /^F[1-9]\d*$/.test(f.id) && Number(f.id.slice(1)) <= report.fileCount && !files.has(f.id));
    if (Object.hasOwn(f,'path')) {
      check(typeof f.path === 'string' && f.path.length > 0 && !paths.has(f.path) &&
        !/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(f.path));
      paths.add(f.path);
    }
    files.set(f.id,f);
    remaining -= f.count;
  }
  check(remaining >= report.fileCount - files.size);
  return { activity:true, files, boundaries:[], pairs:[] };
}

function rankFiles(files, key, search, visiblePaths) {
  const q = search.trim().toLowerCase();
  const exactId = /^f[1-9]\d*$/.test(q);
  return files.filter(f => exactId ? f.id.toLowerCase() === q :
    !q || f.id.toLowerCase().includes(q) || (visiblePaths && f.path?.toLowerCase().includes(q)))
    .sort((a,b) => b[key]-a[key] || (b.reads || 0)-(a.reads || 0) ||
      (b.same || 0)-(a.same || 0) || Number(a.id.slice(1))-Number(b.id.slice(1)));
}

function buildView(report) {
  if (report?.format) return activityView(report);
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

  shape(report, ['events', 'seeded', 'requests', 'reads', 'compactions', 'totals', 'segments', 'files'],
    ['repeats', 'changes', 'readHistory']);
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
  const hasChanges = own(report, 'changes');
  if (hasChanges) check(Array.isArray(report.changes) && report.changes.length === totals.changed);
  check(requests.read + requests.grep + requests.glob + reads.ok + reads.failed + reads.skipped
    + compactions.started + compactions.completed + compactions.failed + compactions.summaries <= events);
  const knownReads = reads.ok - reads.noPath;
  const history = own(report, 'readHistory') ? new Map() : undefined;
  if (history) check(hasChanges && Array.isArray(report.readHistory) && report.readHistory.length === knownReads);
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

  const buckets = [];
  let precedingReads = 0;
  for (const [i, s] of segments.entries()) {
    counts(s, ['index', 'startSeq', 'reads', 'same', 'afterCompaction', 'fromPrevious', 'changed']);
    check(s.index === i && (i === 0 ? s.startSeq === 0 : s.startSeq > segments[i - 1].startSeq));
    check(s.same + s.changed <= s.reads && s.fromPrevious <= s.afterCompaction && s.afterCompaction <= s.same);
    // Each earlier success and completed compaction needed both a start and an end.
    check(s.startSeq >= 2 * (precedingReads + i));
    if (i) check(segments[i - 1].reads < s.startSeq - segments[i - 1].startSeq);
    buckets.push({ direct: [], returning: [], same: 0, changed: 0, delta: 0, evidence: 0, precedingReads });
    precedingReads += s.reads;
  }
  check(precedingReads === reads.ok && segments.at(-1).reads <= events - segments.at(-1).startSeq);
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

  function checkRange(range) {
    check(typeof range === 'string' && /^[1-9]\d*-[1-9]\d*$/.test(range));
    const [a, b] = range.split('-').map(Number);
    check(integer(a) && integer(b) && a <= b);
  }
  function parsePair(row) {
    counts(row, ['previousResultSeq', 'resultSeq', 'compactions'],
      ['id', 'range', 'firstEndSeq', 'lastEndSeq'], ['readAfterCompaction']);
    check(validFileId(row.id));
    checkRange(row.range);
    check(row.previousResultSeq > 0 && row.previousResultSeq < row.resultSeq && row.resultSeq < events);
    const from = segmentOf(row.previousResultSeq), to = segmentOf(row.resultSeq);
    check(row.compactions === to - from);
    check(row.firstEndSeq === (from === to ? null : segments[from + 1].startSeq - 1));
    check(row.lastEndSeq === (from === to ? null : segments[to].startSeq - 1));
    if (history && from < to) check(own(row, 'readAfterCompaction'));
    if (own(row, 'readAfterCompaction')) {
      const n = row.readAfterCompaction;
      check(from < to && integer(n) && n > 0 && n <= segments[to].reads);
    }
    return { ...row, from, to };
  }

  // A result can end one comparison and start the next, even across the two lists.
  // Older reports omit the changed pairs, so their chains may contain gaps.
  const comparisons = repeats.map(row => ({ pair:parsePair(row), changed:false }));
  if (hasChanges) for (const row of report.changes) comparisons.push({ pair:parsePair(row), changed:true });
  comparisons.sort((a,b) => a.pair.resultSeq - b.pair.resultSeq);
  const pairs = [], changes = hasChanges ? [] : undefined;
  const byFile = new Map(), seen = new Map(), latest = new Map();
  for (const { pair, changed } of comparisons) {
    const { id, from, to, previousResultSeq, resultSeq } = pair;
    const key = id + ':' + pair.range;
    const last = latest.get(key);
    check(!seen.has(resultSeq));
    if (last !== undefined) check(hasChanges ? last === previousResultSeq : last <= previousResultSeq);
    check(!seen.has(previousResultSeq) || last === previousResultSeq);
    const stats = byFile.get(id) || { same: 0, crossing: 0, changed: 0, evidence: 0 };
    if (!seen.has(previousResultSeq)) {
      buckets[from].evidence++;
      stats.evidence++;
      seen.set(previousResultSeq, { segment:from });
    }
    seen.set(resultSeq, { segment:to, order:pair.readAfterCompaction });
    latest.set(key, resultSeq);
    buckets[to].evidence++;
    stats.evidence++;
    byFile.set(id, stats);
    if (changed) {
      changes.push(pair);
      buckets[to].changed++;
      stats.changed++;
      continue;
    }
    pairs.push(pair);
    buckets[to].same++;
    stats.same++;
    if (from !== to) {
      stats.crossing++;
      buckets[to].returning.push(pair);
      if (to === from + 1) buckets[to].direct.push(pair);
      buckets[from + 1].delta++;
      if (buckets[to + 1]) buckets[to + 1].delta--;
    }
  }
  // Pair lists alone cannot reconstruct first reads or returns without a usable range.
  // With full history, every later return of an exact range must match one pair.
  if (history) {
    latest.clear();
    let previousSeq = 0, nextPair = 0, noWindow = 0;
    for (const row of report.readHistory) {
      shape(row, ['id', 'resultSeq', 'range']);
      const { id, resultSeq, range } = row;
      check(validFileId(id) && integer(resultSeq) && previousSeq < resultSeq && resultSeq < events);
      previousSeq = resultSeq;
      const segment = segmentOf(resultSeq);
      if (!seen.has(resultSeq)) {
        seen.set(resultSeq, { segment });
        buckets[segment].evidence++;
      }
      if (!history.has(id)) {
        check(id === 'F' + (history.size + 1));
        history.set(id, []);
      }
      const entry = { id, resultSeq, range, segment, kind: 'unknown' };
      if (range === null) {
        noWindow++;
      } else {
        checkRange(range);
        const key = id + ':' + range;
        const prior = latest.get(key);
        if (prior === undefined) {
          entry.kind = 'first';
        } else {
          const match = comparisons[nextPair++];
          check(match && match.pair.resultSeq === resultSeq && match.pair.previousResultSeq === prior &&
            match.pair.id === id && match.pair.range === range);
          entry.kind = match.changed ? 'changed' : 'same';
          entry.previousResultSeq = prior;
        }
        latest.set(key, resultSeq);
      }
      history.get(id).push(entry);
    }
    check(nextPair === comparisons.length && history.size === totals.files && noWindow === reads.noWindow);
    let multiple = 0;
    for (const [id, rows] of history) {
      if (rows.length > 1) multiple++;
      const file = files.get(id);
      if (file) check(rows.length === file.reads && rows.filter(r => r.range === null).length === file.noWindow);
    }
    check(multiple === totals.multipleReads);
  }
  // A position must leave room for every known read before and after it.
  // Reports from older viewers have no positions. Never infer one from a row index.
  let activeSegment = -1, minimum = 0, remainingEvidence = 0, lastPosition;
  const ordered = history ? report.readHistory.map(r => r.resultSeq) : [...seen.keys()].sort((a,b) => a-b);
  for (const seq of ordered) {
    const { segment, order } = seen.get(seq);
    if (segment !== activeSegment) {
      activeSegment = segment;
      minimum = 0;
      lastPosition = undefined;
      remainingEvidence = buckets[segment].evidence;
    }
    minimum++;
    remainingEvidence--;
    check(2 * (buckets[segment].precedingReads + segment + (order ?? minimum)) <= seq + 1);
    if (order === undefined) continue;
    const section = segments[segment];
    const end = segment + 1 < segments.length ? segments[segment+1].startSeq - 1 : events;
    check(order >= minimum && order + remainingEvidence <= section.reads);
    check(order <= seq - section.startSeq + 1 && section.reads - order <= end - seq - 1);
    if (lastPosition) check(order - lastPosition.order <= seq - lastPosition.seq);
    lastPosition = { seq, order };
    minimum = order;
  }
  check(byFile.size <= totals.multipleReads);
  for (const f of listed) {
    const stats = byFile.get(f.id);
    check(f.same === (stats?.same ?? 0) && f.afterCompaction === (stats?.crossing ?? 0));
    if (hasChanges) check(f.changed === (stats?.changed ?? 0));
    check((stats?.evidence ?? 0) + f.noWindow <= f.reads);
  }
  // Omitted files still need room for the reads visible in the two lists.
  let unlistedFiles = 0, unlistedReads = 0;
  for (const [id, stats] of byFile) {
    if (files.has(id)) continue;
    unlistedFiles++;
    unlistedReads += stats.evidence;
  }
  const otherMinimum = (missing - unlistedFiles) + (extraMultiple - unlistedFiles);
  check(unlistedFiles <= extraMultiple && unlistedReads + otherMinimum <= extraReads);
  check(unlistedReads + reads.noWindow - sum(listed, 'noWindow') <= extraReads);

  let crossingCount = 0;
  const boundaries = [];
  for (const [index, after] of segments.entries()) {
    const { direct, returning, same, changed, delta, evidence } = buckets[index];
    check(evidence <= after.reads && same === after.same);
    if (hasChanges) check(changed === after.changed);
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
  return { boundaries, files, pairs, changes, history };
}
