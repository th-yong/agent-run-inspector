// Team view swimlanes, the model (pure: no DOM). Pairing, "pending" and the time window come from bot-calls.js;
// a bot's line 2 is the Work card's (botNow, here: bot-work.js is loaded by the service too and stays DOM-free).
import { callGraph, isPending, shortSubject, W_MS } from './bot-calls.js';
import { botState } from './bot-work.js';
import { nowOf } from './mini.js';
import { fmtDuration } from './format.js';
import { S } from './strings.js';

const ORDER = ['lead', 'planner', 'designer', 'reviewer', 'dev', 'qa'];
export const OPEN_SHOWN = 2; // open-work lines per row before "+N more"
export const OPEN_CUT = 34; // characters of an open-work line before "…"
// Density (real data runs ~74 messages an hour): only requests are arrows, the rest ticks on the sender's row
export const BURST_MS = 2 * 60e3; // ticks from one sender to one receiver this close merge into one "×N"
export const MAX_ARROWS = 40; // past this the oldest closed requests' arrows become ticks; open ones stay arrows
export const MAX_TICKS = 120; // past this ticks merge into 5-minute buckets
export const REPORTS_MIN = 10; // a bot that got this many ticks in the hour says "↙ N reports"
const BUCKET_MS = 5 * 60e3;
const TITLES_SHOWN = 5;
const VIEW_KEY = 'ari.home.flowView';
export function readTeamView(storage) {
  try { return (storage ?? globalThis.localStorage)?.getItem(VIEW_KEY) === 'team' ? 'team' : 'work'; } catch { return 'work'; }
}
export function saveTeamView(view, storage) {
  try { (storage ?? globalThis.localStorage)?.setItem(VIEW_KEY, view); } catch { /* storage is optional */ }
}
export function teamOf(s) {
  const words = (s.botName ?? s.bot ?? '').trim().split(/\s+/);
  return words.length > 1 ? words[0] : (s.bot ?? '').split('-').slice(0, 2).join('-');
}
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const roleOrder = (name) => { const i = ORDER.indexOf(name.toLowerCase().split(/\s+/).at(-1)); return i < 0 ? ORDER.length : i; };
const keyOf = (m) => m.id ?? `${m.from}\u0000${m.to}\u0000${m.at}`;
/** Line 2 of a bot's Work card and of its Team row (one function, so the two read the same): its agent at work
 *  first (`past`: its turn ended, so an agent still marked running is stale), else botState. */
export function botNow(s, mail, now = Date.now(), past = false) {
  const n = past || s.waiting ? null : nowOf(s.agents ?? []);
  if (n) return { kind: 'running', text: `${n.agent.depth > 0 ? `${n.agent.name} · ` : ''}${n.tool ?? S.home.thinking}${n.since ? ` · ${fmtDuration(now - n.since)}` : ''}` };
  return s.bot ? botState(s.botName ?? s.bot, mail, s.items, now) : null;
}

export const cut = (t, n = OPEN_CUT) => t.length > n ? `${t.slice(0, n - 1)}…` : t;

/** Merge ticks of one sender → receiver: a run with gaps of at most `gap`, or (gap null) one per `bucket`. */
function merge(list, gap, bucket) {
  const out = []; const last = new Map();
  for (const t of list) {
    const key = `${t.from}\u0000${t.to}${bucket ? `\u0000${Math.floor(t.at / bucket)}` : ''}`;
    const g = last.get(key);
    if (g && (bucket || t.at - g.at <= gap)) {
      g.n += t.n; g.asks += t.asks; g.at = t.at; g.titles.push(...t.titles);
    } else { const n = { ...t, titles: [...t.titles] }; out.push(n); last.set(key, n); }
  }
  for (const g of out) g.titles = g.titles.slice(-TITLES_SHOWN);
  return out;
}

/**
 * One row per bot (its newest run), the last hour's messages between them, and every request still open.
 * @returns {{ rows: { name, label, team, divider, session, line, reports, open }[], arrows: object[], ticks: object[], requests: object[], external: string[] }}
 *   rows: the biggest team first, each in role order (Lead … QA, then by name); `divider` on another team's first row.
 *   arrows: the last W_MS's handoffs and questions, sender and receiver both rows (`req` = its own id); at most
 *   MAX_ARROWS, the oldest closed ones become ticks. ticks: every other message (status, a reply that closes nothing),
 *   on the sender's row, merged per sender → receiver within BURST_MS (`n`, `titles`: the newest TITLES_SHOWN);
 *   a reply or status that closes a request is neither: its request's `end` is the ✓. requests: handoffs and questions
 *   open now (≤ 24 h, `end` null) or answered within the window (`end` = the answer's time); an expired one is gone.
 *   reports (per row): reports (not requests) its ticks brought it, when REPORTS_MIN or more, else 0.
 *   open (per row): the receiver's "Doing for / Asked by" lines first, then the sender's "Waiting on", newest first.
 */
export function laneModel(sessions, now = Date.now()) {
  const { mail } = callGraph(sessions);
  const roster = new Map();
  for (const s of sessions) {
    if (!s.bot || s.routine) continue;
    const name = s.botName ?? s.bot;
    const prior = roster.get(name);
    if (!prior || (s.lastWrite ?? 0) > (prior.lastWrite ?? 0) || (s.lastWrite === prior.lastWrite && compare(s.id, prior.id) < 0)) roster.set(name, s);
  }
  const teams = new Map();
  for (const [name, s] of roster) { const t = teamOf(s); if (!teams.has(t)) teams.set(t, []); teams.get(t).push(name); }
  const rows = [...teams].sort((a, b) => b[1].length - a[1].length || compare(a[0], b[0])).flatMap(([team, names], g) =>
    names.sort((a, b) => roleOrder(a) - roleOrder(b) || compare(a, b)).map((name, i) => ({
      name, label: g ? name.replace(/^\S+\s+/, '') : name, team, divider: g > 0 && i === 0, session: roster.get(name),
    })));
  const from = now - W_MS;
  const external = new Set();
  let arrows = []; let ticks = [];
  for (const m of mail) {
    if (m.from === m.to || m.at < from) continue;
    if (!roster.has(m.from)) { external.add(m.from); continue; }
    if (!roster.has(m.to)) continue;
    const a = { id: keyOf(m), from: m.from, to: m.to, kind: m.type, at: m.at, subject: m.subject ?? '' };
    if (m.type === 'handoff' || m.type === 'question') arrows.push({ ...a, req: a.id, open: isPending(m, now) });
    else if (!m.closes && m.request?.answer !== m) ticks.push(a); // the answer to a request is its ✓, not a tick
  }
  arrows.sort((a, b) => a.at - b.at);
  for (let extra = arrows.length - MAX_ARROWS; extra > 0; extra--) {
    const i = arrows.findIndex((a) => !a.open);
    if (i < 0) break;
    ticks.push(arrows.splice(i, 1)[0]);
  }
  ticks = merge(ticks.sort((a, b) => a.at - b.at).map((t) => ({ id: t.id, from: t.from, to: t.to, kind: t.kind, at: t.at, n: 1, asks: Number(t.kind === 'handoff' || t.kind === 'question'),
    titles: [S.team.arrow(t.from, t.to, S.calls.kind[t.kind], t.subject)] })), BURST_MS);
  if (ticks.length > MAX_TICKS) ticks = merge(ticks, null, BUCKET_MS);
  ticks.sort((a, b) => a.at - b.at); // a merged tick sits at its newest message
  const got = new Map();
  for (const t of ticks) got.set(t.to, (got.get(t.to) ?? 0) + t.n - t.asks); // reports only: not requests past MAX_ARROWS
  const requests = [];
  const open = new Map(rows.map((r) => [r.name, []]));
  for (const m of mail) {
    if ((m.type !== 'handoff' && m.type !== 'question') || m.from === m.to || !roster.has(m.from) || !roster.has(m.to)) continue;
    const pending = isPending(m, now);
    if (!pending && !(m.answer?.at >= from)) continue;
    const q = { id: keyOf(m), from: m.from, to: m.to, kind: m.type, at: m.at, subject: shortSubject(m.subject ?? ''), end: pending ? null : m.answer.at };
    requests.push(q);
    if (!pending) continue;
    open.get(q.to).push({ req: q.id, kind: q.kind, at: q.at, strong: true, text: S.team[q.kind === 'handoff' ? 'doingFor' : 'askedBy'](q.from, q.subject) });
    open.get(q.from).push({ req: q.id, kind: q.kind, at: q.at, strong: false, text: S.home.work.waitingOn(q.to, q.subject) });
  }
  for (const list of open.values()) list.sort((a, b) => b.strong - a.strong || b.at - a.at);
  return {
    rows: rows.map((r) => ({ ...r, line: botNow(r.session, mail, now, r.session.status !== 'running'),
      reports: (got.get(r.name) ?? 0) >= REPORTS_MIN ? got.get(r.name) : 0, open: open.get(r.name) })),
    arrows, ticks, requests, external: [...external].sort(compare),
  };
}
