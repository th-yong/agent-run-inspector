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

/**
 * One row per bot (its newest run), the last hour's messages between them, and every request still open.
 * @returns {{ rows: { name, label, team, divider, session, line, open }[], arrows: object[], requests: object[], external: string[] }}
 *   rows: the biggest team first, each in role order (Lead … QA, then by name); `divider` on another team's first row.
 *   arrows: a message of the last W_MS, sender and receiver both rows; `req` is the request it belongs to (its own id,
 *   or the request a reply or closing status answers). requests: handoffs and questions open now (≤ 24 h, `end` null)
 *   or answered within the window (`end` = the answer's time); an expired one is gone, with no return arrow.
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
  const arrows = [];
  for (const m of mail) {
    if (m.from === m.to || m.at < from) continue;
    if (!roster.has(m.from)) { external.add(m.from); continue; }
    if (!roster.has(m.to)) continue;
    arrows.push({ id: keyOf(m), from: m.from, to: m.to, kind: m.closes ? 'reply' : m.type, at: m.at, subject: m.subject ?? '',
      req: keyOf(m.request ?? m.closes ?? m), open: isPending(m, now) });
  }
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
    rows: rows.map((r) => ({ ...r, line: botNow(r.session, mail, now, r.session.status !== 'running'), open: open.get(r.name) })),
    arrows: arrows.sort((a, b) => a.at - b.at), requests, external: [...external].sort(compare),
  };
}
