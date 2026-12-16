// One session-summary shape for both tools (spec SessionSummary).
//  - quickSummary: from stat data plus the first/last few KB only (list screen).
//  - fullSummary: from a fully parsed span tree (after the session is opened).
// Differences between the adapters are absorbed here:
//  CC session span id is the raw session id, Codex's is `cx:<thread>`; Codex's title is its first prompt,
//  no markers and no `role` on the root; CC `turns` are duration points, Codex's are bands;
//  Codex sub-agent links may be inferred (linkApprox / startApprox).
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { HEAD_BYTES, TAIL_BYTES, TITLE_SCAN_BYTES, findCodexPrompt, findLastTitle, readEnds, readHead, readTail } from './scan.js';
import { createCodexParser } from '../adapters/codex/index.js';
import { linkCodexAgents } from '../adapters/codex/agents.js';
import { AgentCollector, buildSessionTree } from '../adapters/claude-code/agents.js';
import { ENDS_TURN, isLocalCommand, shutdownSignal } from '../adapters/claude-code/index.js';
import { BackgroundTasks } from '../adapters/claude-code/tools.js';
import { botNameOf, botOf, botOfProject, routineOf } from '../adapters/claude-code/orca.js';

// The bot's name from its bot.json on this computer (a file with no cwd: the default bot folder). A remote
// host's bot folder is not here, so its runs keep the slug.
export const botNameFor = (entry, bot, cwd) => (bot && !entry.host ? botNameOf(cwd || join(homedir(), '.orca', 'bots', bot)) : undefined);
// One of a bot's routine runs (Look around, Tidy-up): named so, and shown quieter in the list.
const routineFields = (bot, head) => {
  const name = bot ? routineOf(head) : undefined;
  return name ? { title: name, routine: true } : {};
};
import { mapUsage } from '../adapters/codex/llm.js';
import { MSG } from '../strings.js';

export const RUNNING_MS = 10 * 60 * 1000;
const lastSeg = (p) => (typeof p === 'string' ? basename(p.replace(/[\\/]+$/, '')) : '');
const ts = (o) => {
  const t = typeof o?.timestamp === 'string' ? Date.parse(o.timestamp) : NaN;
  return Number.isFinite(t) ? t : null;
};
const num = (v) => (Number.isFinite(v) ? v : 0);
const lastOf = (arr, pred) => {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i])) return arr[i];
  return undefined;
};
const emptyTotals = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: null });

function base(entry, extra) {
  return {
    id: entry.id, source: entry.source, project: '', start: 0, end: null, lastWrite: entry.lastWrite,
    status: 'unknown', agentCount: 1, callCount: 0, errorCount: 0, totals: emptyTotals(), models: [],
    inferredLinks: 0, detail: false,
    ...(entry.origin ? { origin: entry.origin } : {}),
    ...(entry.host ? { host: entry.host } : {}),
    ...extra,
    ...(entry.worker ? { worker: entry.worker } : {}),
  };
}

// A sub-agent's meta file says when it is done (`finished` / `stoppedByUser`); a small JSON read.
function subFinished(store, sub) {
  const m = readMeta(store, sub);
  return m.finished === true || m.stoppedByUser === true;
}

// The record that says whether a Claude Code thread is mid-turn, and whether that turn ended.
const turnRec = (tail) => lastOf(tail, (r) => (r.type === 'user' && !isLocalCommand(r)) || r.type === 'assistant' || (r.type === 'system' && r.subtype === 'turn_duration'));
// One big record (an attachment, a long tool result) after the last turn can fill the whole tail:
// then look further back. Call it only while the file is recent, so the list stays cheap.
const lastTurn = (store, fileId, size, tail) => turnRec(tail)
  ?? (size > TAIL_BYTES ? turnRec(readTail(store, fileId, size, TITLE_SCAN_BYTES)) : undefined);
const ended = (r) => r?.type === 'system' || (r?.type === 'assistant' && ENDS_TURN.has(r.message?.stop_reason));

// Teammates the lead stopped (TaskStop) or heard shut down, from the lead's tail: name -> time.
function stoppedMates(tail) {
  const c = new AgentCollector({ nextSeq: () => 0 });
  for (const r of tail) {
    if (r.type === 'assistant') c.onAssistant(r, ts(r), 0);
    else if (r.type === 'user') c.onUser(r, ts(r));
  }
  return c.stopped;
}

// A teammate is done when its turn ended, it shut down (see shutdownSignal), or the lead stopped it
// after its last message.
function mateDone(store, sub, stopped) {
  const { tail } = readEnds(store, sub.fileId, sub.size);
  const r = lastTurn(store, sub.fileId, sub.size, tail);
  if (ended(r)) return true;
  if (stopped.get(sub.agentId.split('@')[0]) >= (ts(r) ?? Infinity)) return true;
  let down = false;
  for (const x of tail) down = shutdownSignal(x) ?? down;
  return down;
}

function quickClaude(entry, store, now) {
  const { head, tail } = readEnds(store, entry.main.fileId, entry.main.size);
  let cwd; let branch; let first = null;
  for (const r of head) {
    if (typeof r.cwd === 'string' && r.cwd) cwd ??= r.cwd;
    if (typeof r.gitBranch === 'string' && r.gitBranch) branch ??= r.gitBranch;
    first ??= ts(r);
  }
  // A title outside both windows (long tool output around it) is found by a byte search of the end.
  const title = lastOf([...head, ...tail], (r) => r.type === 'ai-title' && r.aiTitle)?.aiTitle
    ?? (entry.main.size > HEAD_BYTES + TAIL_BYTES ? findLastTitle(store, entry.main.fileId, entry.main.size) : undefined);
  const lastTs = lastOf(tail, (r) => ts(r) !== null);
  const last = lastTs ? ts(lastTs) : entry.main.mtimeMs;
  const cost = lastOf(tail, (r) => r.type === 'cost-state');
  const totals = emptyTotals();
  const models = [];
  if (cost) {
    for (const [m, u] of Object.entries(cost.modelUsage ?? {})) {
      models.push(m);
      totals.input += num(u?.inputTokens);
      totals.output += num(u?.outputTokens);
      totals.cacheRead += num(u?.cacheReadInputTokens);
      totals.cacheWrite += num(u?.cacheCreationInputTokens);
    }
    if (Number.isFinite(cost.totalCostUSD)) totals.usd = cost.totalCostUSD;
  } else {
    // No cost-state: the list still needs model names (provider icons), so take them from the tail's assistant lines.
    for (const r of tail) {
      const m = r.type === 'assistant' ? r.message?.model : null;
      if (typeof m === 'string' && m && !m.startsWith('<') && !models.includes(m)) models.push(m);
    }
  }
  // A file's mtimeMs keeps sub-ms digits that Date.now() drops: one written this very ms is not "in the future".
  const recent = (t) => now - t < RUNNING_MS && now >= Math.floor(t);
  // The main thread's last turn ended (a final answer or system/turn_duration last): it waits for the user.
  // No turn record at all: done when the tail holds only command records (a file /clear started); otherwise
  // the tail may just sit inside one huge record, so keep the old reading (not ended).
  const turn = recent(last) ? lastTurn(store, entry.main.fileId, entry.main.size, tail) : turnRec(tail);
  const turnEnded = turn ? ended(turn) : tail.some(isLocalCommand);
  // ...but a sub-agent or teammate still writing keeps the run going (same rule as the full parse).
  const stopped = entry.subs.some((s) => s.mate) ? stoppedMates(tail) : new Map();
  const childRunning = entry.subs.some((s) => recent(s.mtimeMs) && (s.mate ? !mateDone(store, s, stopped) : !subFinished(store, s)));
  // A recently ended turn may still wait on a background task: look further back than the tail for its launch
  // (only then, so the list stays cheap).
  // ponytail: a launch more than 256 KB before the end is missed and the run shows as done, as before.
  const bg = new BackgroundTasks();
  if (turnEnded && recent(last) && !childRunning) {
    for (const r of readTail(store, entry.main.fileId, entry.main.size, TITLE_SCAN_BYTES)) if (r.type === 'assistant') bg.onAssistant(r); else if (r.type === 'user') bg.onUser(r);
  }
  const running = (recent(last) && (!turnEnded || bg.open.size > 0)) || childRunning;
  const bot = botOf(cwd) ?? (cwd ? undefined : botOfProject(entry.project));
  const botName = botNameFor(entry, bot, cwd);
  return base(entry, {
    ...(title ? { title } : {}),
    ...(bot ? { bot } : {}),
    ...(botName ? { botName } : {}),
    ...routineFields(bot, head),
    project: lastSeg(cwd) || bot || entry.project || '',
    ...(cwd ? { cwd } : {}),
    ...(branch ? { branch } : {}),
    start: first ?? entry.main.mtimeMs,
    end: running ? null : last,
    status: running ? 'running' : 'ok',
    // a bot waiting on its workers is the bot at work: Running, not Background
    ...(running && turnEnded && !bot ? { background: true } : {}),
    agentCount: 1 + entry.subs.filter((s) => !s.parent).length, // a helper run (with a parent) has no card
    totals, models,
  });
}

const TURN_EVENTS = ['task_started', 'task_complete', 'turn_aborted'];
/** The rollout's last turn event closed the turn (task_complete / turn_aborted). */
function codexTurnClosed(tail) {
  const ev = lastOf(tail, (r) => r.type === 'event_msg' && TURN_EVENTS.includes(r.payload?.type));
  return ev ? ev.payload.type !== 'task_started' : false;
}

function quickCodex(entry, store, now) {
  if (entry.unknown) {
    const t = ts(readHead(store, entry.main.fileId, entry.main.size)[0]) ?? 0;
    return base(entry, { project: '', start: t, end: null, status: 'unknown', agentCount: 0, title: MSG.unknownFormat });
  }
  const { head, tail } = readEnds(store, entry.main.fileId, entry.main.size);
  const meta = head[0].payload;
  const startRaw = Date.parse(meta.timestamp);
  const start = Number.isFinite(startRaw) ? startRaw : ts(head[0]) ?? 0;
  const lastRec = lastOf(tail.length ? tail : head, (r) => ts(r) !== null);
  const last = lastRec ? ts(lastRec) : start;
  const models = [];
  for (const r of [...head, ...tail]) {
    const m = r.type === 'turn_context' ? r.payload?.model : null;
    if (typeof m === 'string' && !models.includes(m)) models.push(m);
  }
  const turnEv = lastOf(tail, (r) => r.type === 'event_msg' && TURN_EVENTS.includes(r.payload?.type));
  // Like Claude Code's list (and the full parse): a closed last turn waits for the user, it is not running.
  // A sub-agent rollout still in a turn keeps the run going.
  const recent = (t) => now - t <= RUNNING_MS && now >= Math.floor(t); // floor: mtimeMs has sub-ms digits
  const childBusy = entry.children.some((c) => recent(c.mtimeMs) && !codexTurnClosed(readTail(store, c.fileId, c.size)));
  const running = (recent(last) && !codexTurnClosed(tail)) || childBusy;
  let status = 'unknown';
  if (running) status = 'running';
  else if (turnEv?.payload.type === 'task_complete') status = 'ok';
  else if (turnEv?.payload.type === 'turn_aborted') status = 'cancelled';
  const totals = emptyTotals();
  const usage = lastOf(tail, (r) => r.payload?.type === 'token_count' && r.payload.info?.total_token_usage);
  if (usage) {
    const t = mapUsage(usage.payload.info.total_token_usage);
    totals.input = t.input; totals.output = t.output; totals.cacheRead = t.cacheRead; totals.cacheWrite = t.cacheWrite;
  }
  return base(entry, {
    ...codexTitle(store, entry.main),
    project: lastSeg(meta.cwd),
    ...(meta.cwd ? { cwd: meta.cwd } : {}),
    ...(meta.git?.branch ? { branch: meta.git.branch } : {}),
    start,
    end: running ? null : last,
    status,
    agentCount: 1 + entry.children.length,
    totals, models,
  });
}

// The user's own words, not a summary: --redact hides it (see redact.js).
function codexTitle(store, f) {
  const prompt = findCodexPrompt(store, f.fileId, f.size);
  return prompt ? { ...prompt, promptTitle: true } : {};
}

export function quickSummary(entry, store, now) {
  return entry.source === 'claude-code' ? quickClaude(entry, store, now) : quickCodex(entry, store, now);
}

function readText(store, fileId, size) {
  return store.readRange(fileId, 0, size).toString('utf8');
}

const CHUNK = 8 * 1024 * 1024;
/**
 * A file's text in pieces that end at a line end (a record is never split), read when the parser asks for the next.
 * A bot's session is hundreds of MB over dozens of files: whole, every file's text was in memory at once.
 */
export function* textChunks(store, fileId, size, piece = CHUNK) {
  for (let at = 0, n = piece; at < size;) {
    const buf = store.readRange(fileId, at, Math.min(n, size - at));
    if (!buf.length) return; // the file got shorter
    const end = at + buf.length >= size ? buf.length : buf.lastIndexOf(10) + 1;
    if (!end) { n *= 2; continue; } // one line longer than a piece: read more of it
    yield buf.toString('utf8', 0, end);
    at += end; n = piece; // the next piece starts at the next line
  }
}

function readMeta(store, sub) {
  if (sub.metaFileId === null) return {};
  try {
    return JSON.parse(readText(store, sub.metaFileId, store.stat(sub.metaFileId).size));
  } catch {
    return {};
  }
}

function normTurns(source, turns) {
  if (source === 'claude-code') {
    return turns.map((t) => ({ start: t.ts - t.durationMs, end: t.ts, status: 'ok', approx: true }));
  }
  return turns.map((t) => ({ start: t.start, end: t.end, status: t.status, ...(t.model ? { model: t.model } : {}), approx: false }));
}

/** Full parse of one session (and its sub-agent files) into spans + summary. */
export function openEntry(entry, store, now) {
  let spans; let markers = []; let turns = []; let meta = {}; let mail = []; let sent = [];
  if (entry.source === 'claude-code') {
    const subagents = entry.subs.map((s) => ({
      fileId: String(s.fileId), agentId: s.agentId, chunks: textChunks(store, s.fileId, s.size),
      meta: s.meta ?? (s.name ? { name: s.name } : readMeta(store, s)), mtime: s.mtimeMs, ...(s.mate ? { mate: true } : {}),
      ...(s.parent ? { parent: s.parent } : {}),
      ...(s.aliases ? { aliases: s.aliases } : {}), // an Orca worker's other ids
    }));
    const snap = buildSessionTree({
      main: { fileId: String(entry.main.fileId), chunks: textChunks(store, entry.main.fileId, entry.main.size) },
      subagents, now,
    });
    spans = snap.spans; markers = snap.markers; mail = snap.mail ?? []; sent = snap.sent ?? []; turns = normTurns(entry.source, snap.turns);
    meta = snap.session;
    // an Orca bot's own session: its root agent is the bot, not an orchestrator (see roles.js)
    // a bot by the folder it began in, as the list says (it may cd elsewhere later: Orca's chat scratch folder)
    const bot = botOf(meta.startCwd ?? meta.cwd);
    const botName = botNameFor(entry, bot, meta.startCwd ?? meta.cwd);
    if (bot) {
      // waiting on its workers is the bot at work: Running, not Background (as in the list)
      for (const s of spans) {
        if (s.kind === 'session') delete s.background;
        if (s.kind === 'agent' && (s.depth ?? 0) === 0 && !s.external) { s.bot = bot; if (botName) s.botName = botName; delete s.background; }
      }
    }
  } else {
    const mk = (f) => {
      const p = createCodexParser({ fileId: String(f.fileId), now: () => now });
      const text = readText(store, f.fileId, f.size);
      let n = 0;
      for (const l of text.split('\n')) {
        if (!l) continue;
        n++;
        let o = null;
        try { o = JSON.parse(l); } catch { /* cut line */ }
        if (o) p.push(n, o);
      }
      return p;
    };
    const root = mk(entry.main);
    const pool = entry.children.map(mk);
    spans = linkCodexAgents(root, pool).spans;
    turns = normTurns(entry.source, root.turns());
    const m = root.meta();
    meta = m ? { ...codexTitle(store, entry.main), cwd: m.cwd, branch: m.branch, project: lastSeg(m.cwd) } : { title: MSG.unknownFormat };
  }
  const summary = fullSummary(entry, spans, meta);
  if (summary.bot) Object.assign(summary, routineFields(summary.bot, readHead(store, entry.main.fileId, entry.main.size)));
  return { summary, spans, markers, turns, mail, sent };
}

export function fullSummary(entry, spans, meta) {
  const session = spans.find((s) => s.kind === 'session');
  const totals = emptyTotals();
  const models = [];
  let calls = 0; let errors = 0; let agents = 0; let inferred = 0;
  let usd = 0; let usdKnown = true; let llmCount = 0;
  for (const s of spans) {
    if (s.kind === 'agent') {
      if (!s.external) agents++;
      if (s.linkApprox) inferred++;
    }
    if (s.kind === 'llm' || s.kind === 'tool') calls++;
    if (s.kind !== 'session' && s.status === 'error') errors++;
    if (s.kind === 'llm') {
      llmCount++;
      if (s.model && !s.model.startsWith('<') && !models.includes(s.model)) models.push(s.model);
      if (s.end !== null && s.tokens) {
        totals.input += num(s.tokens.input);
        totals.output += num(s.tokens.output);
        totals.cacheRead += num(s.tokens.cacheRead);
        totals.cacheWrite += num(s.tokens.cacheWrite);
      }
      if (Number.isFinite(s.cost?.usd)) usd += s.cost.usd;
      else usdKnown = false;
    }
  }
  totals.usd = llmCount > 0 && usdKnown ? usd : null;
  const title = meta.title;
  const promptTitle = meta.promptTitle;
  const startCwd = meta.startCwd ?? meta.cwd;
  const bot = entry.source === 'claude-code' ? botOf(startCwd) ?? (startCwd ? undefined : botOfProject(entry.project)) : undefined;
  const botName = botNameFor(entry, bot, startCwd);
  return base(entry, {
    ...(title ? { title } : {}),
    ...(title && promptTitle ? { promptTitle } : {}),
    ...(meta.worker ? { worker: meta.worker } : {}),
    ...(bot ? { bot } : {}),
    ...(botName ? { botName } : {}),
    project: (bot ? lastSeg(startCwd) : meta.project) || bot || '', // a bot's folder, wherever it worked later (as the list)
    ...(meta.cwd ? { cwd: meta.cwd } : {}),
    ...(meta.branch ? { branch: meta.branch } : {}),
    start: session?.start ?? 0,
    end: session?.end ?? null,
    status: session?.status ?? 'unknown',
    ...(session?.background ? { background: true } : {}),
    agentCount: agents, callCount: calls, errorCount: errors,
    totals, models, inferredLinks: inferred, detail: true,
  });
}
