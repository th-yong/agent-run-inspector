// Team view swimlanes, the model (pure: no DOM). Pairing, "pending" and the time window come from bot-calls.js;
// a bot's line 2 is the Work card's (botNow, here: bot-work.js is loaded by the service too and stays DOM-free).
import { ago, callGraph, PENDING_MS, shortSubject, W_MS } from './bot-calls.js';
import { botState } from './bot-work.js';
import { nowOf } from './mini.js';
import { fmtDuration } from './format.js';
import { S } from './strings.js';

const ORDER = ['lead', 'planner', 'designer', 'reviewer', 'dev', 'qa'];
export const MAX_BARS = 40; // requests a window draws as bars; past this the oldest closed ones become dots (open ones stay)
export const MAX_DOTS = 120; // other messages (status, a reply that closes nothing), the newest
export const REPORTS_MIN = 10; // a bot that got this many reports in the window says "↙ N reports"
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

/**
 * The Team view's swimlanes for one window (pure): one row per bot (its newest run), each request (handoff,
 * question) a bar on its receiver's row, every other message a dot on its sender's row.
 * @param {{ from?: number, to?: number }} w the window; default the hour up to `now` (live). A past window is read
 *   as it stood at its end: a request answered later is still open there.
 * @returns {{ window: { from, to, live }, rows: { name, label, team, divider, session, line, reports }[],
 *   requests: { id, from, to, kind, at, subject, label, end, closeBy?, expired?, sid, body?, reply?: { from, at, excerpt? } }[], dots: { id, from, to, kind, at, title }[], external: string[] }}
 *   rows: the biggest team first, each in role order (Lead … QA, then by name); `divider` on another team's first row.
 *   requests: sent by the window's end and not closed before its start; `end` is when it was answered (closeBy reply,
 *   status, or superseded: a newer request about the same "[tag] #N" was answered) or, unanswered for 24 h, when it
 *   expired (`expired`); null while open at the window's end. At most
 *   MAX_BARS: past that the oldest closed ones become dots. label: "Sender: subject" ("? " first for a question;
 *   the view adds an open one's age). sid: the run it arrived in; body: its start; reply: its answer whenever it came
 *   (in a past window, after it too: `end` is the window's view), excerpt its start (see cardOf). dots: the window's other messages (a reply or status that closes a request is its
 *   bar's end, not a dot), the newest MAX_DOTS. reports (per row): reports its dots brought it, when REPORTS_MIN or more.
 */
export function laneModel(sessions, now = Date.now(), { from: f, to: t } = {}) {
  const to = t ?? now; const from = f ?? to - W_MS; const live = t == null;
  const { mail } = callGraph(sessions);
  const roster = new Map();
  for (const s of sessions) {
    if (!s.bot || s.routine) continue;
    const name = s.botName ?? s.bot;
    const prior = roster.get(name);
    if (!prior || (s.lastWrite ?? 0) > (prior.lastWrite ?? 0) || (s.lastWrite === prior.lastWrite && compare(s.id, prior.id) < 0)) roster.set(name, s);
  }
  const teams = new Map();
  for (const [name, s] of roster) { const tm = teamOf(s); if (!teams.has(tm)) teams.set(tm, []); teams.get(tm).push(name); }
  const rows = [...teams].sort((a, b) => b[1].length - a[1].length || compare(a[0], b[0])).flatMap(([team, names], g) =>
    names.sort((a, b) => roleOrder(a) - roleOrder(b) || compare(a, b)).map((name, i) => ({
      name, label: g ? name.replace(/^\S+\s+/, '') : name, team, divider: g > 0 && i === 0, session: roster.get(name),
    })));
  const labelOf = new Map(rows.map((r) => [r.name, r.label]));
  const external = new Set();
  let requests = []; let dots = [];
  for (const m of mail) {
    if (m.from === m.to || m.at > to) continue;
    if (!roster.has(m.from)) { if (m.at >= from) external.add(m.from); continue; }
    if (!roster.has(m.to)) continue;
    const subject = shortSubject(m.subject ?? '');
    if (m.type === 'handoff' || m.type === 'question') {
      const answered = m.answer && m.answer.at <= to ? m.answer : null;
      const expires = m.at + PENDING_MS;
      const end = answered ? answered.at : expires < to ? expires : null;
      if (end != null && end < from) continue;
      const back = m.answer ?? m.later; // the card tells the request's whole life, an answer after the window too
      requests.push({ id: keyOf(m), from: m.from, to: m.to, kind: m.type, at: m.at, subject, end, sender: labelOf.get(m.from), sid: m.sid,
        ...(m.body ? { body: m.body } : {}), ...(back ? { reply: { from: back.from, at: back.at, ...(back.body ? { excerpt: back.body } : {}) } } : {}),
        label: `${m.type === 'question' ? '? ' : ''}${labelOf.get(m.from)}: ${subject}`,
        ...(answered ? { closeBy: m.superseded ? 'superseded' : answered.type === 'reply' ? 'reply' : 'status' } : end != null ? { expired: true } : {}) });
    } else if (m.at >= from && !m.closes && m.request?.answer !== m) dots.push(dotOf(m, subject));
  }
  requests.sort((a, b) => a.at - b.at);
  for (let extra = requests.length - MAX_BARS; extra > 0; extra--) {
    const i = requests.findIndex((q) => q.end != null);
    if (i < 0) break;
    const [q] = requests.splice(i, 1);
    if (q.at >= from) dots.push(dotOf({ ...q, type: q.kind }, q.subject));
  }
  dots = dots.sort((a, b) => a.at - b.at).slice(-MAX_DOTS);
  const got = new Map();
  for (const d of dots) if (d.kind === 'status' || d.kind === 'reply') got.set(d.to, (got.get(d.to) ?? 0) + 1);
  return {
    window: { from, to, live },
    rows: rows.map((r) => ({ ...r, line: botNow(r.session, mail, to, !live || r.session.status !== 'running'),
      reports: (got.get(r.name) ?? 0) >= REPORTS_MIN ? got.get(r.name) : 0 })),
    requests, dots, external: [...external].sort(compare),
  };
}
const dotOf = (m, subject) => ({ id: keyOf(m), from: m.from, to: m.to, kind: m.type, at: m.at, title: S.team.arrow(m.from, m.to, S.calls.kind[m.type], subject) });

/**
 * What a bar's detail card says (pure): the request's whole life, whichever window shows it.
 * state: 'working' (an open handoff its bot is at: `busy`, its agent runs now), 'answer' (an open handoff its bot
 * is not at: "To answer", as its bar says), 'waiting' (an open question), 'done' (answered, or unanswered for 24 h:
 * `expired`); `age` since it was sent, while open. `pulse` only while live and working. A time outside the window
 * has `edge` 'before' or 'after' ("· before this hour"). `back`: the answer's time and how long it took.
 */
export function cardOf(q, { from, to, live }, now = Date.now(), busy = true) {
  const r = q.reply;
  const expired = !r && now - q.at > PENDING_MS;
  const state = r || expired ? 'done' : q.kind === 'question' ? 'waiting' : busy ? 'working' : 'answer';
  const edge = (t) => (t < from ? 'before' : t > to ? 'after' : null);
  return {
    state, expired, pulse: live && state === 'working', age: state === 'done' ? null : ago(Math.max(0, now - q.at)),
    sent: { at: q.at, edge: edge(q.at) },
    back: r ? { at: r.at, took: r.at - q.at < 60e3 ? '<1m' : ago(r.at - q.at), edge: edge(r.at), from: r.from, excerpt: r.excerpt ?? null } : null,
  };
}
