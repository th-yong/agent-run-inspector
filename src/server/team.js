// GET /api/team: the team at a glance for the Orca plugin's sidebar panel and status bar. Built from Home's own
// reading (the /api/live?today=1&team=1 body) with Home's own functions, so a bot's line and the message list say
// what the Work and Team views say. Pure: no I/O.
import { S } from '../../web/strings.js';
import { botHue, callGraph, commonTag, isPending, isRecent, shortSubject } from '../../web/bot-calls.js';
import { botState, cardItems, itemText } from '../../web/bot-work.js';
import { nowOf } from '../../web/mini.js';
import { laneModel, teamOf } from '../../web/team-model.js';

export const TEAM_MAIL_MAX = 100; // newest first
const SUBJECT_MAX = 200;
export const TEAM_BYTES_MAX = 256 * 1024; // an /api/team answer; past it the oldest requests' card text goes first
const OPEN = new Set(['needs_you', 'working', 'planned']);

/**
 * The line under a bot's name on its Work card: the tool its running agent is in (or Thinking), else what it does
 * between turns (bot-work.js botState). The card's ticking duration is left out. `live`: the run is in the live flow.
 * ponytail: the same choice as home.js paintLane; use bot-work.js botNow once it lands there.
 */
function lineOf(s, name, mail, live, now) {
  const n = live && !s.waiting ? nowOf(s.agents ?? []) : null;
  if (n) return { kind: 'running', text: `${n.agent.depth > 0 ? `${n.agent.name} · ` : ''}${n.tool ?? S.home.thinking}` };
  return botState(name, mail, s.items ?? [], now);
}

/**
 * @param {{ sessions: object[], today?: object[], bots?: object[] }} body Home's (redacted) /api/live body
 * @returns {{ version, at, bots: object[], mail: object[], counts: { working, pending, needsYou } }}
 */
export function teamSummary(body, { version = null, now = Date.now() } = {}) {
  const liveIds = new Set(body.sessions.map((s) => s.id));
  const sessions = [...new Map([...(body.bots ?? []), ...body.sessions, ...(body.today ?? [])].map((s) => [s.id, s])).values()];
  const { mail } = callGraph(sessions);
  const roster = new Map(); // bot name -> its newest run (as teamModel picks it)
  for (const s of sessions) {
    if (!s.bot || s.routine) continue;
    const name = s.botName ?? s.bot;
    const prior = roster.get(name);
    if (!prior || (s.lastWrite ?? 0) > (prior.lastWrite ?? 0)) roster.set(name, s);
  }
  const bots = [...roster].map(([name, s]) => {
    const line = lineOf(s, name, mail, liveIds.has(s.id), now);
    const items = s.items ?? [];
    return {
      name, team: teamOf(s), color: botHue(name), running: line.kind === 'running', line: line.text, lineKind: line.kind,
      items: { open: items.filter((i) => OPEN.has(i.status)).length, needsYou: items.filter((i) => i.status === 'needs_you').length },
      lastWrite: s.lastWrite ?? 0, sid: s.id, // sid: the run ARI opens for this bot
      // `items` stays the counts the 0.23 plugin reads; the list is `work`, as the Work card lists it (the plugin's bot detail)
      work: cardItems(items, { now }).shown.map((i) => ({ number: i.number, title: i.title, status: i.status, text: itemText(i, now) })),
    };
  }).sort((a, b) => (b.items.needsYou > 0) - (a.items.needsYou > 0) || b.running - a.running || b.lastWrite - a.lastWrite);
  const between = mail.filter((m) => m.from !== m.to);
  const shown = between.filter((m) => isRecent(m, now) || isPending(m, now)).sort((a, b) => b.at - a.at);
  const tag = commonTag(shown);
  const lanes = teamLanes(sessions, now, {}, { lines: false }); // the Team view's live hour, for the plugin's swimlanes
  const busy = new Set(bots.filter((b) => b.running).map((b) => b.name));
  return fitTeam({
    version, at: now, bots,
    mail: shown.slice(0, TEAM_MAIL_MAX).map((m) => ({
      from: m.from, to: m.to, kind: m.type, subject: shortSubject(m.subject ?? '', tag).slice(0, SUBJECT_MAX), at: m.at, pending: isPending(m, now),
      ...(m.id ? { id: m.id } : {}), // the plugin's bot detail opens that request's sheet
    })),
    // working: as the bars show it, open handoffs to a bot whose agent runs (superseded ones are closed; an idle
    // bot's is "to answer"), not every bot that runs
    counts: { working: lanes.requests.filter((q) => q.end == null && q.kind === 'handoff' && busy.has(q.to)).length, pending: between.filter((m) => isPending(m, now)).length, needsYou: bots.filter((b) => b.items.needsYou).length },
    lanes,
  });
}

/**
 * `body` (an /api/team answer) at most `max` bytes of JSON: the oldest requests lose their body, then their reply's
 * excerpt, until it fits. The card leaves out what is missing. Returns `body`, changed in place.
 */
export function fitTeam(body, max = TEAM_BYTES_MAX) {
  let size = Buffer.byteLength(JSON.stringify(body));
  const bytes = (v) => Buffer.byteLength(JSON.stringify(v));
  const reqs = [...(body.lanes?.requests ?? [])].sort((a, b) => a.at - b.at);
  for (const k of ['body', 'excerpt']) {
    for (const q of reqs) {
      if (size <= max) return body;
      const o = k === 'body' ? q : q.reply;
      if (o?.[k] == null) continue;
      size -= bytes(o[k]) + bytes(k) + 2; // "key":value,
      delete o[k];
    }
  }
  // ponytail: over max even bare (subjects, lanes) goes out as is: the card stays whole; cut whole requests if one ever does
  return body;
}

/**
 * The Team view's swimlanes for one window (web/team-model.js laneModel, the function the Team view draws with),
 * made to travel: each row names its run (`sid`) instead of carrying it. `lines`: each row's line 2 too (the web's
 * past windows show it; the plugin reads a bot's line from `bots`).
 */
export function teamLanes(sessions, now, window = {}, { lines = true } = {}) {
  const m = laneModel(sessions, now, window);
  return { ...m, rows: m.rows.map(({ session, line, ...r }) => ({ ...r, sid: session.id, ...(lines && line ? { line } : {}) })) };
}
