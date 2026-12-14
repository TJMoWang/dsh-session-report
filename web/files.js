// UI state for the whole-session ranking and experimental activity reports.
let section = 'timeline', rankOrder = 'reads', focusedFile = null, savedRanking;
const isRanking = () => section === 'ranking';
const dshColumns = () => [
  ['reads',ui('成功读取','Reads')], ['same',ui('同文重读','Identical')],
  ['afterCompaction',ui('同文跨压缩','Identical across compactions')], ['changed',ui('同行已变','Changed')],
];

function fileSummary(file, changes) {
  const across = n => ui('（跨压缩 ' + fmt(n) + '）', ' (' + fmt(n) + ' across compactions)');
  const parts = [ui('成功读取 ','Reads ') + fmt(file.reads),
    ui('同文重读 ','Identical ') + fmt(file.same) + (file.same ? across(file.afterCompaction) : ''),
    ui('同行已变 ','Changed ') + fmt(file.changed) +
      (file.changed && changes ? across(changes.filter(m => m.compactions).length) : '')];
  if (file.noWindow) parts.push(ui('缺可比行段 ','No comparable range ') + fmt(file.noWindow));
  return parts.join('  ·  ');
}

function drawActivity() {
  const isCodex = report.format === 'codex';
  const product = isCodex ? 'Codex' : 'Claude Code';
  const basis = report.basis === 'items' ? ui('记录的操作','Recorded actions') : ui('工具请求','Tool calls');
  const counts = report.groups.reduce((n,g) => n+g.count,0);
  $('title').textContent = product + ui(' · 会话活动',' · Session activity');
  $('stats').replaceChildren();
  for (const [label,n] of [[ui('日志记录','Records'),report.events], [basis,counts],
    [ui('压缩标记','Compaction markers'),report.compactions],[ui('可识别路径','Identified paths'),report.fileCount]]) {
    const metric = el('span','metric',label + ' ');
    metric.append(el('b','',fmt(n)));
    $('stats').append(metric);
  }
  $('activityTitle').textContent = basis + ui(' · 实验性支持',' · Experimental');
  const names = {
    read:ui('读取','Read'),command:ui('命令','Command'),mcp:'MCP',other:ui('其他','Other'),
    agent:ui('子任务','Agent'),edit:ui('编辑','Edit'),search:ui('搜索','Search')
  };
  const groups = [...report.groups].sort((a,b)=>b.count-a.count);
  const chart = $('activityBars');
  chart.replaceChildren();
  for (const g of groups) {
    const group = el('div','activityGroup');
    const bar = el('span','meter');
    bar.style.setProperty('--share',100*g.count/Math.max(1,groups[0].count)+'%');
    group.append(el('span','',names[g.kind]),bar,el('b','',fmt(g.count)));
    chart.append(group);
  }
  if (!groups.length) chart.append(el('span','',ui('未识别到工具活动。','No tool activity identified.')));
  const note = isCodex ? ui('整份日志优先统计记录的操作，没有操作记录时才统计工具调用。部分读取可能未列出。',
    'Recorded actions take priority for the entire log. Tool calls are used only as a fallback. Some reads may be missing.') :
    ui('按调用编号统计 Read 请求，包括后续失败的请求。未解析 Bash 里的文件操作。',
      'Read requests are counted by call ID, including requests that later failed. Shell commands are not inspected.');
  $('more').textContent = $('activityNote').textContent = note + ui(' 这些记录无法证明成功读取或同文重读。',
    ' These records cannot establish successful reads or identical rereads.');
}

function updateView() {
  const activity = !!view.activity;
  const ranking = isRanking();
  const detail = section === 'file';
  const demo = source === 'sample';
  $('switchwrap').hidden = (demo && ranking) || !report.files.some(f => f.path);
  $('demoPicker').hidden = !demo;
  $('demoSelect').value = report.format || 'dsh';
  $('views').hidden = activity;
  document.querySelector('.viewBar').hidden = activity && !demo;
  $('timelineTab').setAttribute('aria-pressed',String(section === 'timeline'));
  $('fileTab').setAttribute('aria-pressed',String(section !== 'timeline'));
  $('activityPanel').hidden = !activity;
  $('timeline').hidden = section !== 'timeline';
  $('dshGuide').hidden = $('dshFoot').hidden = activity;
  if (!activity) $('title').textContent = section === 'timeline' ? ui('压缩与重读','Compactions and rereads') :
    ui('文件读取与重读','File reads and rereads');
  $('returnRank').hidden = !detail;
  $('sortWrap').hidden = !ranking || activity;
  if (ranking) $('comparison').hidden = true;
  document.querySelector('.find').hidden = false;
  if (ranking) $('readOrder').hidden = true;
  $('rankHead').hidden = !ranking;
  $('rankNote').hidden = true;
  document.querySelector('.headings').hidden = ranking;
  document.querySelector('.tabs').hidden = ranking || detail || !selected;
  document.querySelector('.detail').classList.toggle('onlyRank',ranking && !activity);
  const hint = ranking ? ui('搜索文件或编号','Search files or IDs') :
    detail ? ui('搜索行号或事件序号','Search lines or events') : ui('搜索文件或行号','Search files or lines');
  $('query').placeholder = hint;
  $('query').setAttribute('aria-label',hint);
}

function switchView(next) {
  if (section === next) return;
  section = next;
  page = 0;
  focusedFile = null;
  showChanges = !view.activity && !report.totals.same && !!report.totals.changed;
  $('readOrder').value = '0';
  $('query').value = '';
  drawDetails();
  if (section === 'timeline') { revealSelected(); updateHints(); }
}

function drillInto(file) {
  savedRanking = {page, query:$('query').value};
  section = 'file';
  focusedFile = file;
  showChanges = !!file.changed && (!file.same || rankOrder === 'changed');
  $('readOrder').value = '0';
  page = 0;
  $('query').value = '';
  drawDetails();
  $('returnRank').focus({preventScroll:true});
  $('compareTitle').scrollIntoView({block:'nearest'});
}

function backToRanking() {
  const id = focusedFile.id;
  section = 'ranking';
  focusedFile = null;
  page = savedRanking.page;
  $('query').value = savedRanking.query;
  drawDetails();
  document.getElementById('rank-' + id)?.focus();
}

function drawRanking() {
  const activity = !!view.activity;
  const codex = report.format === 'codex';
  const total = activity ? report.fileCount : report.totals.files;
  const cols = activity ? [['count',codex ? ui('读取线索','Read hints') : ui('读取请求','Read requests')]] : dshColumns();
  const partial = total > report.files.length;
  const show = $('paths').checked || source === 'sample';
  const query = $('query').value;
  const ranking = rankFiles(report.files, rankOrder, query, show);
  $('compareTitle').textContent = activity ? cols[0][1] + ui(' · 按文件',' by file') :
    ui('文件读取排行','File ranking');
  document.querySelector('.change').hidden = $('seq').hidden = true;
  $('order').replaceChildren(...cols.map(([key,label]) => {
    const opt = el('option','',label);
    opt.value = key;
    return opt;
  }));
  $('order').value = rankOrder;
  $('rankNote').hidden = false;
  $('rankNote').classList.toggle('partial',partial);
  $('rankNote').textContent = partial ? ui(
    '报告仅列出 ' + report.files.length + ' / ' + total + ' 个文件，搜索和排序仅作用于已列文件。打开原日志查看全部。',
    'Only ' + report.files.length + ' of ' + total + ' files are listed. Search and sort cover this subset. Open the original log for all files.') :
    activity ? ui('按日志中的路径分组。','Grouped by the recorded path.') :
      ui('整份会话 · 点击文件查看重读明细。同行已变指相同行段返回了不同文字。',
        'Full session · Choose a file to inspect rereads. Changed means different text for the same lines.');
  $('found').textContent = ui(fmt(ranking.length) + ' 个文件',fmt(ranking.length) + (ranking.length===1 ? ' file' : ' files'));
  const header = $('rankHead');
  header.classList.toggle('activityRank',activity);
  header.replaceChildren(el('span','',ui('文件','File')),...cols.map(([key,label]) =>
    el('span',key===rankOrder ? 'chosen' : '',label + (key===rankOrder ? ' ↓' : ''))));
  const list = $('rows');
  list.replaceChildren();
  const max = ranking[0]?.[rankOrder] || 1;
  for (const file of ranking.slice(page*perPage,(page+1)*perPage)) {
    const item = el(activity?'div':'button','rankGrid rankRow' + (activity ? ' activityRank' : ''));
    item.id = 'rank-' + file.id;
    const path = show && file.path;
    const name = el('span','rankName');
    name.append(el('code','fileID',file.id));
    if (path) {
      name.append(el('span','rankPath',path));
      name.title = path;
    }
    item.append(name);
    for (const [key,label] of cols) {
      const cell = el('span','rankValue' + (key===rankOrder?' chosen':''));
      if (key===rankOrder) cell.style.setProperty('--share',100*file[key]/max+'%');
      cell.append(el('small','',label),el('b','',fmt(file[key])));
      item.append(cell);
    }
    if (!activity) {
      item.append(icon('next'));
      item.onclick = () => drillInto(file);
    }
    list.append(item);
  }
  if (!ranking.length) {
    const empty = el('div','empty');
    const message = query.trim() ? ui('没有匹配的文件','No matching files') :
      partial ? ui('报告未携带文件名单','No files included in this report') :
      activity ? ui('日志中没有可定位到路径的读取线索。','No file paths could be identified for reads.') :
      ui('没有带路径的成功读取','No successful reads with a path');
    empty.append(el('strong','',message));
    if (query.trim()) {
      const clear = el('button','link',ui('清除搜索','Clear search'));
      clear.onclick = () => { $('query').value=''; page=0; drawDetails(); };
      empty.append(clear);
    }
    list.append(empty);
  }
  pagination(ranking.length);
}
