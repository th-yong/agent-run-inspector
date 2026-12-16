// Orca (a multi-agent IDE) bots and dispatched workers, as seen in Claude Code logs. All Orca-specific
// rules live here so a format change is one edit. Only ids and names are taken from prompts and results.
//  - A bot is a long-lived session whose cwd is `~/.orca/bots/<slug>`.
//  - A coordinator (a bot or any session) starts workers with `orca orchestration worker-start`; that
//    Bash call's result prints `dispatchId=ctx_… taskId=task_…` per worker (bots often grep it down to
//    the dispatch id alone).
//  - A worker's own file opens with Orca's dispatch prompt, which names its task and dispatch ids.
// A session that only quotes these strings (a tool output, a pasted log) claims nothing: the ids count
// only from a worker-start call's own result, or from a file's first user message.

import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BOT_CWD = /[\\/]\.orca[\\/]bots[\\/]([^\\/]+)(?:[\\/]|$)/; // its folder or one below
const WORKER_START = /\borchestration\s+worker-start\b/;
// one line per worker: `dispatchId=ctx_… taskId=task_… … workspace=<id>::<path>`, or only `dispatchId=ctx_…`
const DISPATCHED = /\bdispatchId=(ctx_[0-9a-z]+)(?:\s+taskId=(task_[0-9a-z]+))?(?:[^\n]*?\sworkspace=\S*::(\S+))?/g;
const WORKER_PROMPT = 'You are a dispatched worker';
const PROMPT_START = 'You are working inside Orca'; // the prompt opens the message; helpers that quote it do not
const HELPER_START = 'Generate a short git branch name'; // Orca's one-shot helper that names a worker's branch
const TASK_LINE = /Your task ID is:\s*(task_[0-9a-z]+)/;
const DISPATCH_FLAG = /--dispatch-id\s+(ctx_[0-9a-z]+)/;
// The bot sends more work to its worker (a Bash command of its own), and Orca tells it when a worker reports
// (a payload in the message that wakes it): both say this session coordinates that worker, also when the
// bot cut the worker-start output down to nothing (`| tail -1`). Weaker than a worker-start: another bot can
// send to a worker too (a review bot sending fixes), so they never take a worker from the session that started it.
const SEND_TO = /\borchestration\s+send\b[^\n]*?--to\s+["']?dispatch:(ctx_[0-9a-z]+)/g;
const PAYLOAD = /\[Payload: \{"taskId":"(task_[0-9a-z]+)","dispatchId":"(ctx_[0-9a-z]+)"/g;
const flag = (name) => new RegExp(`--${name}\\s+(?:"([^"]+)"|'([^']+)'|(\\S+))`);
const NAME_FLAG = flag('name');
const TITLE_FLAG = flag('task-title');
const valueOf = (m) => (m ? m[1] ?? m[2] ?? m[3] : undefined);

const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (typeof b?.text === 'string' ? b.text : '')).join('\n') : '');

/** The bot's slug when `cwd` is an Orca bot's home folder, else undefined. */
export const botOf = (cwd) => (typeof cwd === 'string' ? BOT_CWD.exec(cwd)?.[1] : undefined);
// bot.json path -> { mtime, name }: read again when the file changes, so a renamed bot shows at once.
const botNames = new Map();
/** The bot's name from `bot.json` in its folder when `cwd` is in an Orca bot's folder; undefined when it is
 *  not, or the file is missing, unreadable or has no name (callers fall back to the slug). */
export function botNameOf(cwd) {
  const m = typeof cwd === 'string' ? BOT_CWD.exec(cwd) : null;
  if (!m) return undefined;
  const file = join(cwd.slice(0, m.index) + m[0].replace(/[\\/]$/, ''), 'bot.json');
  const mtime = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  const hit = botNames.get(file);
  if (hit && hit.mtime === mtime) return hit.name;
  let name;
  try {
    const n = JSON.parse(readFileSync(file, 'utf8'))?.name;
    if (typeof n === 'string' && n.trim()) name = n.trim();
  } catch { /* no bot.json, or not JSON */ }
  botNames.set(file, { mtime, name });
  return name;
}
/** The bot's slug from Claude Code's project folder name (`-Users-me--orca-bots-<slug>`), for a file with no cwd. */
export const botOfProject = (dir) => (typeof dir === 'string' ? /--orca-bots-(.+)$/.exec(dir)?.[1] : undefined);

// Orca names each run of a bot with a `custom-title` record (its first line): "Home" for a chat, and its own
// scheduled runs "Look around" (a short read-only pass that suggests next steps) and "Tidy-up" (memory upkeep).
const ROUTINES = new Set(['Look around', 'Tidy-up']);
/** The run's name when it is one of a bot's routine runs, from the file's first records, else undefined. */
export const routineOf = (head) => {
  const t = head.find((r) => r?.type === 'custom-title')?.customTitle;
  return ROUTINES.has(t) ? t : undefined;
};

/** { task, dispatch } when this user record is Orca's dispatch prompt (call it on a file's first user record
 *  only); with `helper: true` when it is Orca's branch-name helper quoting that prompt. */
export function workerOf(rec) {
  if (rec?.type !== 'user') return undefined;
  return dispatchOf(textOf(rec.message?.content).trimStart());
}

export function dispatchOf(t) {
  // the helper quotes a shortened prompt: the task id, not always the worker line or the dispatch id
  const helper = t.startsWith(HELPER_START) && t.includes(PROMPT_START);
  const task = helper || (t.startsWith(PROMPT_START) && t.includes(WORKER_PROMPT)) ? TASK_LINE.exec(t)?.[1] : undefined;
  return task ? { task, dispatch: DISPATCH_FLAG.exec(t)?.[1], ...(helper ? { helper } : {}) } : undefined;
}

export function workerTitle(content) {
  const prompt = textOf(content).trimStart();
  const brief = /^=== TASK ===[ \t]*\r?\n\s*([^\r\n]+)/m.exec(prompt)?.[1].trim();
  const line = brief || prompt.split('\n', 1)[0].trim();
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}

/** Workers a file started: feed records in order; `tasks` maps task id (dispatch id when the result shows
 *  only that) -> { name, task, start, line }. */
export class OrcaDispatches {
  constructor() {
    this.calls = new Map(); // worker-start tool_use id -> { name, start, line }
    this.tasks = new Map();
    this.seen = new Map(); // every dispatch and task id already keyed -> its record: one worker printed both ways is one worker
  }

  // one worker, known by these ids (dispatch first, then task when known): keyed once, by task id when there is one
  // `ids` on the record: every id it was printed with (Orca's work items link to the dispatch id)
  #add(ids, call) {
    const known = ids.map((id) => this.seen.get(id)).find(Boolean);
    if (known) {
      for (const id of ids) { this.seen.set(id, known); if (!known.ids.includes(id)) known.ids.push(id); }
      return;
    }
    const rec = { ...call, ids: [...ids] };
    ids.forEach((id) => this.seen.set(id, rec));
    this.tasks.set(ids[1] ?? ids[0], rec);
  }

  onAssistant(rec, ts, line) {
    const content = rec.message?.content;
    if (!Array.isArray(content)) return;
    for (const b of content) {
      const cmd = b?.type === 'tool_use' && b.name === 'Bash' ? b.input?.command : undefined;
      if (typeof cmd !== 'string') continue;
      if (WORKER_START.test(cmd)) this.calls.set(b.id, { name: valueOf(NAME_FLAG.exec(cmd)), task: valueOf(TITLE_FLAG.exec(cmd)), start: ts ?? 0, line });
      for (const m of cmd.matchAll(SEND_TO)) this.#add([m[1]], { start: ts ?? 0, line, weak: true });
    }
  }

  onUser(rec, ts = null, line = 0) {
    const content = rec.message?.content;
    // Orca's own message (not a tool result): a worker reported
    for (const b of typeof content === 'string' ? [content] : Array.isArray(content) ? content.filter((x) => x?.type === 'text').map((x) => x.text) : []) {
      if (typeof b === 'string') for (const m of b.matchAll(PAYLOAD)) this.#add([m[2], m[1]], { start: ts ?? 0, line, weak: true });
    }
    if (!this.calls.size || !Array.isArray(content)) return;
    for (const b of content) {
      const call = b?.type === 'tool_result' ? this.calls.get(b.tool_use_id) : undefined;
      if (!call) continue;
      // one call can start several workers (a shell loop): each result line names one
      for (const m of textOf(b.content).matchAll(DISPATCHED)) {
        // no --name: the worker's own title names it, else its workspace folder (see agents.js)
        const folder = m[3]?.split(/[\\/]/).filter(Boolean).at(-1);
        this.#add(m[2] ? [m[1], m[2]] : [m[1]], { ...call, ...(folder ? { folder } : {}) });
      }
    }
  }
}

/** Every dispatch and task id an Orca worker's file was given: each piece of work the bot sends a running
 *  worker comes with a new pair. */
// ponytail: a plain text search; a worker quoting another worker's ids would take them too.
// A match is a V8 sliced string that keeps the whole file text (tens of MB) alive while the id is held
// (span.orcaIds, cached with the opened session): each id is copied out.
export const workerIdsIn = (text) => [...new Set([...text.matchAll(/--dispatch-id\s+(ctx_[0-9a-z]+)|Your task ID is:\s*(task_[0-9a-z]+)/g)].map((m) => Buffer.from(m[1] ?? m[2]).toString()))];

/** Raw-byte prefilter for lines worth parsing with OrcaDispatches. */
export const DISPATCH_MARKS = ['worker-start', 'dispatchId=ctx_', 'dispatch:ctx_', '[Payload: {'].map((s) => Buffer.from(s));
export const WORKER_MARKS = [Buffer.from(WORKER_PROMPT), Buffer.from(HELPER_START)];
/** Worker files are started by Orca, not the claude CLI: their head says so (prefilter for a wider read). */
export const WORKER_HEAD_MARKS = ['"entrypoint":"orca"', '"entrypoint":"sdk-cli"'].map((s) => Buffer.from(s));

// Bot-to-bot mail, as the receiving bot's session records it. Orca delivers a message as a prompt (a user
// record, or a `queued_command` attachment when it arrives mid-turn):
//   ──── From: ORCA_SESSION_ID:<sender> (orca_session_id:<id>) (handoff|question|status) ────
//   Subject: <subject>
//   <body>
//   [Payload: {"botRequest":{"from":"<bot name>","kind":"handoff: …"}}]   or, for a reply,
//   [Payload: {"requestId":"msg_…","botAnswer":{"from":"<bot name>",…}}]
//   [Reply: orca orchestration reply --id msg_<this message> …]
// Only a block with a bot payload counts: Orca's own mail (From: ORCA:ITEMS), a person's and a quoted header
// carry none. A payload that is not JSON drops that message only.
const MAIL_HEAD = /^─+ From: (\S+)[^\n]*?\((handoff|question|status)\) ─+[ \t]*$/gm;
const MAIL_SUBJECT = /^Subject: ?([^\n]*)/m;
const MAIL_PAYLOAD = /^\[Payload: (\{.*\})\][ \t]*$/gm;
const MAIL_ID = /^\[Reply: [^\n]*?--id (msg_[0-9a-z]+)/m;
const MAIL_MARK = '──── From: ';
const MAX_SUBJECT = 300;
const MAX_BODY = 200; // the Team view's card shows the start of a request's body and of its answer

/** The bot messages in one prompt text: [{ from, type: handoff|question|status|reply, subject, id?, requestId?, body? }].
 *  body: the text between Subject and the payload, spaces collapsed, its first MAX_BODY characters; only on what a
 *  card shows (a request, a reply, a status "Re: …" that can close one), so plain statuses add nothing to each poll. */
export function mailIn(text) {
  if (typeof text !== 'string' || !text.includes(MAIL_MARK)) return [];
  const heads = [...text.matchAll(MAIL_HEAD)];
  const out = [];
  heads.forEach((h, i) => {
    if (h[1].startsWith('ORCA:')) return; // Orca's own mail (work items)
    const block = text.slice(h.index, heads[i + 1]?.index ?? text.length);
    const raw = [...block.matchAll(MAIL_PAYLOAD)].at(-1)?.[1];
    let p;
    try { p = raw ? JSON.parse(raw) : null; } catch { return; }
    const req = p?.botRequest; const ans = p?.botAnswer;
    const from = typeof ans?.from === 'string' ? ans.from : typeof req?.from === 'string' ? req.from : '';
    if (!from.trim()) return;
    const id = MAIL_ID.exec(block)?.[1];
    const subject = (MAIL_SUBJECT.exec(block)?.[1] ?? '').trim().slice(0, MAX_SUBJECT);
    const type = ans ? 'reply' : h[2];
    const sub = MAIL_SUBJECT.exec(block);
    const pay = [...block.matchAll(MAIL_PAYLOAD)].at(-1);
    const body = type !== 'status' || subject.startsWith('Re: ')
      ? block.slice(sub ? sub.index + sub[0].length : h[0].length, pay?.index ?? block.length).replace(/\s+/g, ' ').trim() : '';
    const m0 = {};
    // a status carries no id ([No reply: …]): its own text tells a repeat (prompt and attachment) apart
    Object.defineProperty(m0, 'key', { value: id ?? block.trim() });
    out.push(Object.assign(m0, { from: from.trim().slice(0, 100), type, subject, ...(id ? { id } : {}),
      ...(ans && typeof p.requestId === 'string' && /^msg_[0-9a-z]+$/.test(p.requestId) ? { requestId: p.requestId } : {}),
      ...(body ? { body: body.length > MAX_BODY ? `${body.slice(0, MAX_BODY - 1)}…` : body } : {}) }));
  });
  return out;
}

// What a bot sent while handling a message (the Team view's work grouping, rule 2): each Bash call with
// `orca orchestration send --to bot:<name> --type handoff|question`, tied to the request whose message started the
// turn it ran in (a handoff or question: its id; a reply: the request it answers). A worker's report (or question)
// continues the turn that started or last instructed that worker. Any other prompt (the owner, Orca's own wake-ups,
// a status) ends it, as does a prompt that carries two of these that disagree, and so does any mail queued mid-turn.
// `ids`: the messageId=msg_… lines the call printed (most calls cut them with `| tail -1`), exact; `sends`: each send
// with a literal receiver and subject, for a match by receiver + subject + time when no id was printed.
const SEND_SEG = /\borchestration\s+send\b([\s\S]*?)(?=\borchestration\s+send\b|$)/g;
const SEND_TO_BOT = /--to\s+(?:"bot:([^"]*)"|'bot:([^']*)'|bot:(\S+))/;
const SEND_TYPE = /--type\s+["']?(handoff|question)\b/;
const SEND_SUBJECT = /--subject\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/;
const SENT_ID = /\bmessageId=(msg_[0-9a-z]+)/g;
const SENT_MAX = 400; // calls kept per run, the newest
// The receiver's own Orca work item a turn made or touched (the open request's stage): a `bot item` call that changes
// one prints `item <n> · <Status> · <title>`. Which of those the bot owns, the server reads from Orca's board.
const ITEM_CALL = /\bbot\s+item\s+(?:add|set|done|cancel|comment|link)\b/;
const ITEM_LINE = /^item (\d{1,9}) · /gm;
const TURN_ITEMS_MAX = 20;
/** The literal bot sends in one Bash command: [{ to, subject }] (a "$var" receiver or subject: none). */
export function sendsIn(cmd) {
  const out = [];
  for (const [, seg] of cmd.matchAll(SEND_SEG)) {
    const to = SEND_TO_BOT.exec(seg); const sub = SEND_SUBJECT.exec(seg);
    if (!to || !SEND_TYPE.test(seg) || !sub) continue;
    const name = to[1] ?? to[2] ?? to[3]; const subject = (sub[1] ?? sub[2]).replace(/\\(["\\$`])/g, '$1').trim();
    if (!name.includes('$') && !subject.includes('$')) out.push({ to: name.trim(), subject: subject.slice(0, MAX_SUBJECT) });
  }
  return out;
}

/** Mail a session received, oldest first, each once (a message can be in an attachment and a prompt); `sent`: what it
 *  sent while handling one (see above). */
export class BotMail {
  constructor() { this.list = []; this.seen = new Set(); this.sent = []; this.turn = null; this.calls = new Map(); this.workers = new Map(); this.facts = new Map(); }
  /** The turn a prompt (all its text blocks) starts: see above. */
  #turn(found, text, ts) {
    const turns = new Set(found.filter((m) => m.type !== 'status').map((m) => (m.type === 'reply' ? m.requestId : m.id) ?? null));
    for (const [, , dispatch] of text.matchAll(PAYLOAD)) turns.add(this.workers.get(dispatch) ?? null);
    this.#end(ts);
    this.turn = turns.size === 1 ? [...turns][0] : null;
    if (!this.turn) return;
    const f = this.facts.get(this.turn); // a worker's report picks its turn up again
    if (f) delete f.ended; else this.facts.set(this.turn, { start: ts ?? 0, items: new Set() });
  }
  #end(ts) { const f = this.turn && this.facts.get(this.turn); if (f && f.ended == null) f.ended = ts ?? 0; }
  /** `list`, each request whose message started a turn here with that turn's facts: `start` (the prompt), `worked`
   *  (its last assistant record), `ended` (the next turn began), `items` (item numbers its `bot item` calls printed);
 *  a reply, the facts of the turn it started. */
  mailOut() {
    return this.list.map((m) => {
      const ask = m.id && (m.type === 'handoff' || m.type === 'question');
      // a reply: the turn it started (its request's id), so a bot that works on after an answer is seen working
      const f = ask ? this.facts.get(m.id) : m.type === 'reply' && m.requestId ? this.facts.get(m.requestId) : null;
      // past TURN_ITEMS_MAX none: a cut list could hide a second item of the bot's own (the one-item guard)
      return f ? { ...m, start: f.start, ...(f.worked != null ? { worked: f.worked } : {}), ...(f.ended != null ? { ended: f.ended } : {}),
        ...(ask && f.items.size && f.items.size <= TURN_ITEMS_MAX ? { items: [...f.items] } : {}) } : m;
    });
  }
  #add(texts, ts, prompt) {
    if (prompt) this.#turn(texts.flatMap((t) => mailIn(t)), texts.join('\n'), ts);
    for (const t of texts) {
      const found = mailIn(t);
      for (const m of found) {
        if (this.seen.has(m.key)) continue;
        this.seen.add(m.key);
        this.list.push({ ...m, at: ts ?? 0 });
      }
    }
  }
  onUser(rec, ts) {
    const c = rec?.message?.content;
    // text only: a tool result that prints a header (a grep of a log) is not mail
    const texts = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text) : [];
    // a prompt: not Claude Code's own records (reminders, a compaction, a local command)
    const prompt = texts.length > 0 && !rec.isMeta && !rec.isCompactSummary && !/^\s*</.test(texts[0]);
    this.#add(texts, ts, prompt);
    if (!Array.isArray(c) || !this.calls.size) return;
    for (const b of c) {
      const call = b?.type === 'tool_result' ? this.calls.get(b.tool_use_id) : undefined;
      if (!call) continue;
      this.calls.delete(b.tool_use_id);
      if (call.item) for (const [, n] of textOf(b.content).matchAll(ITEM_LINE)) this.facts.get(call.in)?.items.add(Number(n));
      if (!call.sends && !call.workers) continue;
      if (call.workers) { // the workers this turn started or instructed report back into it
        for (const m of textOf(b.content).matchAll(DISPATCHED)) this.workers.set(m[1], call.in);
        for (const d of call.workers) this.workers.set(d, call.in);
        if (!call.sends) continue;
      }
      const ids = [...textOf(b.content).matchAll(SENT_ID)].map((m) => m[1]);
      if (ids.length) call.ids = ids;
      const { workers: _, item: __, ...kept } = call;
      if (kept.ids || kept.sends.length) this.sent.push(kept);
      if (this.sent.length > SENT_MAX) this.sent.shift();
    }
  }
  onAttachment(rec, ts) {
    const a = rec?.attachment;
    if (a?.type !== 'queued_command') return;
    const p = a.prompt;
    this.#add(typeof p === 'string' ? [p] : Array.isArray(p) ? p.filter((b) => b?.type === 'text').map((b) => b.text) : [], ts, false);
    // mail queued mid-turn ends the turn: the earlier job's later sends would otherwise join the queued one
    // (a missed link is safer than a false one)
    this.#end(ts);
    this.turn = null;
  }
  onAssistant(rec, ts) {
    const c = rec?.message?.content;
    if (!this.turn || !Array.isArray(c)) return;
    const f = this.facts.get(this.turn);
    if (f) f.worked = ts ?? 0;
    for (const b of c) {
      const cmd = b?.type === 'tool_use' && b.name === 'Bash' ? b.input?.command : null;
      if (typeof cmd !== 'string') continue;
      const toBot = /\borchestration\s+send\b/.test(cmd) && /--to\s+["']?bot:/.test(cmd);
      const workers = WORKER_START.test(cmd) ? [] : null;
      const told = [...cmd.matchAll(SEND_TO)].map((m) => m[1]);
      const item = ITEM_CALL.test(cmd);
      if (!toBot && !workers && !told.length && !item) continue;
      this.calls.set(b.id, { at: ts ?? 0, in: this.turn, ...(toBot ? { sends: sendsIn(cmd) } : {}), ...(workers || told.length ? { workers: told } : {}), ...(item ? { item } : {}) });
    }
  }
}
