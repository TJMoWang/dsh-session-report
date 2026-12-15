'use strict';
const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString('en-US');
const pad = n => String(n).padStart(2, '0');
const tabs = Array.from(document.querySelectorAll('[data-mode]'));
const example = JSON.parse($('sample').textContent);
const perPage = 12;
const refreshLabels = bindLabels(document);
const sourceLabels = { sample:'示例会话', log:'本机日志', report:'本机报告', snapshot:'匿名快照' };
const englishSources = { sample:'Demo session', log:'Local log', report:'Local report', snapshot:'Snapshot' };
const pairCount = n => ui(fmt(n) + ' 对重读', fmt(n) + (n === 1 ? ' pair' : ' pairs'));
let lastError = '';
let report, view, selected = 0, mode, page, source, showChanges, showHistory, active = null, toastTimer;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function term(key, label = ui(...termHelp[key]), cls = '') {
  const button = el('button', cls ? 'term ' + cls : 'term', label);
  button.dataset.term = key;
  return button;
}
function metric(key, label, count) {
  const item = term(key, '', 'metric');
  item.append(el('span','',label), ' ', el('b','',fmt(count)));
  $('stats').append(item);
}

// Plain terms open on tap. Existing controls keep their original click action.
const bubble = $('termTip');
let anchorTerm, termTimer, tappedTerm;
function dismissTerm() {
  clearTimeout(termTimer);
  anchorTerm?.removeAttribute('aria-describedby');
  anchorTerm = tappedTerm = null;
  bubble.hidden = true;
}
function revealTerm(node) {
  dismissTerm();
  if (!node.getClientRects().length) return;
  hideTip();
  const [zh,en,description,translation] = termHelp[node.dataset.term];
  bubble.firstElementChild.textContent = ui(zh,en);
  $('termDefinition').textContent = ui(description,translation);
  anchorTerm = node;
  node.setAttribute('aria-describedby','termDefinition');
  const box = node.getBoundingClientRect();
  const center = box.left + box.width / 2;
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  bubble.hidden = false;
  const left = Math.max(10, Math.min(center - bubble.offsetWidth/2, width - bubble.offsetWidth - 10));
  const above = box.top > bubble.offsetHeight + 20 || box.top > height - box.bottom;
  const top = above ? box.top - bubble.offsetHeight - 10 : box.bottom + 10;
  bubble.style.left = left + 'px';
  bubble.style.top = Math.max(8,Math.min(top, height - bubble.offsetHeight - 8)) + 'px';
  bubble.classList.toggle('above',above);
  bubble.style.setProperty('--pointer',Math.max(17,Math.min(center-left,bubble.offsetWidth-17)) + 'px');
}
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch') return;
  if (bubble.contains(e.target)) return clearTimeout(termTimer);
  const node = e.target.closest('[data-term]');
  if (!node || node.contains(e.relatedTarget)) return;
  clearTimeout(termTimer);
  if (node !== anchorTerm) {
    dismissTerm();
    termTimer = setTimeout(() => revealTerm(node), 200);
  }
});
document.addEventListener('pointerout', e => {
  if (e.pointerType === 'touch') return;
  const node = e.target.closest('[data-term], #termTip');
  if (!node || node.contains(e.relatedTarget)) return;
  clearTimeout(termTimer);
  termTimer = setTimeout(dismissTerm, 180);
});
document.addEventListener('focusin', e => {
  if (e.target.matches('[data-term]:focus-visible')) revealTerm(e.target);
});
document.addEventListener('focusout', e => {
  if (anchorTerm === e.target) dismissTerm();
});
document.addEventListener('click', e => {
  if (bubble.contains(e.target)) return;
  const node = e.target.closest('.term');
  if (!node || node === tappedTerm) return dismissTerm();
  revealTerm(node);
  tappedTerm = node;
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') dismissTerm(); });
window.addEventListener('resize',dismissTerm);
window.addEventListener('scroll',e => {
  if (e.target === bubble) return;
  // Tabbing to a term below the fold scrolls the page after focusin.
  if (anchorTerm?.matches(':focus-visible')) {
    const rect = anchorTerm.getBoundingClientRect();
    if (rect.top >= 0 && rect.bottom <= innerHeight) return revealTerm(anchorTerm);
  }
  dismissTerm();
},true);
window.addEventListener('blur',dismissTerm);

function openGuide() {
  const glossary = $('glossary');
  const list = glossary.querySelector('dl');
  const keys = new Set(['dsh','codex','claude']);
  for (const node of document.querySelectorAll('[data-term]')) {
    if (node.getClientRects().length) keys.add(node.dataset.term);
  }
  if (!view.activity) {
    for (const key of ['history','changed','first','noWindow','range','seq','segment','comparison','gap','order','paths'])
      keys.add(key);
  }
  list.replaceChildren();
  for (const key of keys) {
    const [zh,en,description,translation] = termHelp[key];
    list.append(el('dt','',ui(zh,en)),el('dd','',ui(description,translation)));
  }
  glossary.open = false;
  $('manual').showModal();
  $('manual').scrollTop = 0;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  svg.setAttribute('class','icon');
  svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','#' + name);
  svg.append(use);
  return svg;
}
function tell(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => $('toast').hidden = true, 3200);
}
function failed(message) {
  lastError = message;
  $('notice').replaceChildren(el('span','',ui(message + ' 仍显示上一次的结果。',
    englishDiagnostic(message) + ' The previous result is still shown.')));
  const dismiss = el('button','square');
  dismiss.append(icon('close'));
  dismiss.setAttribute('aria-label',ui('关闭提示','Dismiss'));
  dismiss.onclick = () => $('notice').hidden = true;
  $('notice').append(dismiss);
  $('notice').hidden = false;
  $('notice').scrollIntoView({block:'nearest'});
}

function display(data, kind) {
  const next = buildView(data);
  dismissTerm();
  showHistory = false;
  report = data;
  view = next;
  source = kind;
  section = view.activity ? 'ranking' : 'timeline';
  rankOrder = view.activity ? 'count' : 'reads';
  savedRanking = focusedFile = null;
  showChanges = !view.activity && !report.totals.same && !!report.totals.changed;
  const sample = source === 'sample';
  $('notice').hidden = true;
  $('reset').hidden = sample;
  $('source').classList.toggle('sample',sample);
  $('paths').checked = false;
  $('readOrder').value = '0';
  $('query').value = '';
  drawSummary();
  const best = view.boundaries.reduce((winner,b) => !winner || b.crossingCount > winner.crossingCount ? b : winner, null);
  selected = best?.index ?? 0;
  mode = best?.crossingCount ? 'all' : 'session';
  updateView();
  drawChart();
  select(selected, false);
  $('toast').hidden = true;
  if (!sample) tell(ui('已在本机分析 ' + fmt(data.events) + ' 条事件', 'Analyzed ' + fmt(data.events) + ' events locally'));
}

function drawSummary() {
  const data = report;
  const { reads, compactions, totals } = data;
  $('source').textContent = ui(sourceLabels[source],englishSources[source]);
  $('source').dataset.term = source === 'sample' ? data.format || 'dsh' : source;
  $('demoSelect').dataset.term = data.format || 'dsh';
  const format = data.format === 'codex' ? 'Codex' : data.format === 'claude' ? 'Claude Code' : 'DSH';
  document.title = ui('洄读 · ' + format + ' 会话体检',format + ' Session Report');
  $('reportCommand').textContent = view.activity ? 'node session-report.mjs session.jsonl --json' :
    'node session-report.mjs session.v4.jsonl.zstd --json --repeats';
  if (view.activity) return drawActivity();
  $('activityBars').replaceChildren();
  $('stats').replaceChildren();
  metric('reads',ui('成功读取','Reads'),reads.ok);
  metric('files',ui('文件','Files'),totals.files);
  metric('completed',ui('成功压缩','Compactions'),compactions.completed);
  metric('same',ui('同文重读','Identical rereads'),totals.same);
  metric('afterCompaction',ui('同文跨压缩','Identical across compactions'),totals.afterCompaction);
  $('more').textContent = english ?
    'Read requests ' + fmt(data.requests.read) + ' (' + fmt(reads.ok) + ' successful, ' + reads.failed +
    ' failed, ' + reads.skipped + ' skipped, ' + reads.unknown + ' unknown). Content searches ' + data.requests.grep +
    ', file name searches ' + data.requests.glob + '. Failed compactions ' + compactions.failed +
    ', unfinished ' + compactions.unfinished + '. Changed results for the same lines ' + totals.changed +
    '. Successful reads missing a path ' + reads.noPath + ', with a path but no comparable range ' + reads.noWindow +
    '.' + (data.seeded ? ' Includes inherited history.' : '') :
    '读取请求 ' + readsText(data) + '。内容搜索 ' + data.requests.grep + ' 次，文件名匹配 ' +
    data.requests.glob + ' 次。压缩失败 ' + compactions.failed + ' 次，未结束 ' + compactions.unfinished +
    ' 次。同行文字发生变化 ' + totals.changed + ' 次。成功读取中缺路径 ' + reads.noPath +
    ' 次，另有 ' + reads.noWindow + ' 次缺少可比行段。' + (data.seeded ? '这份会话包含继承历史。' : '');
}

function readsText(data) {
  const r = data.reads;
  return fmt(data.requests.read) + ' 次，成功 ' + fmt(r.ok) + '，失败 ' + r.failed +
    '，未执行 ' + r.skipped + '，结果未知 ' + r.unknown;
}

function hideTip() { $('tip').hidden = true; }
function updateHints() {
  const rail = $('scrollplot');
  const scroll = rail.scrollWidth > rail.clientWidth + 1;
  $('chartHelp').textContent = ui((scroll ? '左右滚动或用方向键切换。' : '选择柱子查看明细。') +
    '柱高表示跨过该次压缩的同文重读对数。', (scroll ? 'Scroll or use arrow keys. ' : 'Select a bar. ') +
    'Height shows identical rereads crossing each compaction.');
}
function showTip(button,b) {
  dismissTerm();
  const box = button.getBoundingClientRect();
  const tip = $('tip');
  tip.textContent = ui('第 ' + b.index + ' 次压缩 · ' + b.crossingCount + ' 对重读，其中 ' + b.direct.length + ' 对仅跨一次',
    'Compaction ' + b.index + ' · ' + pairCount(b.crossingCount) + ' · ' + b.direct.length + ' adjacent');
  tip.hidden = false;
  tip.style.left = Math.max(8,Math.min(innerWidth - tip.offsetWidth - 8, box.left + box.width/2 - tip.offsetWidth/2)) + 'px';
  tip.style.top = Math.max(6, box.top - tip.offsetHeight - 4) + 'px';
}
function drawChart() {
  const list = view.boundaries;
  const area = $('bars');
  area.replaceChildren();
  hideTip();
  $('plot').hidden = !list.length;
  $('chartEmpty').hidden = !!list.length;
  document.querySelector('.chart-foot').hidden = !list.length;
  document.querySelector('.legend').hidden = !list.length;
  if (!list.length) return;
  const ceiling = Math.max(3, Math.ceil(list.reduce((a,b) => Math.max(a,b.crossingCount),0)/3)*3);
  $('axis').replaceChildren(...[3,2,1,0].map(i=>el('span','',fmt(i*ceiling/3))));
  area.style.minWidth = (list.length * 34) + 'px';
  area.style.setProperty('--cols',list.length);
  for (const b of list) {
    const tick = el('button','tick');
    tick.setAttribute('aria-label',ui('第 ' + b.index + ' 次压缩，', 'Compaction ' + b.index + ', ') + pairCount(b.crossingCount));
    const bar = el('span','bar');
    const total = b.crossingCount;
    const height = total ? total*100/ceiling : 0;
    bar.style.setProperty('--value',height + '%');
    const stack = el('span','stack');
    const older = el('i','older');
    older.style.height = (total ? 100 - b.direct.length*100/total : 0) + '%';
    stack.append(older);
    if (!total) stack.classList.add('zero');
    bar.append(stack, el('span','value',total));
    tick.append(bar,el('span','number',pad(b.index)));
    tick.onclick = () => select(b.index,true);
    tick.onmouseenter = () => showTip(tick,b);
    tick.onmouseleave = hideTip;
    tick.onblur = hideTip;
    tick.onkeydown = e => {
      const index = ({ArrowLeft:b.index-1,ArrowRight:b.index+1,Home:1,End:list.length})[e.key];
      if (index === undefined) return;
      e.preventDefault();
      select(Math.min(list.length, Math.max(1,index)),true);
      $('bars').children[selected-1].focus({preventScroll:true});
    };
    area.append(tick);
  }
  updateHints();
}
function revealSelected() {
  const rail = $('scrollplot');
  const button = $('bars').children[selected-1];
  if (!button) return;
  const x = button.offsetLeft;
  if (x < rail.scrollLeft || x + button.offsetWidth > rail.scrollLeft + rail.clientWidth)
    rail.scrollLeft = x - rail.clientWidth/2 + button.offsetWidth/2;
}
function select(index, fromChart, keepPage = false) {
  const b = view.boundaries[index-1];
  if (fromChart && mode === 'session') mode = 'all';
  selected = index;
  hideTip();
  if (b) {
    const button = $('bars').children[index-1];
    for (const item of $('bars').children) {
      item.setAttribute('aria-pressed', String(item === button));
      item.tabIndex = item === button ? 0 : -1;
    }
    revealSelected();
  }
  $('back').disabled = index <= 1;
  $('forward').disabled = index >= view.boundaries.length;
  if (!keepPage) page = 0;
  drawDetails();
}
function lineRange(range) {
  const [first,last] = range.split('-');
  return first === last ? first : first + '–' + last;
}
function row(m, changed) {
  const item = el('div','item');
  const toggle = el('button','grid result');
  const file = view.files.get(m.id);
  const path = file?.path;
  const demoName = path && source === 'sample';
  const displayPath = path && $('paths').checked;
  const name = displayPath || demoName ? path.split(/[\\/]/).at(-1) || path : m.id;
  const label = el('span','file');
  const glyph = el('span','glyph');
  const type = name.split('.').pop().toLowerCase();
  if (['ts','js','md','css','tsx','jsx','py','mjs'].includes(type)) {
    glyph.classList.add('ext-' + type);
    if (type === 'md') glyph.append(icon('paper'));
    else glyph.textContent = type.toUpperCase();
  } else glyph.append(icon('paper'));
  label.append(glyph,el('span','filename',name));
  label.title = displayPath ? path : name;
  if (displayPath) {
    const filename = label.lastElementChild;
    filename.classList.add('withpath');
    filename.append(el('small','shortpath',path));
  }
  const [first, last] = m.range.split('-');
  const lines = lineRange(m.range);
  const range = el('code','range','L' + lines);
  const pair = el('span','pair');
  const line = el('span','connection');
  line.append(el('i','point'));
  pair.append(el('code','seq','#' + m.previousResultSeq),line,el('code','seq','#' + m.resultSeq));
  const gap = el('span','gap',m.compactions ? ui('跨 ' + m.compactions + ' 次',
    m.compactions + (m.compactions === 1 ? ' compaction' : ' compactions')) : ui('同一段','Same segment'));
  if (m.compactions > 1) toggle.classList.add('far');
  if (m.readAfterCompaction) {
    const n = fmt(m.readAfterCompaction);
    gap.append(el('small','position',ui('压缩后第 ' + n + ' 次', 'Read #' + n)));
  }
  if (!m.compactions) toggle.classList.add('within');
  toggle.append(label,range,pair,gap,icon('down'));
  const more = el('div','evidence');
  more.hidden = true;
  more.id = 'pair-' + m.resultSeq;
  toggle.setAttribute('aria-controls',more.id);
  toggle.setAttribute('aria-expanded','false');
  const interval = !m.compactions ? '同一段内再次读取' : m.compactions === 1 ?
    '第 ' + (m.from + 1) + ' 次压缩结束于 #' + m.firstEndSeq :
    '中间完成 ' + m.compactions + ' 次压缩（首次结束 #' + m.firstEndSeq + '，末次结束 #' + m.lastEndSeq + '）';
  const sentence = '文件 ' + m.id + ' 的第 ' + lines +
    (changed ? ' 行，两次返回文字不同。' : ' 行，两次返回文字相同。') +
    '上次结果 #' + m.previousResultSeq + '，' + interval + '，本次结果 #' + m.resultSeq + '。';
  const between = !m.compactions ? 'Both reads were in the same segment.' : m.compactions === 1 ?
    'Compaction ' + (m.from + 1) + ' ended at #' + m.firstEndSeq + '.' :
    m.compactions + ' compactions ended in between (first #' + m.firstEndSeq + ', last #' + m.lastEndSeq + ').';
  more.append(el('p','',ui(sentence, m.id + (changed ? ' returned different text' : ' returned identical text') +
    (first === last ? ' for line ' : ' for lines ') + lines +
    '. Previous result #' + m.previousResultSeq + '. ' + between + ' Next result #' + m.resultSeq + '.')));
  if (m.compactions) {
    const n = m.readAfterCompaction;
    more.append(el('p','orderNote', n === undefined ?
      ui('这份报告没有记录读取顺序。重新打开原日志可补算。','Read position is unknown. Open the original log to calculate it.') :
      ui('从第 ' + m.to + ' 次压缩结束算起，#' + m.resultSeq + ' 是所有文件中第 ' + fmt(n) + ' 次成功读取。',
        'Event #' + m.resultSeq + ' was successful read #' + fmt(n) + ' across all files after compaction ' + m.to + '.')));
  }
  if (displayPath) more.append(el('code','fullpath',path));
  toggle.onclick = () => {
    more.hidden = !more.hidden;
    toggle.setAttribute('aria-expanded',String(!more.hidden));
  };
  item.append(toggle,more);
  return item;
}

function drawHistory(file) {
  const reads = view.history?.get(file.id);
  const list = $('rows');
  $('readOrder').hidden = document.querySelector('.headings').hidden = true;
  if (!reads) {
    document.querySelector('.find').hidden = true;
    $('found').textContent = ui('明细未知','Details unavailable');
    const empty = el('div','empty');
    empty.append(el('strong','',ui('旧报告没有逐次读取记录','This older report lacks individual reads')),
      el('span','',ui('重新打开原日志，可逐条核对这 ' + fmt(file.reads) + ' 次成功读取。',
        'Open the original log to check all ' + fmt(file.reads) + ' successful reads.')));
    list.replaceChildren(empty);
    pagination(0);
    return;
  }
  const head = $('historyHead');
  head.hidden = false;
  head.replaceChildren(term('seq',ui('事件序号','Event')),term('range',ui('行号','Lines')),
    term('segment',ui('段号','Segment')),term('comparison',ui('对比结果','Comparison')));
  const search = $('query').value.trim().toLowerCase().replaceAll('–','-');
  const filtered = search ? reads.filter(m => matchesRead(m,search)) : reads;
  const n = filtered.length;
  $('found').textContent = ui(fmt(n) + ' 次读取',fmt(n) + (n === 1 ? ' read' : ' reads'));
  list.replaceChildren();
  const labels = {first:ui('首次可比','First'),same:ui('同文重读','Identical'),
    changed:ui('同行已变','Changed'),unknown:ui('缺可比行段','No range')};
  for (const m of filtered.slice(page*perPage,(page+1)*perPage)) {
    const item = el('div','historyGrid historyRow');
    const result = el('span','readResult');
    result.append(term(m.kind === 'unknown' ? 'noWindow' : m.kind,labels[m.kind],'outcome ' + m.kind));
    if (m.previousResultSeq !== undefined) {
      result.append(el('span','prior',ui('上次 #','Prior #') + m.previousResultSeq));
    }
    item.append(el('code','','#' + m.resultSeq),el('code','',m.range ? 'L' + lineRange(m.range) : '—'),
      el('span','',String(m.segment)),result);
    list.append(item);
  }
  if (!n) {
    const empty = el('div','empty');
    const clear = el('button','link',ui('清除搜索','Clear search'));
    clear.onclick = () => { $('query').value = ''; page = 0; drawDetails(); };
    empty.append(el('strong','',ui('没有匹配的行号或事件','No matching lines or events')),clear);
    list.append(empty);
  }
  pagination(n);
}

function drawDetails() {
  dismissTerm();
  updateView();
  if (isRanking()) return drawRanking();
  const b = view.boundaries[selected-1];
  const whole = mode === 'session' || !!focusedFile;
  const counts = focusedFile || report.totals;
  const changed = whole && showChanges && !showHistory;
  const changes = focusedFile ? view.changes?.filter(m => m.id === focusedFile.id) : view.changes;
  $('comparison').hidden = !focusedFile && (!whole || !counts.changed);
  $('historyKind').hidden = !focusedFile;
  $('historyKind').textContent = focusedFile ? ui('全部读取 ','All reads ') + fmt(counts.reads) : '';
  $('historyKind').setAttribute('aria-pressed',String(showHistory));
  $('sameKind').textContent = ui('同文重读 ','Identical ') + fmt(counts.same);
  $('changedKind').textContent = ui('同行已变 ','Changed ') + fmt(counts.changed);
  $('sameKind').setAttribute('aria-pressed',String(!changed && !showHistory));
  $('changedKind').setAttribute('aria-pressed',String(changed));
  $('compareTitle').textContent = changed ? ui('相同行段，文字已变','Changed text for the same lines') :
    whole ? ui('全部同文重读','All identical rereads') :
    ui('第 ' + pad(selected) + ' 次压缩','Compaction ' + pad(selected));
  $('seq').textContent = whole ? '' : 'SEQ ' + b.seq;
  $('seq').hidden = whole;
  if (focusedFile) {
    const path = ($('paths').checked || source === 'sample') && focusedFile.path;
    $('compareTitle').textContent = focusedFile.id + (path ? ' · ' + path : '') +
      (showHistory ? ui(' · 全部读取',' · All reads') : changed ? ui(' · 同行已变',' · Changed text') : ui(' · 同文重读',' · Identical rereads'));
    $('rankNote').hidden = false;
    $('rankNote').classList.remove('partial');
    $('rankNote').replaceChildren(fileSummary(focusedFile,changes));
  }
  document.querySelector('.change').hidden = whole;
  if (showHistory) return drawHistory(focusedFile);
  $('boundaryLabel').textContent = changed ? ui('文字不同','Changed') :
    whole ? ui('重读','Reread') : ui('压缩 ','Compaction ') + pad(selected);
  for (const t of tabs) {
    t.hidden = !b;
    t.setAttribute('aria-pressed', String(t.dataset.mode === mode));
  }
  const order = $('readOrder');
  const list = $('rows');
  if (changed && counts.changed && !changes) {
    // Older reports counted changes without storing the corresponding events.
    order.hidden = document.querySelector('.find').hidden = true;
    order.value = '0';
    $('found').textContent = ui('明细未知','Details unavailable');
    const empty = el('div','empty');
    empty.append(el('strong','',ui('旧报告只记录了变化次数','This older report only counts changes')),
      el('span','',ui('重新打开原日志，可查看这 ' + fmt(counts.changed) + ' 次变化的行号和事件序号。',
        'Open the original log for line ranges and event numbers.')));
    list.replaceChildren(empty);
    pagination(0);
    return;
  }
  const eligible = changed ? (changes ?? []) : focusedFile ? view.pairs.filter(m => m.id === focusedFile.id) : view.pairs;
  const subset = whole ? eligible : mode === 'all' ? b.crossing : b.direct;
  order.hidden = !eligible.some(m => m.compactions) || eligible.some(m => m.compactions && !m.readAfterCompaction);
  if (order.hidden) order.value = '0';
  const limit = Number(order.value);
  const ordered = limit ? subset.filter(m => m.readAfterCompaction && m.readAfterCompaction <= limit) : subset;
  const search = $('query').value.trim().toLowerCase().replaceAll('–','-');
  const exactId = /^f[1-9]\d*$/.test(search);
  const filtered = search ? ordered.filter(m => {
    if (exactId) return m.id.toLowerCase() === search;
    if (/^(?:#\d+|l\d+(?:-\d+)?)$/.test(search)) return matchesRead(m,search,true);
    const path = view.files.get(m.id)?.path;
    const visible = $('paths').checked || source === 'sample' ? path : '';
    return matchesRead(m,search,true) || m.id.toLowerCase().includes(search) || visible?.toLowerCase().includes(search);
  }) : ordered;
  const n = filtered.length;
  $('found').textContent = changed ? ui(fmt(n) + ' 次变化',fmt(n) + (n === 1 ? ' change' : ' changes')) : pairCount(n);
  list.replaceChildren(...filtered.slice(page*perPage,(page+1)*perPage).map(m => row(m,changed)));
  if (!n) {
    const empty = el('div','empty');
    empty.append(el('strong','',limit && !ordered.length ? ui('这个范围没有符合读取顺序的记录','No results match this position in this view') :
      search ? ui('没有匹配的文件、行号或事件','No matching files, lines or events') :
      changed ? ui('未发现同行变化','No changed results found') :
      whole ? ui('未发现同文重读','No identical rereads found') : ui('这个范围内没有同文重读','No identical rereads in this view')));
    const other = !whole && mode === 'adjacent' && b.crossingCount;
    if (limit && !ordered.length) {
      const clear = el('button','link',ui('取消顺序筛选','Clear position filter'));
      clear.onclick = () => { order.value = '0'; page = 0; drawDetails(); };
      empty.append(clear);
    } else if (search || !whole) {
      const act = el('button','link',search ? ui('清除搜索','Clear search') :
        other ? ui('查看跨过本次的全部重读','Show all pairs across this compaction') : ui('查看整份会话','View full session'));
      act.onclick = () => {
        if (search) $('query').value = '';
        else mode = other ? 'all' : 'session';
        page = 0;
        drawDetails();
      };
      empty.append(act);
    } else if (changed && focusedFile) {
      const inspect = el('button','link',ui('查看全部读取','View all reads'));
      inspect.onclick = () => $('historyKind').click();
      empty.append(inspect);
    } else if (counts.changed) {
      const inspect = el('button','link',ui('查看同行已变 · ','View changed results · ') + fmt(counts.changed));
      inspect.onclick = () => $('changedKind').click();
      empty.append(inspect);
    } else empty.append(el('span','',ui('已核对可比较的读取结果。分段读取和内容变化均不计入。',
      'Checked comparable results. Different line ranges and changed text are excluded.')));
    list.append(empty);
  }
  pagination(n);
}

function pagination(n) {
  $('pages').hidden = n <= perPage;
  $('pageCount').textContent = (page+1) + ' / ' + Math.ceil(n/perPage);
  $('prevPage').disabled = !page;
  $('nextPage').disabled = (page+1)*perPage >= n;
}

function stop() {
  active?.worker?.terminate();
  active = null;
  if ($('busy').open) $('busy').close();
}
function load(file) {
  stop();
  $('drop').hidden = true;
  if (!file) return;
  const job = active = {};
  const progress = $('busy').querySelector('progress');
  progress.removeAttribute('value');
  $('busy').showModal();
  function done(data, kind, error) {
    if (active !== job) return;
    stop();
    if (error) { failed(error); return; }
    try { display(data,kind); }
    catch (err) { failed(err.constructor === Error ? err.message : '报告无效，请检查文件。'); }
  }
  if (/\.json$/i.test(file.name)) {
    file.text().then(text => JSON.parse(text.replace(/^\uFEFF/,'')))
      .then(data => done(data,'report')).catch(() => done(null,'','无法解析 JSON 报告。'));
    return;
  }
  const blob = new Blob([$('worker-src').textContent],{type:'text/javascript'});
  const url = URL.createObjectURL(blob);
  try {
    const worker = job.worker = new Worker(url);
    worker.onmessage = ({data}) => {
      if (active !== job) return;
      if (data.progress !== undefined) progress.value = data.progress;
      else done(data.report,'log',data.error);
    };
    worker.onerror = e => { e.preventDefault(); done(null,'','本机解析遇到错误，请检查日志格式。'); };
    worker.postMessage({file});
  } catch { done(null,'','当前浏览器无法运行离线解析，请使用新版 Chrome 或 Edge。'); }
  finally { URL.revokeObjectURL(url); }
}
$('saveReport').onclick = () => {
  const anonymous = {...report, files:report.files.map(({path,...stats}) => stats)};
  const blob = new Blob([JSON.stringify(anonymous,null,2)],{type:'application/json'});
  const url = URL.createObjectURL(blob);
  const anchor = el('a');
  anchor.href = url;
  anchor.download = (report.format || 'dsh') + (source === 'sample' ? '-example.json' : '-anonymous.json');
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url),30000);
  tell(ui('已生成匿名报告，不含文件路径和会话正文','Report exported without paths or log text'));
};
$('language').onclick = () => {
  const expanded = new Set([...$('rows').querySelectorAll('[aria-expanded=true]')].map(b => b.getAttribute('aria-controls')));
  english = !english;
  refreshLabels();
  $('toast').hidden = true;
  if (!$('notice').hidden) failed(lastError);
  drawSummary();
  drawChart();
  select(selected, false, true);
  for (const button of $('rows').querySelectorAll('[aria-controls]')) {
    if (expanded.has(button.getAttribute('aria-controls'))) button.click();
  }
};
$('reset').onclick = () => display(example,'sample');
$('demoSelect').onchange = e => display(e.target.value === 'dsh' ? example : activityDemos[e.target.value],'sample');
$('timelineTab').onclick = () => switchView('timeline');
$('fileTab').onclick = () => focusedFile ? backToRanking() : switchView('ranking');
$('returnRank').onclick = backToRanking;
$('order').onchange = e => { rankOrder = e.target.value; page=0; drawDetails(); };
$('readOrder').onchange = () => { page=0; drawDetails(); };
for (const button of [$('historyKind'),$('sameKind'),$('changedKind')]) button.onclick = () => {
  if (button.getAttribute('aria-pressed') === 'true') return;
  showHistory = button === $('historyKind');
  showChanges = button === $('changedKind');
  page = 0;
  drawDetails();
};
$('back').onclick = () => select(selected-1,true);
$('forward').onclick = () => select(selected+1,true);
$('guide').onclick = openGuide;
$('closeManual').onclick = () => $('manual').close();
$('openFile').onclick = () => $('upload').click();
$('upload').onchange = e => { const file=e.target.files[0]; e.target.value=''; load(file); };
$('busy').oncancel = stop;
$('cancel').onclick = stop;
$('query').oninput = () => { page=0; drawDetails(); };
$('paths').onchange = () => {
  if (savedRanking) savedRanking = {page:0,query:''};
  $('query').value=''; page=0; drawDetails();
};
for (const t of tabs) t.onclick = () => { mode=t.dataset.mode; page=0; drawDetails(); };
function flip(by) {
  page += by;
  drawDetails();
  $('compareTitle').scrollIntoView({block:'start'});
}
$('prevPage').onclick=()=>flip(-1);
$('nextPage').onclick=()=>flip(1);
window.addEventListener('scroll',hideTip,true);
window.addEventListener('resize',hideTip);
window.addEventListener('resize',updateHints);
window.addEventListener('resize',revealSelected);
window.addEventListener('dragover',e=>{
  e.preventDefault();
  if (e.dataTransfer.types.includes('Files')) $('drop').hidden=false;
});
window.addEventListener('dragleave',e=>{ if (!e.relatedTarget) $('drop').hidden=true; });
window.addEventListener('drop',e=>{
  e.preventDefault();
  $('drop').hidden=true;
  if (e.dataTransfer.files.length===1) load(e.dataTransfer.files[0]);
  else failed('请一次拖入一份文件。');
});
const firstReport = JSON.parse($('initial').textContent);
display(firstReport || example,firstReport ? 'snapshot' : 'sample');
