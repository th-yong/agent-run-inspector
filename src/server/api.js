// JSON API for the session views. Plug into startServer({ handler }).
// Sessions and spans are addressed by opaque ids only; no response carries a record-file path.
import { computeTotals } from '../model/totals.js';
import { createSystemSampler } from './system.js';
import { createRedactor } from '../model/redact.js';
import { createDetailRoutes } from './api-detail.js';
import { createLiveHub } from '../live/sse.js';
import { createGroupStore } from '../groups.js';
import { addHost, candidates as hostCandidates, dismiss as dismissHost } from '../hosts/add.js';
import { orcaTargets, parseDest, sshAliases } from '../hosts/target.js';
import { homeItems, itemsByNumber, itemsForDispatches } from '../orca-items.js';
import { MAX_OPEN } from '../index/index.js';
import { fitTeam, sentVia, teamLanes, teamSummary, withItems, withVia } from './team.js';
import { PENDING_MS, W_MS } from '../../web/bot-calls.js';
import { teamWorkers } from '../team-workers.js';
import { MSG } from '../strings.js';

const MAX_GROUPS_BODY = 256 * 1024;
const MAX_HOSTS_BODY = 1024;

function readJson(req, max) {
  return new Promise((resolve) => {
    let n = 0;
    const chunks = [];
    req.on('data', (c) => {
      n += c.length;
      if (n > max) { resolve(null); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { resolve(null); }
    });
    req.on('error', () => resolve(null));
  });
}

const json = (res, status, body) => {
  const data = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(data));
  res.end(data);
  return true;
};
const fail = (res, status, error) => json(res, status, { error });

/**
 * The menu bar's view of one opened session: per agent its name, status, tool-call count and the tool
 * it is in now. Names only; no task, command or message text.
 */
export function briefAgents(spans) {
  const agents = new Map();
  for (const s of spans) {
    if (s.kind === 'agent') agents.set(s.id, { id: s.id, parentId: s.parentId ?? null, name: s.name, role: s.role, depth: s.depth ?? 0, status: s.status, start: s.start, end: s.end, model: s.model ?? null, calls: 0, errors: 0, now: null, nowStart: 0 });
  }
  for (const s of spans) {
    const a = s.kind === 'tool' ? agents.get(s.parentId) : null;
    if (!a) continue;
    a.calls += 1;
    if (s.status === 'error') a.errors += 1;
    if (s.status === 'running' && s.start >= a.nowStart) { a.now = s.name; a.nowStart = s.start; }
  }
  return [...agents.values()].sort((x, y) => x.depth - y.depth || x.start - y.start);
}

const TODAY_MAX = 8; // finished sessions Home shows from earlier today
const MAIL_MAX = 300; // bot-to-bot messages per bot session Home gets (the newest)
const TEAM_OPEN_MAX = 8;
const TEAM_MAX_AGE_MS = 30e3; // GET /api/team: at most this old
const TEAM_MIN_AGE_MS = 15e3; // ...and not computed again sooner, however often a log file changes (each is a Home-sized read)
const OPEN_HEADROOM = 2; // leave room for session detail requests between Home polls
const WINDOW_OPEN_MAX = 24; // runs a past Team window opens at most, the newest written in or after it first (room: below)
const WINDOW_MAX_MS = 6 * 60 * 60e3; // the longest window /api/team?from=&to= answers

/** A session's newest calls for Home's event stream: what each was, who made it, when. */
export function recentCalls(spans, max = 12) {
  const names = new Map(spans.filter((s) => s.kind === 'agent').map((s) => [s.id, s.name]));
  return spans.filter((s) => (s.kind === 'llm' || s.kind === 'tool') && names.has(s.parentId))
    .sort((a, b) => b.start - a.start).slice(0, max)
    .map((s) => ({ id: s.id, kind: s.kind, name: s.name, agentId: s.parentId, agent: names.get(s.parentId), status: s.status, start: s.start, end: s.end ?? null,
      ...(s.model ? { model: s.model } : {}), ...(s.toolCategory ? { toolCategory: s.toolCategory } : {}), ...(s.toolBrand ? { toolBrand: s.toolBrand } : {}),
      ...(typeof s.command === 'string' ? { command: s.command.slice(0, 160) } : {}) }));
}

/**
 * Orca work items for one opened run: Orca's own events plus "worker started / finished" from the
 * worker cards (the same ids link them), oldest first per item, newest item first.
 */
export async function runActivity(spans, env) {
  const workers = spans.filter((s) => s.kind === 'agent' && Array.isArray(s.orcaIds));
  const byId = new Map();
  for (const w of workers) for (const id of w.orcaIds) byId.set(id, w);
  const items = await itemsForDispatches([...byId.keys()], env);
  return items.map((i) => {
    const mine = [...new Set(i.dispatches.map((d) => byId.get(d)).filter(Boolean))];
    const own = mine.flatMap((w) => [
      { at: w.start, kind: 'worker-start', agentId: w.id, agent: w.name, ...(w.task ? { task: w.task } : {}) },
      ...(w.end ? [{ at: w.end, kind: 'worker-end', agentId: w.id, agent: w.name, status: w.status }] : []),
    ]);
    return { ...i, agents: mine.map((w) => w.id), events: [...i.events, ...own].sort((a, b) => a.at - b.at) };
  }).sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Home's lanes: each run's work items, brief (no events), from one sqlite3 call for all of them. A run gets the items
 * its Orca workers did (`agents`: their ids); a bot's newest run on Home also gets the bot's own items, open or
 * finished in the last day, done in its chat (`agents` empty). `runs`: [{ s: session, spans }].
 */
export async function itemsForHome(runs, env, now = Date.now()) {
  const workers = (spans) => spans.filter((x) => x.kind === 'agent' && Array.isArray(x.orcaIds));
  const newest = new Map(); // bot folder -> its newest run here (a remote host's bot: not on this Mac's board)
  for (const { s } of runs) if (s.bot && !s.host && !s.routine && !(newest.get(s.bot)?.lastWrite >= s.lastWrite)) newest.set(s.bot, s);
  const dispatches = runs.flatMap(({ spans }) => workers(spans).flatMap((w) => w.orcaIds));
  if (!newest.size && !dispatches.length) return runs.map(() => []); // no bots, no Orca workers: no sqlite3 call
  const { owned, linked } = await homeItems({ bots: [...newest.keys()], dispatches, now, env });
  const brief = (i, agents) => ({ uid: i.uid, number: i.number, title: i.title, status: i.status, prs: i.prs, agents, activityAt: i.activityAt, ...(i.closedAt ? { closedAt: i.closedAt } : {}) });
  return runs.map(({ s, spans }) => {
    const by = new Map();
    for (const w of workers(spans)) for (const id of w.orcaIds) by.set(id, w.id);
    const out = new Map();
    for (const i of linked) {
      const agents = [...new Set(i.dispatches.map((d) => by.get(d)).filter(Boolean))];
      if (agents.length) out.set(i.uid, brief(i, agents));
    }
    if (newest.get(s.bot) === s) for (const i of owned.get(s.bot) ?? []) if (!out.has(i.uid)) out.set(i.uid, brief(i, []));
    return [...out.values()];
  });
}

/**
 * A bot whose turn ended while its work items are still in progress on Orca's board waits on them (a
 * measurement, a worker's ask): it moves from today's finished runs to the live flow, with `waiting` = how
 * many. Only the newest run per bot (`past` is newest first).
 * ponytail: only today's runs are looked at; a bot idle since before midnight stays out.
 */
/**
 * A reply sits in the requester's session, which may not be on Home (it was last written yesterday): requests on
 * Home get `answer: { from, at, body? }` from `more` (other sessions' mail lists). Pure; returns new sessions.
 * `key`: the field set (a past Team window puts answers that came after it in `later`, leaving `answer` as it stood).
 */
export function withAnswers(shown, more, key = 'answer') {
  const brief = ({ from, at, body }) => ({ from, at, ...(body ? { body } : {}) }); // body: the Team card's reply excerpt
  const replies = new Map();
  const backs = []; // a status "Re: <a request's subject>" from its receiver to its sender answers it too (it has no requestId)
  for (const mail of more) for (const r of mail ?? []) {
    if (r.type === 'reply' && r.requestId && !replies.has(r.requestId)) replies.set(r.requestId, brief(r));
    if (r.type === 'status' && r.to && r.subject?.startsWith('Re: ')) backs.push(r);
  }
  if (!replies.size && !backs.length) return shown;
  const answer = (s, m) => {
    if (m.answer || m[key] || m.type === 'reply' || m.type === 'status') return null;
    const a = m.id && replies.get(m.id);
    if (a) return a;
    const i = backs.findIndex((b) => b.from === (s.botName ?? s.bot) && b.to === m.from && b.at > m.at && b.subject === `Re: ${m.subject}`);
    return i < 0 ? null : brief(backs.splice(i, 1)[0]); // one status answers one request
  };
  return shown.map((s) => (s.mail ? { ...s, mail: s.mail.map((m) => { const a = answer(s, m); return a ? { ...m, [key]: a } : m; }) } : s));
}

/** The bots that sent requests on Home no reply on Home answers, each with its oldest such request's time. */
export function unanswered(shown) {
  const on = new Set(shown.flatMap((s) => (s.mail ?? []).filter((m) => m.type === 'reply').map((m) => m.requestId)));
  const from = new Map();
  for (const s of shown) for (const m of s.mail ?? []) {
    if ((m.type === 'handoff' || m.type === 'question') && m.id && !on.has(m.id)) from.set(m.from, Math.min(from.get(m.from) ?? Infinity, m.at ?? 0));
  }
  return from;
}

/** A bot run as sentVia reads it. */
const runOf = (o) => ({ name: o.summary.botName ?? o.summary.bot, mail: o.mail, sent: o.sent });

export function withWaitingBots(live, past) {
  const seen = new Set(live.map((s) => s.bot).filter(Boolean));
  const waiting = []; const today = [];
  for (const s of past) {
    const n = s.bot && !seen.has(s.bot) ? (s.items ?? []).filter((i) => i.status === 'working' && i.agents?.length).length : 0; // its workers' items; the bot's own (in chat) wait on nothing
    if (s.bot) seen.add(s.bot);
    if (n) waiting.push({ ...s, waiting: n }); else today.push(s);
  }
  return { sessions: [...live, ...waiting], today };
}

/**
 * @param {{ index: { list(): object[], open(id: string): object },
 *   roots: { claude?: {path:string, origin?:string}[], codex?: {path:string, origin?:string}[] } }} opts
 * @returns {(req, res) => Promise<boolean>}
 */
export function createApiHandler({ index, roots = {}, meta = { version: null, latest: null }, redactor = createRedactor(), groups = createGroupStore(), hosts = null, env = process.env, pingMs, live = createLiveHub({ index, redactor, pingMs }), system = createSystemSampler() }) {
  // Every response is serialized here, so redaction cannot be skipped by a route.
  const send = (res, status, kind, body) => json(res, status, redactor.apply(kind, body));
  const detail = createDetailRoutes({ index, redactor, send });
  const rootsBody = () => ({
    roots: [
      ...(roots.claude ?? []).filter((r) => !r.host).map((r) => ({ source: 'claude-code', path: r.path, origin: r.origin ?? 'default' })), // a host's mirror is not a folder of this Mac
      ...(roots.codex ?? []).filter((r) => !r.host).map((r) => ({ source: 'codex', path: r.path, origin: r.origin ?? 'default' })), // a host's mirror is not a folder of this Mac
    ],
  });

  const openSession = (id, open = index.open) => {
    try { return open(id); } catch (err) {
      if (err?.code !== 'ARI_UNKNOWN_SESSION') throw err;
    }
    index.list(); // the id may be newer than the last listing
    try { return open(id); } catch (e) {
      if (e?.code === 'ARI_UNKNOWN_SESSION') return null;
      throw e;
    }
  };
  // Home's and Team's polls read only this of a run: kept per run until its files change (index.view), so runs that
  // did not change are not parsed again however many a poll uses
  const project = ({ spans, mail, sent }) => ({
    agents: briefAgents(spans), recent: recentCalls(spans), mail, sent,
    workers: spans.filter((x) => x.kind === 'agent' && Array.isArray(x.orcaIds)), // itemsForHome's
    tasks: new Map(spans.filter((x) => x.kind === 'agent' && typeof x.task === 'string' && x.task).map((x) => [x.id, x.task.slice(0, 300)])),
  });
  // an index with no view() (a test's): the projection of each open
  const view = index.view ?? ((id, p) => { const o = index.open(id); return { ...p(o), summary: o.summary }; });
  const viewSession = (id) => openSession(id, (x) => view(x, project));

  // GET /api/live: running sessions with their agents (menu bar); `today`: Home's Work view; `team`: its Team view too
  const addWorkers = teamWorkers(index, env);
  async function liveBody({ withToday = false, withTeam = false } = {}) {
    const all = index.list(); // one scan per request: the list re-reads every log folder
    const sessions = all.filter((x) => x.status === 'running')
      .map((x) => { const o = viewSession(x.id); return o && { ...o.summary, agents: o.agents, recent: o.recent }; })
      .filter(Boolean)
      .sort((a, b) => b.lastWrite - a.lastWrite);
    if (!withToday) return { sessions };
    // Home also shows what ran earlier today (finished; Orca's scheduled runs left out), newest first
    const midnight = new Date().setHours(0, 0, 0, 0);
    const today = all.filter((x) => x.status !== 'running' && !x.routine && (x.end ?? x.lastWrite) >= midnight)
      .sort((a, b) => (b.end ?? b.lastWrite) - (a.end ?? a.lastWrite)).slice(0, TODAY_MAX)
      .map((x) => { const o = viewSession(x.id); return o && { ...o.summary, agents: o.agents, recent: o.recent }; })
      .filter(Boolean);
    // ...with, for its hover cards, each agent's task, and between a bot and its workers the Orca work
    // items they did (the menu bar does without both)
    const runs = [...sessions, ...today].map((s) => { const o = viewSession(s.id); return { s, o, spans: o?.workers ?? [] }; });
    const itemLists = await itemsForHome(runs, env); // one sqlite3 call for the whole page
    // a message's body (up to 200 chars) is for the Team view's cards only: the menu bar and Work go without it
    const bare = (mail) => (withTeam ? mail : mail.map(({ body: _, items: __, ...m }) => m)); // items: the Team view's (withItems)
    const home = runs.map(({ s, o }, n) => {
      const items = itemLists[n];
      const mail = s.bot ? bare((o?.mail ?? []).slice(-MAIL_MAX)) : []; // bot-to-bot messages this bot received
      const tasks = o?.tasks ?? new Map();
      return { ...s, agents: s.agents.map((a) => (tasks.has(a.id) ? { ...a, task: tasks.get(a.id) } : a)), ...(items.length ? { items } : {}), ...(mail.length ? { mail } : {}) };
    });
    const liveHome = home.slice(0, sessions.length);
    const todayHome = home.slice(sessions.length);
    // a request's reply sits in its sender's session: when that one is not on Home, its newest other (not a
    // scheduled) session has it. ponytail: one session per sender; an older one, or a bot renamed since, is missed
    const shown = [...liveHome, ...todayHome];
    const ids = new Set(shown.map((s) => s.id));
    const ask = unanswered(shown);
    const newest = new Map();
    for (const x of ask.size ? all : []) {
      if (!x.bot || x.routine || ids.has(x.id) || !ask.has(x.botName) || (x.end ?? x.lastWrite) < ask.get(x.botName)) continue;
      if (!(newest.get(x.botName)?.lastWrite >= x.lastWrite)) newest.set(x.botName, x);
    }
    const replySessions = new Map([...newest.values()].map(x => [x.id, viewSession(x.id)]));
    const more = [...replySessions.values()].map(o => o?.mail && bare(o.mail).map((m) => ({ ...m, to: o.summary.botName ?? o.summary.bot }))); // `to`: whose session
    const body = withWaitingBots(withAnswers(liveHome, more), withAnswers(todayHome, more));
    if (withTeam) {
      // Team needs the whole roster for stable positions and idle peers, not just Work's eight lanes.
      // Open only recent runs, capped by both Team's allowance and the space left after Work/reply lookups.
      const roster = new Map();
      for (const s of all) if (s.bot && !s.routine) {
        const key = `${s.host ?? ''}\u0000${s.bot}`;
        if (!roster.has(key) || roster.get(key).lastWrite < s.lastWrite) roster.set(key, s);
      }
      const known = new Map([...body.sessions, ...body.today].map(s => [s.id, s]));
      const alreadyOpened = new Set([...ids, ...replySessions.keys()]);
      const opened = [...runs.map((r) => r.o), ...replySessions.values()].filter(Boolean);
      let remaining = Math.min(TEAM_OPEN_MAX, Math.max(0, MAX_OPEN - alreadyOpened.size - OPEN_HEADROOM));
      const cutoff = Date.now() - 24 * 60 * 60e3;
      // Stable priority keeps an unchanged poll on the same cached sessions even if directory order changes.
      const byPriority = (a, b) => b.lastWrite - a.lastWrite || a.id.localeCompare(b.id);
      body.bots = [...roster.values()].sort(byPriority).map(s => {
        if (known.has(s.id)) return known.get(s.id);
        if (s.lastWrite < cutoff && s.status !== 'running') return s;
        let o = replySessions.get(s.id);
        if (!replySessions.has(s.id)) {
          if (!remaining) return s; // retain roster metadata; this poll has no budget for its mail
          remaining -= 1;
          o = viewSession(s.id);
        }
        if (o) opened.push(o);
        return o ? { ...o.summary, agents: o.agents, mail: (o.mail ?? []).slice(-MAIL_MAX) } : s;
      });
      // what each request was sent while handling, from the senders' own logs: only ids leave the server
      const via = sentVia([...new Set(opened)].map(runOf));
      for (const k of ['sessions', 'today', 'bots']) body[k] = withVia(body[k], via);
      // each open request's item (its stage): the numbers its receiver's turn printed, read from Orca's board at once
      const recent = Date.now() - PENDING_MS;
      const asked = ['sessions', 'today', 'bots'].flatMap((k) => body[k]).filter((x) => x.bot && !x.host);
      const numbers = asked.flatMap((x) => (x.mail ?? []).filter((m) => m.items && m.at >= recent).flatMap((m) => m.items));
      const byNumber = await itemsByNumber(numbers, [...new Set(asked.map((x) => x.bot))], { env });
      for (const k of ['sessions', 'today', 'bots']) body[k] = withItems(body[k], byNumber);
      const now = Date.now();
      body.bots = await addWorkers(body.bots, now - W_MS, now, true);
      const byId = new Map(body.bots.map(bot => [bot.id, bot]));
      for (const key of ['sessions', 'today']) body[key] = body[key].map(session => byId.get(session.id) ?? session);
    }
    return body;
  }

  // GET /api/team (the Orca plugin): computed again only after a log file changed (the watcher's batch, see onBatch)
  // or TEAM_MAX_AGE_MS passed (the clock moves "9m ago", the last hour and pending; work items are not watched)
  let teamCache = null; let teamDirty = true;
  async function teamBody() {
    const now = Date.now();
    if (!teamCache || now - teamCache.at >= TEAM_MAX_AGE_MS || (teamDirty && now - teamCache.at >= TEAM_MIN_AGE_MS)) {
      teamDirty = false;
      const body = redactor.apply('live', await liveBody({ withToday: true, withTeam: true })); // the line quotes subjects and titles
      teamCache = { at: now, body: teamSummary(body, { version: meta.version, now }) };
    }
    return teamCache.body;
  }
  /**
   * GET /api/team?from=&to= (the Team view's earlier hours, the plugin's): that window's swimlanes, read from only the
   * bot runs written since its start that began before its end (by the listing's times: older files are never
   * opened), their mail cut to what the window can show. Not cached: a person turning a page asks for it once.
   */
  async function teamWindow(from, to) {
    const list = index.list();
    const all = list.filter((x) => x.bot && !x.routine);
    // ...and only what the session cache has room for beside Home's live set (running, earlier today, Team's), so
    // turning pages never pushes out the sessions the next Home or /api/team poll reads. Runs in that set are free.
    const running = list.filter((x) => x.status === 'running').length;
    let room = Math.max(0, Math.min(WINDOW_OPEN_MAX, MAX_OPEN - OPEN_HEADROOM - running - TODAY_MAX - TEAM_OPEN_MAX));
    // ponytail: a run last written before `from` is not opened, so a request still open in the window whose
    // receiver's run had already stopped has no bar there (its bot keeps its row); opening every run of the 24 h
    // before `from` to find those would cost far more than the window
    const open = all.filter((x) => x.lastWrite >= from && (x.start ?? 0) <= to)
      .sort((a, b) => b.lastWrite - a.lastWrite || a.id.localeCompare(b.id))
      .filter((x) => x.status === 'running' || (room > 0 && room--))
      .map((x) => viewSession(x.id)).filter(Boolean);
    // a request's card tells its whole life: an answer that came after the window is `later` (the bars and lines
    // still read the window as it stood). ponytail: only from the runs opened here
    const after = open.map((o) => (o.mail ?? []).filter((m) => m.at > to).map((m) => ({ ...m, to: o.summary.botName ?? o.summary.bot })));
    const cut = withVia(withAnswers(open.map((o) => ({ ...o.summary, mail: (o.mail ?? []).filter((m) => m.at >= from - PENDING_MS && m.at <= to) })), after, 'later'), sentVia(open.map(runOf)));
    const ids = new Set(cut.map((s) => s.id));
    const roster = [...cut, ...all.filter((x) => !ids.has(x.id))]; // every bot keeps its row
    const body = redactor.apply('live', { sessions: await addWorkers(roster, from, to, false) });
    const lanes = teamLanes(body.sessions, Date.now(), { from, to });
    if (redactor.mode() === 'strict') for (const r of lanes.rows) if (r.line && r.line.kind !== 'running' && r.line.kind !== 'idle') r.line = { ...r.line, text: MSG.hidden };
    const starts = all.map((x) => x.start || x.lastWrite).filter((t) => Number.isFinite(t) && t > 0);
    return fitTeam({ version: meta.version, at: Date.now(), lanes, first: starts.length ? Math.min(...starts) : null });
  }
  const onBatch = (events) => { teamDirty = true; return live.onBatch(events); };

  async function handler(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const { pathname } = url;
    if (detail.matches(pathname)) return detail.handle(req, res, url);
    if (pathname === '/api/meta' && req.method === 'GET') return send(res, 200, 'meta', { version: meta.version, latest: meta.latest });
    if (pathname === '/api/groups') { // the user's session groups (groups.json)
      if (req.method === 'GET') return send(res, 200, 'raw', groups.get());
      if (req.method !== 'PUT') { res.setHeader('Allow', 'GET, PUT'); return fail(res, 405, 'method_not_allowed'); }
      if (req.headers.origin === undefined) return fail(res, 403, 'forbidden'); // a browser always sends Origin on PUT
      const saved = groups.set(await readJson(req, MAX_GROUPS_BODY));
      return saved ? send(res, 200, 'raw', saved) : fail(res, 400, 'bad_request');
    }
    if (pathname === '/api/hosts' || pathname === '/api/hosts/dismiss') { // remote computers (hosts.json) and Orca's offers
      if (!hosts) return fail(res, 404, 'not_found');
      if (pathname === '/api/hosts' && req.method === 'GET') {
        // suggestions for the add field: ~/.ssh/config aliases and Orca targets by name
        const suggest = [...new Set([...orcaTargets(env).map((t) => t.label), ...sshAliases(env)])];
        return send(res, 200, 'hosts', { hosts: hosts.list(), candidates: hostCandidates(env), suggest });
      }
      if (req.method !== 'POST') { res.setHeader('Allow', pathname === '/api/hosts' ? 'GET, POST' : 'POST'); return fail(res, 405, 'method_not_allowed'); }
      if (req.headers.origin === undefined) return fail(res, 403, 'forbidden'); // a browser always sends Origin on POST
      const body = await readJson(req, MAX_HOSTS_BODY);
      const id = body?.candidate;
      const dest = body?.dest;
      let r;
      if (pathname === '/api/hosts' && typeof dest === 'string' && id === undefined) {
        // typed in the app: an Orca target's name, an ssh alias or user@host[:port], checked like the CLI's
        const n = dest.trim();
        if (!n || n.length > 300 || !(orcaTargets(env).some((t) => t.label.toLowerCase() === n.toLowerCase()) || parseDest(n))) return fail(res, 400, 'bad_request');
        r = await addHost(n, { env });
      } else {
        // a banner offer: only an id this server offered; host, user and port come from Orca's file
        if (typeof id !== 'string' || !hostCandidates(env).some((c) => c.id === id)) return fail(res, 400, 'bad_request');
        if (pathname === '/api/hosts/dismiss') { dismissHost(id, env); return send(res, 200, 'raw', { ok: true }); }
        r = await addHost(id, { env, orcaOnly: true });
      }
      if (r.ok) hosts.refresh();
      return send(res, 200, 'hostAdd', r.ok ? { ok: true, name: r.name } : { ok: false, kind: r.kind, ...(r.where ? { where: r.where, cmd: r.cmd } : {}), ...(r.same ? { name: r.same } : r.name ? { name: r.name } : {}) });
    }
    if (pathname === '/api/system' && req.method === 'GET') return send(res, 200, 'system', await system(Number(url.searchParams.get('since')) || 0)); // Home: this machine's load
    if (pathname === '/api/live' && req.method === 'GET') return send(res, 200, 'live', await liveBody({ withToday: url.searchParams.get('today') === '1', withTeam: url.searchParams.get('team') === '1' }));
    if (pathname === '/api/team' && req.method === 'GET') {
      if (!url.searchParams.has('from') && !url.searchParams.has('to')) return send(res, 200, 'team', await teamBody());
      const now = Date.now();
      const num = (k, d) => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) : d);
      const to = num('to', now); const from = num('from', to - 60 * 60e3);
      if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || to - from < 60e3 || to - from > WINDOW_MAX_MS || to > now + 60e3 || from < 0) return fail(res, 400, 'bad_request');
      return send(res, 200, 'raw', await teamWindow(from, to));
    }
    if (pathname !== '/api/roots' && pathname !== '/api/sessions' && !pathname.startsWith('/api/sessions/')) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return fail(res, 405, 'method_not_allowed');
    }
    if (req.method === 'HEAD' && pathname.endsWith('/stream')) return fail(res, 405, 'method_not_allowed');
    if (pathname === '/api/roots') return send(res, 200, 'roots', rootsBody());
    if (pathname === '/api/sessions') return send(res, 200, 'sessions', { sessions: index.list() });
    if (pathname === '/api/sessions/stream') return live.streamList(req, res);

    const rest = pathname.slice('/api/sessions/'.length);
    if (rest.endsWith('/activity')) { // Orca work items of this run's workers
      let aid;
      try { aid = decodeURIComponent(rest.slice(0, -'/activity'.length)); } catch { return fail(res, 400, 'bad_id'); }
      if (!aid || aid.includes('/')) return fail(res, 404, 'not_found');
      const o = openSession(aid);
      if (!o) return fail(res, 404, 'not_found');
      return send(res, 200, 'activity', { items: await runActivity(o.spans, env) });
    }
    const streaming = rest.endsWith('/stream');
    let id;
    try { id = decodeURIComponent(streaming ? rest.slice(0, -'/stream'.length) : rest); } catch { return fail(res, 400, 'bad_id'); }
    if (!id || id.includes('/')) return fail(res, 404, 'not_found');
    const opened = openSession(id);
    if (!opened) return fail(res, 404, 'not_found');
    if (streaming) return live.streamSession(req, res, id, opened);
    const { summary, markers, turns, mail = [] } = opened;
    detail.remember(summary.id, opened.spans);
    const { seq, spans } = live.track(id, opened);
    return send(res, 200, 'session', { summary, spans, markers, turns, ...(mail.length ? { mail } : {}), seq, totals: computeTotals(opened.spans, { reportedUsd: opened.reportedUsd }) });
  }
  return Object.assign(handler, { live, onBatch, invalidateTeam: () => { teamDirty = true; } });
}
