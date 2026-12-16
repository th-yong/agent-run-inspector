// Team view swimlanes, the model (pure: no DOM). Pairing, "pending" and the time window come from bot-calls.js;
// a bot's line 2 is the Work card's (botNow, here: bot-work.js is loaded by the service too and stays DOM-free).
import { ago, callGraph, PENDING_MS, shortSubject, topic, W_MS } from './bot-calls.js';
import { botState } from './bot-work.js';
import { nowOf } from './mini.js';
import { fmtDuration } from './format.js';
import { S } from './strings.js';
import { cleanTitle } from './lane-layout.js';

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
export function botNow(s, mail, now = Date.now(), past = false, nameOf) {
  const n = past || s.waiting ? null : nowOf(s.agents ?? []);
  if (n) return { kind: 'running', text: `${n.agent.depth > 0 ? `${n.agent.name} · ` : ''}${n.tool ?? S.home.thinking}${n.since ? ` · ${fmtDuration(now - n.since)}` : ''}` };
  return s.bot ? botState(s.botName ?? s.bot, mail, s.items, now, nameOf) : null;
}

export function workerCount(session) {
  return (session.workerBlocks ?? []).filter(worker => worker.active).length;
}

export function workerLine(count) {
  return { kind: 'running', text: `${count} worker${count === 1 ? '' : 's'}` };
}

/**
 * The Team view's swimlanes for one window (pure): one row per bot (its newest run), each request (handoff,
 * question) a bar on its receiver's row, every other message a dot on its sender's row.
 * @param {{ from?: number, to?: number }} w the window; default the hour up to `now` (live). A past window is read
 *   as it stood at its end: a request answered later is still open there.
 * @returns {{ window: { from, to, live }, rows: { name, label, team, divider, session, line, reports }[],
 *   requests: { id, from, to, kind, at, subject, label, end, closeBy?, expired?, sid, work, workName, step, body?, reply?: { from, at, excerpt? } }[],
 *   dots: { id, from, to, kind, at, title }[], external: string[],
 *   works: { [id]: { id, name, from, at, end: number|null, to, project, steps: { id, step, from, to, kind, at, subject, end, expired? }[] } } }}
 *   rows: the biggest team first, each in role order (Lead … QA, then by name); `divider` on each team's first row
 *   when there are two teams or more. works: the works of the requests, as of the window's end; `to`: how many bots
 *   its first step went to (a broadcast's "→5"), `project`: see projectOf.
 *   requests: sent by the window's end and not closed before its start; `end` is when it was answered (closeBy reply,
 *   status, or superseded: a newer request about the same "[tag] #N" was answered) or, unanswered for 24 h, when it
 *   expired (`expired`); null while open at the window's end. At most
 *   MAX_BARS: past that the oldest closed ones become dots. label: its work's name ("? " first for a question;
 *   the view adds an open one's age); work, workName, step: see worksOf. sid: the run it arrived in; body: its start; reply: its answer whenever it came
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
      // the team's name is said once, over its rows (two teams or more), so a row drops it ("demo Lead" reads "Lead")
      name, label: name.startsWith(`${team} `) ? name.slice(team.length + 1) : g ? name.replace(/^\S+\s+/, '') : name,
      team, divider: teams.size > 1 && i === 0, session: roster.get(name),
    })));
  const external = new Set();
  let requests = []; let dots = [];
  const work = worksOf(mail.filter((m) => m.at <= to));
  for (const m of mail) {
    if (m.from === m.to || m.at > to) continue;
    if (!roster.has(m.from)) { if (m.at >= from) external.add(m.from); continue; }
    if (!roster.has(m.to)) continue;
    const subject = shortSubject(m.subject ?? '');
    if (m.type === 'handoff' || m.type === 'question') {
      const { answered, end, closeBy } = endOf(m, to, mail);
      if (end != null && end < from) continue;
      const back = m.answer ?? m.later; // the card tells the request's whole life, an answer after the window too
      const w = work.get(m);
      requests.push({ id: keyOf(m), from: m.from, to: m.to, kind: m.type, at: m.at, subject, end, sid: m.sid, work: w.work.id, workName: w.work.name, step: w.step,
        ...(m.body ? { body: m.body } : {}), ...(back ? { reply: { from: back.from, at: back.at, ...(back.body ? { excerpt: back.body } : {}) } } : {}),
        label: `${m.type === 'question' ? '? ' : ''}${w.work.name}`,
        ...(answered ? { closeBy: m.superseded ? 'superseded' : answered.type === 'reply' ? 'reply' : 'status' } : closeBy ? { closeBy } : end != null ? { expired: true } : {}),
        ...(live ? { stage: stageOf(m, { mail, roster, now: to }) } : {}) });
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
  // the works the bars belong to, each step told (a step outside the window too: it has a number, not a bar)
  const works = {}; const workBy = new Map([...work.values()].map((x) => [x.work.id, x.work]));
  for (const q of requests) {
    const w = workBy.get(q.work);
    if (works[w.id]) continue;
    const steps = w.steps.map(({ m, step }) => {
      const { answered, end, closeBy } = endOf(m, to, mail);
      return { id: keyOf(m), step, from: m.from, to: m.to, kind: m.type, at: m.at, subject: workName(shortSubject(m.subject ?? '')), end, ...(end != null && !answered && !closeBy ? { expired: true } : {}) };
    });
    const done = steps.every((x) => x.end != null);
    works[w.id] = { id: w.id, name: w.name, from: steps[0].from, at: steps[0].at, end: done ? Math.max(...steps.map((x) => x.end)) : null, steps,
      to: steps.filter((x) => x.step === 1).length, project: projectOf(w.steps[0].m.subject) };
  }
  const workers = rows.flatMap(row => (row.session.workerBlocks ?? []).filter(worker => worker.at <= to && worker.end >= from)
    .map(worker => ({ ...worker, bot: row.name, active: live && worker.active, end: Math.min(to, worker.end) })));
  return {
    window: { from, to, live },
    ...(workers.length ? { workers } : {}),
    rows: rows.map((r) => {
      const count = live ? workerCount(r.session) : 0;
      const line = botNow(r.session, mail, to, !live || r.session.status !== 'running', (n) => { const b = rows.find((x) => x.name === n); return b && b.team === r.team ? b.label : n; });
      return { ...r, ...(count ? { workerCount: count } : {}), line: count && line?.kind !== 'running' ? workerLine(count) : line,
        reports: (got.get(r.name) ?? 0) >= REPORTS_MIN ? got.get(r.name) : 0 };
    }),
    requests, dots, external: [...external].sort(compare), works,
  };
}

const ask = (m) => m.type === 'handoff' || m.type === 'question';

export const LIKELY_DONE_MS = 30 * 60e3; // a receiver quiet this long after its turn, with no reply: "Likely done"
const CHAIN_MAX = 6; // handoffs followed down a chain
const WAIT_MAX = 40; // a Waiting note's start in a stage's label
const closedItem = (i) => i?.status === 'done' || i?.status === 'canceled';
/** The requests `m`'s receiver sent while handling it (`via`): in its turn, or in the turn a reply to one of those
 *  started (a question answered, then a handoff), oldest first. `ids`: those turns (m's and its asks'). Pure.
 *  ponytail: a scan of `mail` per call; the request-level callers are few (open ones, closed items) */
function sentFor(m, mail) {
  const ids = new Set(m.id ? [m.id] : []);
  const mine = m.id ? mail.filter((k) => ask(k) && k.from === m.to && k.via && k.at >= m.at).sort((a, b) => a.at - b.at) : [];
  const kids = [];
  for (const k of mine) if (ids.has(k.via)) { kids.push(k); if (k.id) ids.add(k.id); } // send order: a turn comes before what it sends
  return { kids, ids };
}
/** When request `m` closed as of `to`: its answer, else its receiver's item marked Done or Canceled (`closeBy`
 *  'item') unless a handoff down its chain is still open (the chain comes first), else 24 h unanswered (expired);
 *  `end` null while open. */
function endOf(m, to, mail = [], depth = 0) {
  const answered = m.answer && m.answer.at <= to ? m.answer : null;
  if (answered) return { answered, end: answered.at };
  if (closedItem(m.item) && m.item.closedAt != null && m.item.closedAt <= to
    && !(depth < CHAIN_MAX && sentFor(m, mail).kids.some((k) => endOf(k, to, mail, depth + 1).end == null))) return { end: m.item.closedAt, closeBy: 'item' };
  const expires = m.at + PENDING_MS;
  return { end: expires < to ? expires : null };
}

/**
 * Where an open request stands now (pure), the first rule that holds:
 * 1. closed (answered, its item Done or Canceled, or expired): 'done';
 * 2. its receiver handed it on while handling it (`via`, the chain): where the newest open handoff down the chain
 *    stands (`via`: who passed it there). A chain whose handoffs all closed falls to 3 and 4;
 * 3. the receiver's own item its turn made or touched (`item`, see server/team.js withItems): In progress or Planned
 *    'working', Waiting 'waiting-bot' (its note), Needs you 'waiting-owner';
 * 4. the receiver's turn (orca.js BotMail.mailOut): 'unread' (it arrived, no answer from the agent yet), 'working'
 *    (its turn runs, or it quieted less than LIKELY_DONE_MS ago: "quiet 12m"), 'likely-done' (quiet that long, no reply).
 * @returns {{ kind, bot, label, since, source: 'reply'|'chain'|'item'|'session', via?, basis?, item? }} basis: under
 *   a chain, what the last step's stage came from; item: the evidence { number, title, status }
 */
export function stageOf(m, { mail, roster, now }, depth = 0) {
  const { end, closeBy } = endOf(m, now, mail);
  if (end != null) return { kind: 'done', bot: m.to, label: S.stage.done, since: end, source: closeBy === 'item' ? 'item' : 'reply', ...(closeBy === 'item' ? { item: brief(m.item) } : {}) };
  const { kids, ids } = sentFor(m, mail);
  const next = depth < CHAIN_MAX ? kids.filter((k) => endOf(k, now, mail).end == null).at(-1) : null; // the newest open one
  if (next) {
    const s = stageOf(next, { mail, roster, now }, depth + 1);
    return { ...s, source: 'chain', via: s.source === 'chain' ? s.via : next.from, basis: s.source === 'chain' ? s.basis : s.source };
  }
  const i = m.item;
  const byItem = i?.status === 'working' || i?.status === 'planned' ? ['working', S.stage.working]
    : i?.status === 'waiting' ? ['waiting-bot', i.wait ? S.stage.waitingOn(cut(i.wait.replace(/\s+/g, ' ').trim(), WAIT_MAX)) : S.stage.waiting]
      : i?.status === 'needs_you' ? ['waiting-owner', S.stage.owner] : null;
  if (byItem) return { kind: byItem[0], bot: m.to, label: byItem[1], since: i.activityAt || m.at, source: 'item', item: brief(i) };
  const r = roster.get(m.to);
  const running = r?.status === 'running' || !!r?.waiting;
  // its turns: its own, then each a reply to what it sent for it started (a question answered: it works on)
  const back = mail.filter((x) => x.type === 'reply' && x.to === m.to && ids.has(x.requestId) && x.requestId !== m.id && x.start != null);
  const t = back.length ? back.reduce((a, b) => (b.start > a.start ? b : a)) : m;
  if (t === m && m.start != null && m.worked == null && m.ended == null) return { kind: 'unread', bot: m.to, label: S.stage.unread, since: m.at, source: 'session' };
  const current = t.start == null || t.ended == null; // its turn, or (queued mid-turn: no turn of its own) the run's
  if (current && running) return { kind: 'working', bot: m.to, label: S.stage.working, since: t.start ?? m.at, source: 'session' };
  const quiet = Math.max(m.at, t.start == null ? r?.end ?? r?.lastWrite ?? m.at : t.worked ?? t.ended ?? t.start);
  const long = now - quiet >= LIKELY_DONE_MS;
  return { kind: long ? 'likely-done' : 'working', bot: m.to, label: long ? S.stage.likely(ago(now - quiet)) : S.stage.quiet(ago(Math.max(0, now - quiet))), since: quiet, source: 'session' };
}
const brief = (i) => ({ number: i.number, title: i.title, status: i.status });
const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const SAME_MS = 60e3; // one sender's requests this close to different bots are one step (sent at once)
const RE = /^(re:\s*)+/i; const bare = (s = '') => s.replace(RE, '').trim(); // a subject without its "Re:"
const CAST_MS = 2 * 60e3; // one sender's same subject to several bots this close (from the first) is one work, one step
/** A work's name: its first request's subject cleaned (lane-layout.js cleanTitle: no "Re:", "[project]", owner/repo). */
export const workName = cleanTitle;
/** The project a subject names: its "[project]" tag after "Re:", else the repo of an owner/repo#N in it; null: none. */
export const projectOf = (subject = '') => /^(?:re:\s*)*\[([^\]]+)\]/i.exec(subject)?.[1] ?? /[\w.-]+\/([\w.-]+)#\d/.exec(subject)?.[1] ?? null;
/**
 * Requests grouped into works (pure). A request joins: the work of the request it was sent while handling (`via`,
 * from the sender's own log; a reply joins its request by pairing already), unless the two already carry different
 * "[project] #N"; any request with the same "[project] #N" after "Re:"; a "Re: <subject>" request with no such turn:
 * the newest earlier request its sender got with that subject (from its receiver first); then a broadcast: one sender's request with
 * the same cleaned subject to another bot within 2 minutes of the first; else it is a work of its own. Never by a
 * similar subject.
 * @returns {Map<object, { step: number, work: { id, name, steps: { m, step }[] } }>} per request message; id: the
 *   first request's id (the same in every window), steps numbered by send time, a sender's requests to several bots
 *   at once (within a minute, or a broadcast's 2) sharing one number
 */
export function worksOf(mail) {
  const reqs = mail.filter(ask).sort((a, b) => a.at - b.at || compare(keyOf(a), keyOf(b)));
  const byId = new Map(reqs.filter((m) => m.id).map((m) => [m.id, m]));
  const up = new Map(); const tagsOf = new Map(); // a group's root -> the "[project] #N" keys in it
  const root = (m) => { while (up.has(m)) m = up.get(m); return m; };
  const join = (a, b) => {
    const [x, y] = [root(a), root(b)].sort((p, q) => p.at - q.at || compare(keyOf(p), keyOf(q)));
    if (x === y) return;
    up.set(y, x); tagsOf.set(x, new Set([...(tagsOf.get(x) ?? []), ...(tagsOf.get(y) ?? [])]));
  };
  const tags = new Map();
  for (const m of reqs) {
    const t = topic({ subject: bare(m.subject) });
    if (!t) continue;
    tagsOf.set(m, new Set([t]));
    if (tags.has(t)) join(m, tags.get(t)); else tags.set(t, m);
  }
  // sent while handling: joins, unless both sides already carry a different "#N" (a bot wrapping up #149 and, in
  // the same turn, starting #150 starts a second work)
  const clash = (a, b) => { const x = tagsOf.get(root(a)); const y = tagsOf.get(root(b)); return x?.size && y?.size && ![...x].some((t) => y.has(t)); };
  for (const m of reqs) { const p = m.via && byId.get(m.via); if (p && !clash(m, p)) join(m, p); }
  // then a "Re:" request with no turn to go by: it answers what its sender got, so it joins the newest earlier request
  // to its sender whose subject is the same once "Re:" goes (exact, never similar), the one from its receiver first
  for (const m of reqs) {
    if (!RE.test(m.subject ?? '') || (m.via && byId.has(m.via))) continue;
    const s = bare(m.subject); const got = reqs.filter((q) => q.at < m.at && q.to === m.from && bare(q.subject) === s);
    const p = got.findLast((q) => q.from === m.to) ?? got.at(-1);
    if (p && !clash(m, p)) join(m, p);
  }
  // then a broadcast: one sender's same cleaned subject to other bots within CAST_MS of the first is that one's work
  const casts = new Map(); // sender + name -> { m: the first, to: its receivers }
  for (const m of reqs) {
    const name = cleanTitle(m.subject ?? ''); if (!name) continue;
    const k = `${m.from}\u0000${name}`; const c = casts.get(k);
    if (c && m.at - c.m.at <= CAST_MS && !c.to.has(m.to)) { c.to.add(m.to); if (!clash(m, c.m)) join(m, c.m); } else casts.set(k, { m, to: new Set([m.to]) });
  }
  const out = new Map(); const works = new Map();
  for (const m of reqs) {
    const r = root(m);
    let w = works.get(r);
    if (!w) { w = { id: keyOf(r), name: workName(r.subject), steps: [], group: null, n: 0 }; works.set(r, w); }
    const g = w.group;
    const near = g && m.at - g.at <= (cleanTitle(m.subject ?? '') === g.name ? CAST_MS : SAME_MS);
    if (!(near && m.from === g.from && !g.to.has(m.to))) { w.n += 1; w.group = { from: m.from, at: m.at, name: cleanTitle(m.subject ?? ''), to: new Set() }; }
    w.group.to.add(m.to);
    w.steps.push({ m, step: w.n });
    out.set(m, { step: w.n, work: w });
  }
  for (const w of works.values()) { delete w.group; delete w.n; }
  return out;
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
  const expired = !r && q.closeBy !== 'item' && now - q.at > PENDING_MS;
  const state = r || expired || q.closeBy === 'item' ? 'done' : q.kind === 'question' ? 'waiting' : busy ? 'working' : 'answer';
  const edge = (t) => (t < from ? 'before' : t > to ? 'after' : null);
  return {
    state, expired, pulse: live && state === 'working', age: state === 'done' ? null : ago(Math.max(0, now - q.at)),
    sent: { at: q.at, edge: edge(q.at) },
    back: r ? { at: r.at, took: r.at - q.at < 60e3 ? '<1m' : ago(r.at - q.at), edge: edge(r.at), from: r.from, excerpt: r.excerpt ?? null } : null,
  };
}
