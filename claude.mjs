// Claude Code's on-disk JSONL format is internal and can change across versions.
// https://code.claude.com/docs/en/sessions#where-transcripts-are-stored
// https://code.claude.com/docs/en/agent-sdk/typescript#sdkcompactboundarymessage
export async function claudeActivity(events) {
  const counts = new Map(), files = new Map(), seen = new Set();
  const nonempty = value => typeof value === 'string' && value.trim().length > 0;
  const unsupported = () => new Error('不支持这份活动日志。');
  let records = 0, compactions = 0, recognized = false;

  function classify(name) {
    if (name === 'Read') return 'read';
    if (name === 'Grep' || name === 'Glob') return 'search';
    if (name === 'Bash' || name === 'PowerShell') return 'command';
    if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(name)) return 'edit';
    if (name === 'Agent' || name === 'Task') return 'agent';
    if (name.startsWith('mcp__') || name === 'ListMcpResourcesTool' || name === 'ReadMcpResourceTool') return 'mcp';
    return 'other';
  }

  for await (const row of events) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw unsupported();
    records++;
    if (row.type === 'system' && row.subtype === 'compact_boundary') {
      recognized = true;
      compactions++;
      continue;
    }
    // A session with only text messages can still be a valid, zero-call transcript.
    const message = row.message;
    if ((row.type === 'user' || row.type === 'assistant') && message?.role === row.type &&
        (nonempty(row.sessionId) || nonempty(row.session_id)) &&
        (Array.isArray(message.content) || typeof message.content === 'string')) recognized = true;
    if (row.type !== 'assistant' || !Array.isArray(message?.content) ||
        (message.role !== undefined && message.role !== 'assistant')) continue;
    for (const block of message.content) {
      if (block?.type !== 'tool_use' || !nonempty(block.id) || !nonempty(block.name) || seen.has(block.id)) continue;
      recognized = true;
      seen.add(block.id);
      const kind = classify(block.name);
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      // Count requests only. Never inspect commands, replies, or tool_result payloads.
      if (kind !== 'read') continue;
      const path = block.input?.file_path;
      if (!nonempty(path) || /[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(path)) continue;
      if (!files.has(path)) files.set(path, { id: 'F' + (files.size + 1), path, count: 0 });
      files.get(path).count++;
    }
  }
  if (!recognized) throw unsupported();
  const byCount = (a, b) => b.count - a.count;
  return {
    format: 'claude', events: records, compactions, basis: 'calls',
    groups: Array.from(counts, ([kind, count]) => ({ kind, count })).sort(byCount),
    files: Array.from(files.values()).sort(byCount),
  };
}
