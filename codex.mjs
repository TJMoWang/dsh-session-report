// Codex rollout activity records describe operations, not the text returned by a read.
// Keep this export self-contained so the same code runs in the offline worker.
export async function codexActivity(events) {
  const invalid = () => new Error('不支持这份活动日志。');
  const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const nonempty = x => typeof x === 'string' && x.trim() !== '';
  const counts = { command: 0, edit: 0, mcp: 0, agent: 0, other: 0, read: 0, search: 0 };
  const files = new Map();
  const contextIds = new Set(), itemIds = new Map(), covered = new Map();
  const byId = new Map(), unlinked = new Map(), operations = [];
  const uncertain = new Set();
  let total = 0, compacted = 0, contexts = 0;

  function add(kind, path) {
    counts[kind]++;
    if (kind !== 'read' || !nonempty(path) ||
        /[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(path)) return;
    if (!files.has(path)) files.set(path, { id: 'F' + (files.size + 1), path, count: 0 });
    files.get(path).count++;
  }

  // Only use the directory explicitly attached to this action. Never resolve
  // against the viewer's host or combine relative names from different roots.
  function locatedPath(path, directory) {
    const windows = value => /^[a-z]:[\\/]/i.test(value);
    const posix = value => /^\/(?!\/)/.test(value);
    if (!nonempty(path)) return;
    if (windows(path) || posix(path)) return path;
    if (!nonempty(directory) || /^[/\\~]/.test(path) || path.includes(':')) return;
    if (/^file:\/\/\/(?!\/)/i.test(directory)) {
      if (/[?#\\]|%2f|%5c/i.test(directory)) return;
      try { directory = decodeURIComponent(directory.slice(7)); } catch { return; }
      if (windows(directory.slice(1))) directory = directory.slice(1);
    }
    const win = windows(directory);
    if (!win && (!posix(directory) || path.includes('\\'))) return;
    const parts = path.split(win ? /[\\/]/ : '/');
    if (parts[0] === '.') parts.shift();
    if (!parts.length || parts.some(p => p === '' || p === '.' || p === '..')) return;
    const sep = win ? '\\' : '/';
    if (win) directory = directory.replaceAll('/', sep);
    return directory.replace(win ? /\\+$/ : /\/+$/, '') + sep + parts.join(sep);
  }

  // One literal PowerShell argument only. No expressions, script bodies,
  // arrays, pipelines, wildcards or command sequences.
  function literalPath(command, parsed, directory) {
    if (Array.isArray(command)) {
      if (command.length !== 3 || !command.every(nonempty) ||
          !/^(?:.*[\\/])?(?:pwsh|powershell)(?:\.exe)?$/i.test(command[0]) ||
          !/^-(?:command|c)$/i.test(command[1])) return;
      command = command[2];
    }
    if (command == null) command = parsed;
    if (!nonempty(command) || (parsed != null && command !== parsed) ||
        /[\r\n\x00-\x08\x0b-\x1f\x60$;|&<>()*?\[\]{}\u2018-\u201f\u2028\u2029]/u.test(command)) return;
    const prefix = /^[ \t]*Get-Content(?=[ \t])/i.exec(command);
    if (!prefix) return;
    const arg = /[ \t]+('[^']*'|"[^"]*"|[^ \t'"]+)/y;
    const tokens = [];
    arg.lastIndex = prefix[0].length;
    const line = command.trimEnd();
    while (arg.lastIndex < line.length) {
      const next = arg.exec(line);
      if (!next || tokens.length >= 6) return;
      tokens.push(next[1]);
    }
    let path, mode, encoding = false;
    for (let i = 0; i < tokens.length; i++) {
      const flag = tokens[i].toLowerCase();
      if (flag === '-encoding') {
        if (encoding || !/^(utf-?8|unicode|ascii)$/i.test(tokens[++i])) return;
        encoding = true;
      } else if (['-raw','-totalcount','-tail'].includes(flag)) {
        if (mode || (flag !== '-raw' && !/^\d+$/.test(tokens[++i]))) return;
        mode = flag;
      } else {
        if (path) return;
        const token = flag === '-literalpath' ? tokens[++i] : tokens[i];
        if (!token) return;
        if (/^['"]/.test(token)) path = token.slice(1,-1);
        else if (/^[\p{L}\p{N}_.\\/][\p{L}\p{N}_.\\/:-]*$/u.test(token)) path = token;
        else return;
        if (!nonempty(path) || /[\\/]$/.test(path) || path.replace(/^[a-z]:[\\/]/i, '').includes(':')) return;
      }
    }
    return locatedPath(path, directory);
  }

  function command(item) {
    const actions = Array.isArray(item.parsed_cmd) && item.parsed_cmd.length ? item.parsed_cmd : [null];
    for (const part of actions) {
      if (part?.type === 'read') add('read', locatedPath(part.path, item.cwd));
      else if (part?.type === 'search') add('search');
      else {
        const path = actions.length === 1 && (!part || part.type === 'unknown')
          ? literalPath(item.command, part?.cmd, item.cwd) : undefined;
        add(path ? 'read' : 'command', path);
      }
    }
  }

  function completed(item) {
    if (!record(item) || !nonempty(item.type)) throw invalid();
    if (item.type === 'ContextCompaction') {
      if (!nonempty(item.id) || !contextIds.has(item.id)) contexts++;
      if (nonempty(item.id)) contextIds.add(item.id);
      return;
    }
    if (['Reasoning', 'UserMessage', 'AgentMessage', 'AssistantMessage', 'Message', 'Plan'].includes(item.type)) return;
    let kind;
    switch (item.type) {
      case 'CommandExecution': kind = 'command'; break;
      case 'FileChange': kind = 'edit'; break;
      case 'McpToolCall': kind = 'mcp'; break;
      case 'SubAgentActivity':
      case 'CollabAgentToolCall':
      case 'CollabToolCall': kind = 'agent'; break;
      case 'WebSearch': kind = 'search'; break;
      default: kind = 'other';
    }
    // Item IDs can be local to a different stream. Prefer an explicit call ID.
    const explicit = nonempty(item.call_id);
    const key = explicit ? item.call_id : item.id;
    const identified = nonempty(item.id);
    if (identified) {
      const prior = itemIds.get(item.id);
      if (prior) {
        if (prior !== key || covered.get(prior)?.kind !== kind) {
          covered.get(prior).conflict = true;
          uncertain.add(kind);
        }
        return;
      }
      itemIds.set(item.id, key);
    }
    if (nonempty(key)) {
      const prior = covered.get(key);
      if (prior) {
        if (prior.kind !== kind) { prior.conflict = true; uncertain.add(kind); }
        // Distinct item IDs can share a parent call. Count each recorded item,
        // but mark the parent as covered only once.
        if (!identified || !prior.identified) return;
      } else {
        covered.set(key, { kind, explicit, identified,
          completion: item.type === 'SubAgentActivity' && item.kind === 'completed' });
      }
    } else uncertain.add(kind);
    if (kind === 'command') command(item);
    else add(kind);
  }

  function classify(call) {
    const name = typeof call.name === 'string' ? call.name : '';
    const scope = typeof call.namespace === 'string' ? call.namespace : '';
    if (call.type === 'mcp_call' || scope.startsWith('mcp__') || name.startsWith('mcp__')) return ['mcp'];
    if (scope === 'collaboration' || ['spawn_agent', 'wait_agent', 'send_message',
      'followup_task', 'list_agents', 'interrupt_agent', 'close_agent', 'resume_agent'].includes(name)) return ['agent'];
    if (call.type === 'web_search_call' || ['grep','glob','search','web_search'].includes(name)) return ['search'];
    if (['apply_patch', 'edit_file', 'write_file'].includes(name)) return ['edit'];
    // Custom tool input can be arbitrary code. Only use structured argument fields.
    let args = call.arguments;
    if (typeof args === 'string') {
      try { args = JSON.parse(args); } catch { args = null; }
    }
    const directory = call.action?.cwd ?? args?.workdir ?? args?.cwd;
    if (['read', 'read_file'].includes(name)) return ['read', locatedPath(args?.path ?? args?.file_path, directory)];
    if (call.type === 'local_shell_call' || ['shell', 'shell_command', 'exec_command'].includes(name)) {
      const path = literalPath(call.action?.command ?? args?.command ?? args?.cmd, null, directory);
      return path ? ['read', path] : ['command'];
    }
    return ['other'];
  }

  function observe(call) {
    if (!record(call) || !nonempty(call.type)) return;
    const id = call.call_id;
    if (call.type === 'function_call_output' || call.type === 'custom_tool_call_output') {
      const waiting = byId.get(id);
      if (waiting && call.type === waiting.output) waiting.done = true;
      return;
    }
    if (!['function_call', 'custom_tool_call', 'local_shell_call', 'mcp_call', 'web_search_call'].includes(call.type)) return;
    const linked = nonempty(id);
    const key = linked ? id : call.id;
    const index = linked ? byId : unlinked;
    const done = ['completed', 'failed', 'cancelled', 'canceled'].includes(call.status);
    const output = call.type === 'custom_tool_call' ? 'custom_tool_call_output' : 'function_call_output';
    const activity = classify(call);
    const wrapper = activity[0] === 'other' && (!call.namespace || call.namespace === 'functions') &&
      (call.name === 'exec' || call.name === 'wait' || call.name === 'functions.exec' || call.name === 'functions.wait');
    const prior = nonempty(key) && index.get(key);
    if (prior) {
      if (prior.output !== output || prior.wrapper !== wrapper || prior.activity[0] !== activity[0] ||
          prior.activity[1] !== activity[1]) prior.conflict = true;
      if (done) prior.done = true;
      return;
    }
    // Keep only classification and linkage data. Never retain shell bodies or tool outputs.
    const operation = { id: linked ? id : undefined, activity, output, done, wrapper };
    operations.push(operation);
    if (nonempty(key)) index.set(key, operation);
  }

  // One completed shell command may account for multiple parsed reads or searches.
  function compatible(kind, activity) {
    return (kind !== 'other' && kind === activity) ||
      (kind === 'command' && (activity === 'read' || activity === 'search'));
  }

  function reconcile(recorded) {
    const stats = { recorded, added:0, matched:0, unresolved:0, wrappers:0, pending:0 };
    for (const [key, item] of covered) {
      const call = byId.get(key);
      // A completion notification can arrive independently of a subagent request.
      if (item.conflict || (!item.explicit && !item.completion &&
          (!call || call.conflict || !compatible(item.kind, call.activity[0])))) uncertain.add(item.kind);
    }
    const ambiguous = [...uncertain];
    for (const call of operations) {
      const kind = call.activity[0], item = covered.get(call.id);
      if (call.conflict) stats.unresolved++;
      else if (call.wrapper) stats.wrappers++;
      else if (item) {
        if (!item.conflict && compatible(item.kind, kind)) stats.matched++;
        else stats.unresolved++;
      } else if (!call.done) stats.pending++;
      else if (!call.id || kind === 'other' || itemIds.has(call.id) ||
          ambiguous.some(source => compatible(source, kind))) stats.unresolved++;
      else {
        stats.added++;
        add(...call.activity);
      }
    }
    return stats;
  }

  if (!events?.[Symbol.iterator] && !events?.[Symbol.asyncIterator]) throw invalid();
  for await (const row of events) {
    if (!record(row) || !nonempty(row.type)) throw invalid();
    if (total++ === 0) {
      if (row.type !== 'session_meta') throw invalid();
      continue;
    }
    if (row.type === 'session_meta') throw invalid();
    if (row.type === 'compacted') compacted++;
    else if (row.type === 'event_msg' && row.payload?.type === 'item_completed') completed(row.payload.item);
    else if (row.type === 'response_item') observe(row.payload);
  }
  if (!total) throw invalid();
  const recorded = Object.values(counts).reduce((n, value) => n + value, 0);
  // Resolve after both streams end. Keep existing file IDs and append new paths in request order.
  const reconciliation = recorded && operations.length ? reconcile(recorded) : undefined;
  if (!recorded) {
    for (const operation of operations) if (operation.done) add(...operation.activity);
  }
  return {
    format: 'codex', events: total, compactions: compacted || contexts,
    basis: reconciliation ? 'mixed' : recorded ? 'items' : 'calls',
    ...(reconciliation ? { reconciliation } : {}),
    groups: Object.entries(counts).filter(([, count]) => count > 0).map(([kind, count]) => ({ kind, count })),
    files: Array.from(files.values()).sort((a, b) => b.count - a.count),
  };
}
