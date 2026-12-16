// Home: this machine's load (GET /api/system) and every running session as a live flow (GET /api/live):
// the session's main agent on the left, its working agents to the right, joined by wires that light up
// while they work. Polled only while Home is on screen and the page is visible.
import { S } from './strings.js';
import { fmtDuration, fmtTokens, fmtUsd } from './format.js';
import { providerTile, iconNode, callIcon, toolLabel } from './card.js';
import { cardItems, itemText, moreText } from './bot-work.js';
import { eventRow, when } from './activity.js';
import { createBotCalls, botDot, botColor, ago, callGraph } from './bot-calls.js';
import { createTeamView } from './team-view.js';
import { readTeamView, saveTeamView, botNow } from './team-model.js';

const LIVE_MS = 3000;
const SYS_MS = 2000;
const SHOWN = 6; // working agents drawn per session; the rest are counted
const SHOWN_DONE = 4; // finished agents drawn per session, latest first
const SPARKS_MAX = 12;
const TIP_EVENTS = 4; // a work item's hover card: its latest events
const TIP_DELAY_MS = 250;
const TIP_REST = 10; // agents named on a "+N more" chip's hover card
const TIP_FRESH_MS = 15_000; // a run's items, fetched for the card, are reused this long
const EVENTS = 40; // rows in the event stream
const SCROLL_PX_S = 18; // how fast the event stream scrolls
const SVG = 'http://www.w3.org/2000/svg';
const HL_MS = 1500; // a reply's request, highlighted after "↑ request"
const GLYPH = { handoff: '⇢', question: '?', status: '·', reply: '↩' };
const reduceMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const svgEl = (tag, attrs = {}) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

/** One session's flow: its main agent, then its agents in two columns (depth 1, deeper), each with the
 *  node it hangs from: the working ones (up to `max`), then the latest finished ones (up to `maxDone`), dimmed.
 *  `done` / `more` count the finished and working ones that did not fit. A worker that did an Orca work item
 *  hangs from that item (`items`, a column of their own between the main agent and its agents). A bot's own items
 *  (done in its chat, no worker) are in that column too, in the card's order (web/bot-work.js); `itemsRest`: the
 *  folded ones, unless `open`. */
export function laneOf(session, max = SHOWN, maxDone = SHOWN_DONE, { now = Date.now(), open = false } = {}) {
  const agents = session.agents ?? [];
  const root = agents.find((a) => a.depth === 0) ?? null;
  const kids = agents.filter((a) => a.depth > 0);
  const running = kids.filter((a) => a.status === 'running').sort((a, b) => (b.nowStart || b.start) - (a.nowStart || a.start));
  const finished = kids.filter((a) => a.status !== 'running').sort((a, b) => (b.end ?? b.start) - (a.end ?? a.start));
  const shown = [...running.slice(0, max), ...finished.slice(0, maxDone)];
  const ids = new Set(shown.map((a) => a.id));
  const hangs = (a) => a.depth > 1 && a.parentId && ids.has(a.parentId);
  const itemOf = new Map(); // ponytail: a worker in two items hangs from the first
  for (const i of session.items ?? []) for (const id of i.agents ?? []) if (!itemOf.has(id)) itemOf.set(id, i);
  const keep = new Set();
  const nodes = shown.map((a) => {
    if (hangs(a)) return { ...a, from: a.parentId, col: 2 };
    const it = itemOf.get(a.id);
    if (!it) return { ...a, from: root?.id ?? null, col: 1 };
    keep.add(it.uid);
    return { ...a, from: `item:${it.uid}`, col: 1 };
  });
  // a worker's item none of whose workers show is left out, as before; a bot's own item (no worker) is listed
  const mine = (session.items ?? []).filter((i) => keep.has(i.uid) || !i.agents?.length);
  const { shown: listed, rest } = cardItems(mine, { now, keep, open });
  const items = listed.map((it) => ({ ...it, id: `item:${it.uid}` }));
  const doneRest = finished.slice(maxDone); const moreRest = running.slice(max); // named on the "+N more" chips' hover cards
  return { root, items, itemsRest: rest, nodes, done: doneRest.length, more: moreRest.length, doneRest, moreRest };
}

/** Calls per minute: the calls each agent made since the last look (`seen`: agent id -> calls then), over `dt` ms.
 *  An agent seen for the first time brings its whole past, so it counts from the next look. Updates `seen`. */
export function callsPerMin(sessions, seen, dt) {
  let n = 0;
  const now = new Map();
  for (const s of sessions) for (const a of s.agents ?? []) {
    const c = a.calls ?? 0;
    if (seen.has(a.id)) n += Math.max(0, c - seen.get(a.id));
    now.set(a.id, c);
  }
  seen.clear();
  for (const [k, v] of now) seen.set(k, v);
  return dt > 0 ? (n / dt) * 60000 : 0;
}

const pct = (v) => (v == null ? '—' : String(Math.round(v * 100)));
const pctUnit = (v) => (v == null ? '' : '%'); // no reading: "—", not "—%"
const WINDOW = 15 * 60 * 1000; // the charts show the last 15 minutes
const clockOf = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

// Kept for the page's life, so Home picks up where it left off (the server keeps the system's last 15 min too).
const sysHist = []; // { t, cpu, mem, load }
const actHist = []; // { t, rate, working }
const trim = (arr, now) => { while (arr.length && arr[0].t < now - WINDOW) arr.shift(); };
/** Adds samples newer than the last one held: two answers can overlap, and a graph must never run backwards. */
export function mergeHistory(arr, samples) {
  for (const h of samples) if (!arr.length || h.t > arr.at(-1).t) arr.push(h);
  return arr;
}

/** A chart of one value over the last 15 minutes: area and line, grid at quarters, a time axis, and a
 *  readout of the nearest sample under the pointer. */
function createChart({ cls, fmt }) {
  const W = 300;
  const H = 70;
  const box = el('div', `h-chart ${cls}`);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  for (const y of [0.25, 0.5, 0.75]) svg.append(svgEl('line', { class: 'h-grid', x1: 0, x2: W, y1: H * y, y2: H * y }));
  const area = svgEl('path', { class: 'h-area' });
  const line = svgEl('path', { class: 'h-line' });
  svg.append(area, line);
  const top = el('span', 'h-ylab num');
  const cursor = el('i', 'h-cursor');
  const dot = el('i', 'h-cdot');
  const axis = el('div', 'h-axis num');
  for (const m of [15, 10, 5, 0]) axis.append(el('span', '', S.home.ago(m)));
  box.append(svg, top, cursor, dot);
  const wrap = el('div', 'h-chart-wrap');
  wrap.append(box, axis);
  let pts = [];
  let max = 1;
  let onHover = () => {};
  const xOf = (t, now) => ((t - (now - WINDOW)) / WINDOW) * W;
  box.addEventListener('pointermove', (e) => {
    if (!pts.length) return;
    const r = box.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const now = Date.now();
    const t = now - WINDOW + fx * WINDOW;
    let best = pts[0];
    for (const p of pts) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    const x = xOf(best.t, now) / W;
    const y = 1 - Math.min(1, best.v / max);
    cursor.style.left = dot.style.left = `${(x * 100).toFixed(2)}%`;
    dot.style.top = `${(y * 100).toFixed(2)}%`;
    box.classList.add('hover');
    onHover(S.home.at(clockOf(best.t), fmt(best.v)));
  });
  box.addEventListener('pointerleave', () => { box.classList.remove('hover'); onHover(null); });
  return {
    el: wrap,
    hover(fn) { onHover = fn; },
    update(points, now, top_) {
      pts = points.filter((p) => p.v != null && p.t >= now - WINDOW);
      max = top_;
      top.textContent = fmt(top_);
      if (!pts.length) { line.setAttribute('d', ''); area.setAttribute('d', ''); return; }
      const xy = pts.map((p) => [xOf(p.t, now), H - Math.min(1, p.v / max) * (H - 2)]);
      const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
      line.setAttribute('d', d);
      area.setAttribute('d', `${d} L${xy.at(-1)[0].toFixed(1)} ${H} L${xy[0][0].toFixed(1)} ${H} Z`);
    },
  };
}

function tile(key, chart) {
  const t = el('div', 'h-tile');
  const head = el('div', 'h-tile-h');
  const v = el('div', 'h-tile-v num');
  head.append(el('span', 'h-tile-k', key), v);
  const sub = el('div', 'h-tile-sub num');
  t.append(head, chart.el, sub);
  let text = '';
  chart.hover((h) => { sub.textContent = h ?? text; sub.classList.toggle('hot', Boolean(h)); });
  return { el: t, v, setSub(x) { text = x; if (!sub.classList.contains('hot')) sub.textContent = x; } };
}

const SPARK_W = 48; const SPARK_H = 14; const SPARK_MS = 5 * 60 * 1000; // the sticky bar's lines: the last 5 minutes
/** A sparkline path of the last 5 minutes (pure): no axis, no grid. */
export function sparkPath(points, now, max) {
  const pts = points.filter((p) => p.v != null && p.t >= now - SPARK_MS);
  return pts.map((p, i) => `${i ? 'L' : 'M'}${(((p.t - (now - SPARK_MS)) / SPARK_MS) * SPARK_W).toFixed(1)} ${(SPARK_H - 1 - Math.min(1, p.v / (max || 1)) * (SPARK_H - 2)).toFixed(1)}`).join(' ');
}

function createHud() {
  const box = el('div', 'h-hud');
  const charts = {
    cpu: createChart({ cls: 'c-cpu', fmt: (v) => `${Math.round(v * 100)}%` }),
    mem: createChart({ cls: 'c-mem', fmt: (v) => `${Math.round(v * 100)}%` }),
    load: createChart({ cls: 'c-load', fmt: (v) => v.toFixed(1) }),
    act: createChart({ cls: 'c-act', fmt: (v) => S.home.perMin(Math.round(v)) }),
  };
  const cpu = tile(S.home.cpu, charts.cpu);
  const mem = tile(S.home.memory, charts.mem);
  const load = tile(S.home.load, charts.load);
  const act = tile(S.home.live, charts.act);
  box.append(cpu.el, mem.el, load.el, act.el);
  // the same four as one 40px line, stuck to the top while the cards are scrolled away (web/app.css .h-bar);
  // a picture of them: hidden from screen readers, the cards stay in the page
  const bar = el('div', 'h-bar');
  bar.setAttribute('aria-hidden', 'true');
  const seg = (key, cls) => {
    const g = el('span', `h-bar-g ${cls}`);
    const v = el('span', 'h-bar-v num');
    const sp = svgEl('svg', { class: 'h-bar-sp', viewBox: `0 0 ${SPARK_W} ${SPARK_H}`, width: SPARK_W, height: SPARK_H });
    const line = svgEl('path', {});
    sp.append(line);
    g.append(el('span', 'h-bar-k', key), v, sp);
    bar.append(g);
    return { v, line };
  };
  const bars = { cpu: seg(S.home.cpu, 'c-cpu'), mem: seg(S.home.memShort, 'c-mem'), load: seg(S.home.load, 'c-load'), act: seg(S.home.agentsShort, 'c-act') };
  const val = (b, v, unit) => b.v.replaceChildren(v, ...(unit ? [el('span', unit === '%' ? 'h-bar-u' : 'h-bar-u h-bar-word', unit)] : [])); // a word unit goes first when narrow
  return {
    el: box,
    bar,
    system(s) {
      const now = Date.now();
      cpu.v.replaceChildren(pct(s.cpu), el('span', 'h-tile-u', pctUnit(s.cpu)));
      cpu.setSub(S.home.cores(s.cores));
      mem.v.replaceChildren(pct(s.mem.used), el('span', 'h-tile-u', pctUnit(s.mem.used)));
      mem.setSub(S.home.memOf(Math.round(s.mem.total / 2 ** 30)));
      const [l1, l5, l15] = s.load;
      load.v.replaceChildren(l1.toFixed(1));
      load.setSub(S.home.loadAvg(l5.toFixed(1), l15.toFixed(1)));
      load.el.classList.toggle('hot', l1 > s.cores * 0.85);
      charts.cpu.update(sysHist.map((h) => ({ t: h.t, v: h.cpu })), now, 1);
      charts.mem.update(sysHist.map((h) => ({ t: h.t, v: h.mem })), now, 1);
      const peak = Math.max(...sysHist.map((h) => h.load), 0);
      charts.load.update(sysHist.map((h) => ({ t: h.t, v: h.load })), now, Math.max(s.cores, Math.ceil(peak)));
      val(bars.cpu, pct(s.cpu), pctUnit(s.cpu));
      val(bars.mem, pct(s.mem.used), pctUnit(s.mem.used));
      val(bars.load, l1.toFixed(1));
      bars.cpu.line.setAttribute('d', sparkPath(sysHist.map((h) => ({ t: h.t, v: h.cpu })), now, 1));
      bars.mem.line.setAttribute('d', sparkPath(sysHist.map((h) => ({ t: h.t, v: h.mem })), now, 1));
      bars.load.line.setAttribute('d', sparkPath(sysHist.map((h) => ({ t: h.t, v: h.load })), now, Math.max(s.cores, Math.ceil(peak))));
    },
    live({ sessions, agents, rate }) {
      const now = Date.now();
      act.v.replaceChildren(String(agents), el('span', 'h-tile-u', S.home.agentsUnit));
      act.setSub(S.home.liveSub(sessions, Math.round(rate)));
      const peak = Math.max(...actHist.map((h) => h.rate), 0);
      charts.act.update(actHist.map((h) => ({ t: h.t, v: h.rate })), now, Math.max(10, Math.ceil((peak * 1.2) / 10) * 10));
      val(bars.act, String(agents), S.home.agentsUnit);
      bars.act.line.setAttribute('d', sparkPath(actHist.map((h) => ({ t: h.t, v: h.rate })), now, Math.max(10, Math.ceil((peak * 1.2) / 10) * 10)));
    },
  };
}

/** The newest calls of running (and today's) sessions as a log that never stops: it scrolls up slowly
 *  through the last EVENTS calls in time order and starts over after a divider. New calls join the end;
 *  the pointer over it, or a hidden page, holds it still. */
function createStream() {
  const box = el('section', 'h-stream');
  const head = el('div', 'h-flow-head');
  const count = el('span', 'h-flow-live num');
  head.append(el('span', 'h-tile-k', S.home.events), count);
  const list = el('div', 'h-ev-list');
  const track = el('div', 'h-ev-track');
  // two copies of the log, each followed by a divider: when the first has scrolled by, the view jumps back
  // by one copy and nothing visible changes
  const copies = [el('div', 'h-ev-copy'), el('div', 'h-ev-copy')];
  const divs = copies.map(() => el('div', 'h-ev-wrap num', S.home.loop));
  track.append(copies[0], divs[0], copies[1], divs[1]);
  copies[1].setAttribute('aria-hidden', 'true');
  copies[1].inert = true;
  const none = el('div', 'h-ev-none', S.home.eventsNone);
  list.append(track, none);
  box.append(head, list);
  const rows = new Map(); // id -> [row, its copy]
  const seen = new Set();
  let y = 0;
  let last = 0;
  let raf = 0;
  let held = false;
  list.addEventListener('pointerenter', () => { held = true; });
  list.addEventListener('pointerleave', () => { held = false; });
  list.addEventListener('focusin', () => { held = true; });
  list.addEventListener('focusout', () => { held = false; });

  function rowOf(e) {
    const b = el('button', 'h-ev');
    b.type = 'button';
    b.dataset.sid = e.sid;
    b.dataset.aid = e.agentId;
    b.dataset.eid = e.id;
    b.dataset.t = String(e.start);
    const ico = el('span', 'h-ev-i');
    ico.append(iconNode(callIcon(e)));
    const who = el('span', `h-ev-who ${e.role}`);
    who.title = e.who;
    if (e.role === 'bot') { // a mark as well as the colour (WCAG 1.4.1): the bot's own dot, named
      const m = botDot(e.who);
      m.removeAttribute('aria-hidden');
      m.setAttribute('role', 'img');
      m.setAttribute('aria-label', S.list.bot);
      m.title = S.list.bot;
      who.append(m);
    }
    who.append(/^[0-9a-f]{16,}$/i.test(e.who) ? e.who.slice(0, 8) : e.who); // a bare hex id: its head is enough; title has it all
    if (e.mail) return mailRow(b, e, who);
    const label = e.kind === 'llm' ? S.home.model : toolLabel(e);
    const what = el('span', 'h-ev-what', label);
    what.title = label;
    const clock = clockOf(e.start); // HH:MM:SS; a narrow stream hides the :SS
    const t = el('span', 'h-ev-t num', clock.slice(0, 5));
    t.append(el('span', 'h-ev-s', clock.slice(5)));
    t.title = clock;
    b.append(t, ico, who, what, el('span', 'h-ev-d num'));
    return b;
  }
  // a message a bot received: [kind] ← sender  subject; a reply links to its request's row
  function mailRow(b, e, who) {
    const m = e.mail;
    b.classList.add('h-ev-mail');
    const what = el('span', 'h-ev-what h-ev-msg');
    const subject = m.type === 'reply' && m.request ? S.calls.re(m.request.subject) : m.subject;
    what.append(el('span', 'h-ev-from', `← ${m.from}`), el('span', 'h-ev-subj', subject)); // the kind is the glyph before the name
    what.title = `← ${m.from} · ${S.calls.kind[m.type]} · ${subject}`;
    // a request has no duration: its text takes that column too (the stream is narrow)
    let end = null;
    if (m.type !== 'reply') what.classList.add('wide');
    else if (m.request) {
      end = el('span', 'h-ev-d h-ev-req', S.calls.toRequest);
      end.dataset.req = `mail:${m.request.id}`;
    } else end = el('span', 'h-ev-d', S.calls.noRequest);
    const glyph = el('span', `h-ev-i bc-glyph k-${m.type}`, GLYPH[m.type]);
    glyph.title = S.calls.kind[m.type];
    glyph.setAttribute('aria-label', S.calls.kind[m.type]);
    b.append(el('span', 'h-ev-t num', clockOf(e.start)), glyph, who, what, ...(end ? [end] : []));
    return b;
  }
  // "↑ request": bring the request's row into view and light it for a moment
  list.addEventListener('click', (ev) => {
    const r = ev.target.closest?.('.h-ev-req');
    if (!r) return;
    ev.stopPropagation();
    const pair = rows.get(r.dataset.req);
    if (!pair) return;
    y = Math.max(0, pair[0].offsetTop - list.clientHeight / 3);
    track.style.transform = `translateY(${(-y).toFixed(1)}px)`;
    for (const x of pair) { x.classList.remove('hl'); void x.offsetWidth; x.classList.add('hl'); setTimeout(() => x.classList.remove('hl'), HL_MS); }
  }, true);
  function paintRow(pair, e) {
    if (e.mail) return;
    for (const r of pair) {
      r.lastChild.replaceChildren(e.end ? document.createTextNode(fmtDuration(e.end - e.start)) : el('span', 'dot pulse'));
      r.title = e.end ? fmtDuration(e.end - e.start) : ''; // the duration, for a stream too narrow to show its column
      r.classList.toggle('err', e.status === 'error');
    }
  }
  function add(e, isNew) {
    const pair = [rowOf(e), rowOf(e)];
    if (isNew) pair.forEach((r) => r.classList.add('new'));
    copies[0].append(pair[0]);
    copies[1].append(pair[1]);
    rows.set(e.id, pair);
    paintRow(pair, e);
    while (copies[0].children.length > EVENTS) {
      rows.delete(copies[0].firstElementChild.dataset.eid);
      copies[0].firstElementChild.remove();
      copies[1].firstElementChild.remove();
    }
  }
  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(100, t - last) : 0;
    last = t;
    const cycle = copies[0].offsetHeight + divs[0].offsetHeight;
    const moving = !held && !document.hidden && !reduceMotion() && copies[0].offsetHeight > list.clientHeight;
    track.classList.toggle('looping', copies[0].offsetHeight > list.clientHeight);
    if (!moving) return;
    y += (SCROLL_PX_S * dt) / 1000;
    if (y >= cycle) y -= cycle;
    track.style.transform = `translateY(${(-y).toFixed(1)}px)`;
  }
  return {
    el: box,
    update(sessions, mail = []) {
      const now = Date.now();
      const all = [];
      for (const m of mail) {
        const s = sessions.find((x) => x.id === m.sid);
        const root = (s?.agents ?? []).find((a) => a.depth === 0);
        all.push({ id: `mail:${m.id ?? `${m.sid}:${m.at}:${m.from}`}`, start: m.at, mail: m, sid: m.sid, agentId: root?.id ?? '', who: m.to, role: 'bot' });
      }
      for (const s of sessions) {
        const root = (s.agents ?? []).find((a) => a.depth === 0);
        for (const e of s.recent ?? []) all.push({ ...e, sid: s.id, who: e.agentId === root?.id ? (s.bot ? botLabel(s) : rootTitle(s)) : e.agent, role: e.agentId === root?.id ? (s.bot ? 'bot' : 'root') : 'agent' });
      }
      all.sort((a, b) => a.start - b.start);
      for (const e of all) { const pair = rows.get(e.id); if (pair) paintRow(pair, e); }
      const first = seen.size === 0;
      // a run that just joined the list brings its whole past: only what is newer than the oldest row joins the end
      const floor = first ? -Infinity : Number(copies[0].firstElementChild?.dataset.t ?? -Infinity);
      const fresh = all.filter((e) => !seen.has(e.id) && e.start >= floor).slice(-EVENTS);
      if (first) for (const e of all) seen.add(e.id); // older than the first rows: never shown later as if new
      for (const e of fresh) { seen.add(e.id); add(e, !first); }
      const keep = new Set([...rows.keys(), ...all.map((e) => e.id)]);
      for (const id of seen) if (!keep.has(id)) seen.delete(id);
      none.hidden = rows.size > 0;
      track.hidden = rows.size === 0;
      count.textContent = S.home.perMin(all.filter((e) => !e.mail && e.start > now - 60000).length);
      if (!raf) raf = requestAnimationFrame(frame);
    },
    destroy() { cancelAnimationFrame(raf); },
  };
}

/** A bot's name from its bot.json, else its folder. */
const botLabel = (s) => s.botName ?? s.bot;
/** Bot name -> the id of its newest run among these (by last write; a scheduled run or another computer's is not it). */
export function newestRuns(sessions) {
  const best = new Map();
  for (const s of sessions) if (s.bot && !s.routine && !s.host && !((best.get(botLabel(s))?.lastWrite ?? -1) >= (s.lastWrite ?? 0))) best.set(botLabel(s), s);
  return new Map([...best].map(([k, s]) => [k, s.id]));
}
/** The run whose Work card ?bot=<name> points at: the bot's newest run, else any of its runs; null for an unknown name. */
export function botCardId(sessions, name) {
  return newestRuns(sessions).get(name) ?? sessions.find((s) => s.bot && botLabel(s) === name)?.id ?? null;
}

function rootTitle(s) {
  return s.bot ? `${S.list.bot} · ${s.title && !s.routine ? s.title : botLabel(s)}` : s.title || s.project || S.list.untitled;
}

function nowText(a, now) {
  if (!a) return '';
  if (a.status !== 'running') return `${S.home.mark[a.status] ?? S.home.mark.ok}${a.end ? ` ${fmtDuration(a.end - a.start)}` : ''}`; // one line: the name keeps the room
  if (a.now) return `${a.now}${a.nowStart ? ` · ${fmtDuration(now - a.nowStart)}` : ''}`;
  return S.home.thinking;
}

/** One line per remote computer under the tiles: its load average against its cores, and memory. */
export function remoteLine(h) {
  const st = h.state ?? {};
  if (st.status === 'error') return S.home.remoteOff(h.name);
  if (!st.load) return S.home.remoteWaiting(h.name);
  const [l1, l5, l15] = st.load.load;
  return S.home.remoteLoad(h.name, l1.toFixed(1), st.load.cores, l5.toFixed(1), l15.toFixed(1), st.load.mem);
}

export function createHome({ onOpen, focusBot = null, fetchLive, fetchSystem, fetchTeamWindow = null, getHosts = () => [], onHosts = () => {} }) {
  const root = el('div', 'home');
  const hud = createHud();
  const remotes = el('div', 'h-remotes');
  const paintRemotes = () => {
    const hosts = getHosts();
    remotes.hidden = !hosts.length;
    remotes.replaceChildren(...hosts.map((h) => {
      const row = el('div', `h-remote${h.state?.status === 'error' ? ' off' : (h.state?.load?.load[0] ?? 0) > (h.state?.load?.cores ?? Infinity) * 0.85 ? ' hot' : ''}`, remoteLine(h));
      return row;
    }));
  };
  onHosts(() => { if (alive) paintRemotes(); });
  paintRemotes();
  const flow = el('section', 'h-flow');
  const head = el('div', 'h-flow-head');
  const flowCount = el('span', 'h-flow-live num');
  head.append(el('span', 'h-tile-k', S.home.flow), flowCount);
  const lanesBox = el('div', 'h-lanes');
  // what ran earlier today, finished: the same lanes, quiet
  const pastHead = el('div', 'h-flow-head h-past-head');
  const pastCount = el('span', 'h-flow-live num');
  pastHead.append(el('span', 'h-tile-k', S.home.earlier), pastCount);
  const pastBox = el('div', 'h-lanes h-past');
  flow.append(head, lanesBox, pastHead, pastBox);
  const stream = createStream();
  const calls = createBotCalls({ flow, boxes: [lanesBox, pastBox], head, cardOf: (sid) => lanes.get(sid)?.rootBtn, onOpen: (sid) => onOpen(sid, null, 'timeline') });
  let flowView = focusBot ? 'work' : readTeamView(); // ?bot= opens on Work for this page only (not saved)
  let lastLive = [], lastToday = [], lastBots = [];
  const switcher = el('div', 'team-switch');
  switcher.setAttribute('role', 'radiogroup'); switcher.setAttribute('aria-label', S.team.view);
  const viewButtons = ['work', 'team'].map(view => {
    const button = el('button', '', S.team[view]); button.type = 'button'; button.setAttribute('role', 'radio');
    button.addEventListener('click', () => setFlowView(view));
    button.addEventListener('keydown', e => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
        e.preventDefault(); const next = e.key === 'Home' ? 'work' : e.key === 'End' ? 'team' : view === 'work' ? 'team' : 'work';
        setFlowView(next); viewButtons[next === 'team' ? 1 : 0].focus();
      }
    });
    switcher.append(button); return button;
  });
  head.append(switcher);
  const focusCard = (sid) => { const card = lanes.get(sid)?.rootBtn; card?.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'instant' : 'smooth' }); card?.focus({ preventScroll: true, focusVisible: true }); };
  const team = createTeamView({ fetchWindow: fetchTeamWindow, canOpenWork: id => lanes.has(id), onOpen: sid => onOpen(sid, null, 'timeline'), onWork: session => {
    setFlowView('work', false);
    saveTeamView('work');
    requestAnimationFrame(() => focusCard(session.id));
  } });
  flow.append(team.el); head.append(team.legend);
  const teamSessions = () => [...new Map([...lastBots, ...lastLive, ...lastToday].map(s => [s.id, s])).values()];
  function setFlowView(view, refresh = true) {
    flowView = view;
    flow.classList.toggle('team-mode', view === 'team');
    body.classList.toggle('team-mode', view === 'team');
    team.el.hidden = team.legend.hidden = view !== 'team';
    viewButtons.forEach((button, i) => { const checked = (i === 1) === (view === 'team'); button.setAttribute('aria-checked', String(checked)); button.tabIndex = checked ? 0 : -1; });
    if (view === 'team') team.update(teamSessions()); else team.close(false);
    if (refresh) { saveTeamView(view); pollLive(); requestAnimationFrame(() => { if (view === 'work') { drawWires(); calls.draw(); } }); }
  }
  const body = el('div', 'h-body');
  body.append(flow, stream.el);
  root.append(hud.bar, hud.el, remotes, body);
  // the bar shows once the cards' bottom has gone under it (40px), and goes when they come back; no layout reads on scroll
  let barIo = null;
  const watchBar = () => {
    if (barIo || !root.isConnected || typeof IntersectionObserver === 'undefined') return;
    barIo = new IntersectionObserver(([e]) => { hud.bar.classList.toggle('on', !e.isIntersecting && e.boundingClientRect.bottom < (e.rootBounds?.top ?? 0) + 40); },
      { root: root.closest('.main'), rootMargin: '-40px 0px 0px 0px', threshold: 0 });
    barIo.observe(hud.el);
  };
  // a work item's hover card: full title, PRs and its latest events, fetched from the run's Activity on first hover
  const tip = el('div', 'h-tip');
  tip.hidden = true;
  tip.setAttribute('role', 'tooltip');
  tip.id = 'h-tip';
  root.append(tip);
  const acts = new Map(); // session id -> { at, items }
  let tipFor = null;
  let tipTimer = 0;
  async function itemsOf(sid) {
    const c = acts.get(sid);
    if (c && Date.now() - c.at < TIP_FRESH_MS) return c.items;
    const res = await fetch(`/api/sessions/${encodeURIComponent(sid)}/activity`, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    const { items } = await res.json();
    acts.set(sid, { at: Date.now(), items });
    return items;
  }
  function placeTip(node) {
    const r = node.getBoundingClientRect();
    const w = tip.offsetWidth; const h = tip.offsetHeight;
    const left = r.right + 12 + w <= innerWidth ? r.right + 12 : Math.max(8, r.left - 12 - w);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(8, Math.min(r.top, innerHeight - h - 8))}px`;
  }
  function paintTip(it) {
    const head = el('div', 'act-head');
    head.append(el('span', `act-st st-${it.status}`, S.activity.status[it.status] ?? it.status), el('span', 'act-title', `${it.number != null ? `#${it.number} ` : ''}${it.title}`));
    const parts = [head];
    if (it.prs.length) {
      const prs = el('div', 'h-tip-prs');
      for (const pr of it.prs) prs.append(el('span', 'act-pr num', pr));
      parts.push(prs);
    }
    const rows = it.events.map((e) => eventRow(e, { open: false })).filter(Boolean);
    if (rows.length > TIP_EVENTS) parts.push(el('div', 'h-tip-more', S.home.itemEarlier(rows.length - TIP_EVENTS)));
    parts.push(...rows.slice(-TIP_EVENTS), el('div', 'h-tip-hint', S.home.itemOpen));
    tip.replaceChildren(...parts);
  }
  // label / value rows for the cards below; empty values are left out
  function facts(pairs) {
    const dl = el('dl', 'h-tip-facts');
    for (const [k, v] of pairs) if (v !== undefined && v !== null && v !== '') dl.append(el('dt', '', k), el('dd', 'num', String(v)));
    return dl;
  }
  const span = (a, now) => `${when(a.start, now)}${a.end ? ` – ${when(a.end, now)}` : ''} · ${fmtDuration((a.end ?? now) - a.start)}`; // a date when not today
  const statusOf = (st) => S.status[st] ?? st;
  function agentCard(a, now) {
    const parts = [el('div', 'h-tip-title', a.name)];
    parts.push(facts([[S.tip.status, statusOf(a.status)], [S.tip.model, a.model], [S.tip.time, a.start ? span(a, now) : ''],
      [S.tip.calls, a.calls ? `${a.calls}${a.errors ? ` · ▲ ${a.errors}` : ''}` : ''], [S.tip.now, a.status === 'running' ? a.now ?? S.home.thinking : '']]));
    if (a.task) parts.push(el('div', 'h-tip-task', a.task));
    return parts;
  }
  function sessionCard(s, l, now) {
    const t = s.totals ?? {};
    const tokens = (t.input ?? 0) + (t.output ?? 0) + (t.cacheRead ?? 0) + (t.cacheWrite ?? 0);
    const kids = (s.agents ?? []).filter((a) => a.depth > 0);
    const running = kids.filter((a) => a.status === 'running').length;
    return [el('div', 'h-tip-title', s.bot ? `${S.list.bot} · ${s.title ?? botLabel(s)}` : rootTitle(s)),
      facts([[S.tip.project, s.project], [S.tip.computer, s.hostName], [S.tip.status, statusOf(s.status)],
        [S.tip.time, s.start ? span({ start: s.start, end: s.status === 'running' ? null : s.end ?? s.lastWrite }, now) : ''],
        [S.tip.agents, kids.length ? S.tip.agentsOf(kids.length, running, l.model.items.length) : ''],
        [S.tip.calls, s.callCount ? `${s.callCount}${s.errorCount ? ` · ▲ ${s.errorCount}` : ''}` : ''],
        [S.tip.tokens, tokens ? fmtTokens(tokens) : ''], [S.tip.cost, t.cost ? fmtUsd(t.cost) : ''],
        [S.tip.models, (s.models ?? []).join(', ')]]),
      el('div', 'h-tip-hint', S.tip.open)];
  }
  function restCard(list, now) {
    const shown = list.slice(0, TIP_REST);
    const ul = el('div', 'h-tip-rest');
    for (const a of shown) {
      const r = el('div', 'h-tip-row');
      r.append(el('span', 'h-tip-nm', a.name), el('span', 'num', nowText(a, now)));
      ul.append(r);
    }
    return [ul, ...(list.length > shown.length ? [el('div', 'h-tip-hint', S.tip.andMore(list.length - shown.length))] : [])];
  }
  function cardFor(node) {
    const l = lanes.get(node.dataset.sid ?? node.dataset.tip);
    if (!l?.session) return null;
    const now = Date.now();
    if (node.classList.contains('root')) return sessionCard(l.session, l, now);
    if (node.classList.contains('h-done-chip')) return restCard(l.model.doneRest, now);
    if (node.classList.contains('h-more')) return restCard(l.model.moreRest, now);
    const a = (l.session.agents ?? []).find((x) => x.id === node.dataset.aid);
    return a ? agentCard(a, now) : null;
  }
  function open(node) {
    tip.hidden = false;
    node.setAttribute('aria-describedby', tip.id);
    placeTip(node);
  }
  function showTip(node) {
    tipFor = node;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(async () => {
      if (!node.classList.contains('item')) {
        const parts = cardFor(node);
        if (!parts) return;
        tip.replaceChildren(...parts);
        return open(node);
      }
      tip.replaceChildren(el('div', 'h-tip-hint', S.activity.loading));
      open(node);
      let it;
      try { it = (await itemsOf(node.dataset.sid)).find((i) => i.uid === node.dataset.uid); } catch { /* shown below */ }
      if (tipFor !== node) return;
      if (it) paintTip(it); else tip.replaceChildren(el('div', 'h-tip-hint', S.activity.failed));
      placeTip(node);
    }, TIP_DELAY_MS);
  }
  function hideTip() {
    clearTimeout(tipTimer);
    tipFor?.removeAttribute('aria-describedby');
    tipFor = null;
    tip.hidden = true;
  }
  const tipTarget = (e) => e.target.closest?.('.h-lane .h-node') ?? null;
  root.addEventListener('mouseover', (e) => { const n = tipTarget(e); if (n !== tipFor) { if (n) showTip(n); else hideTip(); } });
  root.addEventListener('mouseleave', hideTip);
  root.addEventListener('focusin', (e) => { const n = tipTarget(e); if (n) showTip(n); });
  root.addEventListener('focusout', hideTip);
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
  addEventListener('scroll', hideTip, true);

  root.addEventListener('click', (e) => {
    hideTip();
    const more = e.target.closest('.h-items-more');
    if (more) { // unfold the card's items in place, until the page reloads
      const l = lanes.get(more.dataset.lane);
      opened.add(more.dataset.lane);
      if (l) {
        const before = new Set(l.el.querySelectorAll('.h-node.item'));
        paintLane(l.session, Date.now(), l.past); drawWires();
        [...l.el.querySelectorAll('.h-node.item')].find((b) => !before.has(b))?.focus(); // the button is gone: keep the keyboard's place
      }
      return;
    }
    const n = e.target.closest('[data-sid]');
    if (n) onOpen(n.dataset.sid, n.dataset.aid || null, n.dataset.tab || 'graph');
  });

  const lanes = new Map(); // session id -> { el, svg, rootBtn, cols, chips: Map, lane }
  const opened = new Set(); // lanes whose folded items were unfolded
  let mail = []; // every bot message on the page, paired: the bot cards' lines
  let newestRun = new Map(); // bot name -> its newest run on the page: the card that says what the bot does now
  const lastCalls = new Map(); // agent id -> calls seen
  let sparks = 0;
  let prevT = 0;
  const seenCalls = new Map(); // agent id -> calls at the last look (calls/min)
  let rate = 0;
  let timers = [];
  let alive = true;

  function chipFor(lane, a, sid) {
    let c = lane.chips.get(a.id);
    if (!c) {
      const b = el('button', 'h-node agent');
      b.type = 'button';
      b.dataset.sid = sid;
      b.dataset.aid = a.id;
      const tileBox = el('span', 'h-orb');
      tileBox.append(providerTile(a.model));
      const txt = el('span', 'h-nd-t');
      const nm = el('span', 'h-nm');
      const now = el('span', 'h-now num');
      txt.append(nm, now);
      b.append(tileBox, txt);
      c = { el: b, nm, now };
      lane.chips.set(a.id, c);
    }
    c.nm.textContent = a.name;
    return c;
  }

  function itemFor(lane, it, sid, workers) {
    let c = lane.items.get(it.id);
    if (!c) {
      const b = el('button', 'h-node item');
      b.type = 'button';
      b.dataset.sid = sid;
      b.dataset.tab = 'activity'; // opens the run on its Activity tab, scoped to this item's first worker
      const dot = el('span', 'h-st');
      const txt = el('span', 'h-nd-t');
      const nm = el('span', 'h-nm');
      const now = el('span', 'h-now num');
      txt.append(nm, now);
      b.append(dot, txt);
      c = { el: b, dot, nm, now };
      lane.items.set(it.id, c);
    }
    c.el.dataset.aid = workers[0] ?? '';
    c.el.dataset.uid = it.uid;
    c.dot.className = `h-st st-${it.status}`;
    c.el.classList.toggle('run', it.status === 'working'); // in progress: lit like a running worker
    c.el.classList.toggle('ask', it.status === 'needs_you');
    c.el.classList.toggle('planned', it.status === 'planned');
    c.el.classList.toggle('closed', it.status === 'done' || it.status === 'canceled');
    c.nm.textContent = `${it.number != null ? `#${it.number} ` : ''}${it.title}`;
    c.nm.title = c.nm.textContent; // cut short in the item column
    const text = itemText(it, Date.now());
    const st = S.activity.status[it.status] ?? it.status;
    if (it.status === 'needs_you' && text.startsWith(st)) c.now.replaceChildren(el('span', 'h-ask', st), text.slice(st.length)); // the status word in the question colour
    else c.now.textContent = text;
    return c;
  }

  function laneFor(s) {
    let l = lanes.get(s.id);
    if (!l) {
      const box = el('div', 'h-lane');
      box.dataset.lane = s.id; // the bot-call overlay finds cards by it (not data-sid: that would open the run)
      const svg = svgEl('svg', { class: 'h-lane-wires', 'aria-hidden': 'true' });
      const rootBtn = el('button', 'h-node root');
      rootBtn.type = 'button';
      rootBtn.dataset.sid = s.id;
      const orb = el('span', 'h-orb');
      const txt = el('span', 'h-nd-t');
      const nm = el('span', 'h-nm');
      const now = el('span', 'h-now num');
      const meta = el('span', 'h-meta num');
      txt.append(nm, now, meta);
      rootBtn.append(orb, txt);
      const c0 = el('div', 'h-lane-col h-items');
      const c1 = el('div', 'h-lane-col');
      const c2 = el('div', 'h-lane-col');
      const cell = el('div', 'h-root-cell'); // the card, and a bot's Received row inside it (web/bot-calls.js)
      cell.append(rootBtn);
      box.append(svg, cell, c0, c1, c2);
      l = { el: box, svg, rootBtn, orb, nm, now, meta, itemCol: c0, cols: [c1, c2], chips: new Map(), items: new Map(), wires: new Map(), model: null };
      lanes.set(s.id, l);
    }
    return l;
  }

  function place(parent, kids) {
    const same = parent.children.length === kids.length && kids.every((k, i) => parent.children[i] === k);
    if (!same) parent.replaceChildren(...kids); // moving nodes restarts their animations: only when the order changed
  }

  function paintLive(sessions, today = []) {
    const now = Date.now();
    mail = callGraph([...sessions, ...today]).mail;
    newestRun = newestRuns([...sessions, ...today]);
    const order = sessions.map((s) => paintLane(s, now, false));
    const past = today.map((s) => paintLane(s, now, true));
    let agents = 0;
    for (const s of sessions) for (const a of s.agents ?? []) if (a.status === 'running') agents += 1;
    const ids = new Set([...sessions, ...today].map((s) => s.id));
    for (const [id, l] of lanes) if (!ids.has(id)) { l.el.remove(); lanes.delete(id); }
    if (!sessions.length) lanesBox.replaceChildren(emptyNote());
    else place(lanesBox, order);
    place(pastBox, past);
    pastHead.hidden = !past.length;
    pastCount.textContent = past.length ? String(past.length) : '';
    return { agents };
  }

  function paintLane(s, now, past) {
    const model = laneOf(s, SHOWN, SHOWN_DONE, { now, open: opened.has(s.id) });
    const l = laneFor(s);
    l.model = model;
    l.session = s;
    l.past = past;
    l.el.classList.toggle('bot', Boolean(s.bot));
    if (s.bot) l.el.style.setProperty('--bc', botColor(botLabel(s)));
    l.el.classList.toggle('routine', Boolean(s.routine));
    if (!l.orb.firstChild || l.orb.dataset.m !== (model.root?.model ?? s.models?.[0] ?? '')) {
      l.orb.dataset.m = model.root?.model ?? s.models?.[0] ?? '';
      l.orb.replaceChildren(providerTile(l.orb.dataset.m, s.source));
    }
    l.nm.replaceChildren(...(s.bot ? [el('span', 'badge bot', S.list.bot), botDot(botLabel(s)), el('span', 'h-nm-t', s.routine ? s.title ?? botLabel(s) : botLabel(s))] : [document.createTextNode(rootTitle(s))]));
    l.el.classList.toggle('past', past);
    let line = botNow(s, mail, now, past); // its agent at work; a bot between turns: its messages, else its items
    if (line && line.kind !== 'running' && newestRun.get(botLabel(s)) !== s.id) line = null; // a bot's older card keeps its own end
    const between = line?.kind === 'running' ? null : line;
    l.now.textContent = line ? line.text
      : past ? S.home.endedAt(S.home.ended[s.status] ?? S.home.ended.ok, clockOf(s.end ?? s.lastWrite))
      : s.background ? S.status.background : S.home.idle;
    l.now.title = l.now.textContent; // cut short in one line
    l.now.hidden = between?.kind === 'idle'; // the line below says Idle already
    const meta = S.home.rootMeta((s.agents?.length ?? 1), fmtDuration((past ? s.end ?? s.lastWrite : now) - (s.start || now))) + (s.hostName ? ` · ${s.hostName}` : '');
    if (s.bot) { // a bot session never closes: what it does now ("2 running · active 5m ago"); its totals on hover
      // the same reading as the line above: a run that is done, or whose turn ended, has no agent running (a stale mark)
      const running = past || s.waiting ? 0 : (s.agents ?? []).filter((a) => a.status === 'running').length;
      const busy = between?.kind === 'working' || between?.kind === 'waiting'; // not Idle: it holds a request
      const state = running ? [el('span', 'h-run-n', S.home.running(running)), ' · '] : busy ? [] : [S.home.idleBot, ' · '];
      l.meta.replaceChildren(...state, `${S.home.active(ago(Math.max(0, now - (s.lastWrite ?? now))))}${s.hostName ? ` · ${s.hostName}` : ''}`);
      l.meta.title = `${l.meta.textContent} — ${S.home.totalTip(meta)}`;
    } else { l.meta.textContent = meta; l.meta.removeAttribute('title'); }
    const cols = [[], []];
    const keep = new Set();
    for (const a of model.nodes) {
      const c = chipFor(l, a, s.id);
      c.now.textContent = nowText(a, now);
      c.now.title = c.now.textContent; // cut short in a narrow column
      c.el.classList.toggle('off', a.status !== 'running');
      c.el.classList.toggle('failed', a.status === 'error');
      cols[a.col - 1].push(c.el);
      keep.add(a.id);
    }
    for (const [id, c] of l.chips) if (!keep.has(id)) { c.el.remove(); l.chips.delete(id); }
    const tail = [];
    if (model.more) { const m = el('span', 'h-node h-more num', S.home.more(model.more)); m.dataset.tip = s.id; tail.push(m); }
    if (model.done) {
      const d = el('button', 'h-node h-done-chip num', S.home.done(model.done));
      d.type = 'button';
      d.dataset.sid = s.id;
      tail.push(d);
    }
    const itemEls = model.items.map((it) => itemFor(l, it, s.id, model.nodes.filter((a) => a.from === it.id).map((a) => a.id)).el);
    for (const [id, c] of l.items) if (!model.items.some((it) => it.id === id)) { c.el.remove(); l.items.delete(id); }
    if (model.itemsRest.length) {
      l.itemsMore ??= Object.assign(el('button', 'h-items-more num'), { type: 'button' });
      l.itemsMore.dataset.lane = s.id;
      l.itemsMore.textContent = moreText(model.itemsRest);
      itemEls.push(l.itemsMore);
    }
    place(l.itemCol, itemEls);
    l.el.classList.toggle('with-items', itemEls.length > 0);
    place(l.cols[0], [...cols[0], ...tail]);
    place(l.cols[1], cols[1]);
    l.el.classList.toggle('solo', !cols[0].length && !tail.length);
    return l.el;
  }

  function emptyNote() {
    const n = el('div', 'h-flow-empty');
    n.append(el('b', '', S.home.nothing), el('span', '', S.home.nothingHint));
    return n;
  }

  // wires: from the main agent (or the agent it hangs from) to each working agent; redrawn after layout
  function drawWires() {
    for (const l of lanes.values()) {
      const box = l.el.getBoundingClientRect();
      if (!box.width) continue;
      const at = (node, side) => {
        const r = node.getBoundingClientRect();
        return { x: (side === 'r' ? r.right : r.left) - box.left, y: r.top + r.height / 2 - box.top };
      };
      const paths = [];
      const from = (a) => (a.from && a.from !== l.model.root?.id ? (l.items.get(a.from) ?? l.chips.get(a.from))?.el : l.rootBtn) ?? l.rootBtn;
      for (const it of l.model.items) {
        const c = l.items.get(it.id);
        if (c) paths.push({ id: it.id, a: at(l.rootBtn, 'r'), b: at(c.el, 'l'), run: it.status === 'working' || l.model.nodes.some((a) => a.from === it.id && a.status === 'running') });
      }
      for (const a of l.model.nodes) {
        const c = l.chips.get(a.id);
        if (c) paths.push({ id: a.id, a: at(from(a), 'r'), b: at(c.el, 'l'), run: a.status === 'running' });
      }
      for (const n of l.cols[0].querySelectorAll('.h-done-chip, .h-more')) paths.push({ id: `~${n.className}`, a: at(l.rootBtn, 'r'), b: at(n, 'l'), run: false });
      const keep = new Set();
      for (const p of paths) {
        const dx = Math.max(24, (p.b.x - p.a.x) / 2);
        const d = `M${p.a.x.toFixed(1)} ${p.a.y.toFixed(1)} C${(p.a.x + dx).toFixed(1)} ${p.a.y.toFixed(1)} ${(p.b.x - dx).toFixed(1)} ${p.b.y.toFixed(1)} ${p.b.x.toFixed(1)} ${p.b.y.toFixed(1)}`;
        let w = l.wires.get(p.id);
        if (!w) { w = svgEl('path'); l.svg.append(w); l.wires.set(p.id, w); }
        w.setAttribute('d', d);
        w.setAttribute('class', p.run ? 'h-wire run' : 'h-wire');
        keep.add(p.id);
      }
      for (const [id, w] of l.wires) if (!keep.has(id)) { w.remove(); l.wires.delete(id); }
    }
  }

  // a dot runs down the wire of an agent that made calls since the last look: activity, not decoration
  function sparkle(sessions) {
    if (reduceMotion() || document.hidden) return;
    for (const s of sessions) {
      const l = lanes.get(s.id);
      for (const a of s.agents ?? []) {
        const before = lastCalls.get(a.id);
        lastCalls.set(a.id, a.calls ?? 0);
        if (before === undefined || (a.calls ?? 0) <= before || sparks >= SPARKS_MAX) continue;
        const w = l?.wires.get(a.id);
        if (!w) continue;
        const len = w.getTotalLength();
        const dot = svgEl('circle', { class: 'h-spark-dot', r: 3 });
        l.svg.append(dot);
        sparks += 1;
        const t0 = performance.now();
        const step = (t) => {
          const k = Math.min(1, (t - t0) / 900);
          const p = w.getPointAtLength(len * (1 - (1 - k) ** 2));
          dot.setAttribute('cx', p.x.toFixed(1));
          dot.setAttribute('cy', p.y.toFixed(1));
          dot.style.opacity = String(k < 0.85 ? 1 : (1 - k) / 0.15);
          if (k < 1 && alive) requestAnimationFrame(step);
          else { dot.remove(); sparks -= 1; }
        };
        requestAnimationFrame(step);
      }
    }
  }

  const ro = new ResizeObserver(() => { if (flowView === 'work') { drawWires(); calls.draw(); } });
  ro.observe(lanesBox);

  let busyLive = false;
  let busySys = false;
  async function pollLive() {
    if (document.hidden || busyLive) return; // one request at a time
    busyLive = true;
    try {
      const { sessions, today, bots } = await fetchLive(flowView === 'team');
      if (!alive) return;
      lastLive = sessions; lastToday = today ?? []; if (bots) lastBots = bots;
      const t = Date.now();
      const { agents } = paintLive(sessions, lastToday);
      const target = focusBot && botCardId([...sessions, ...lastToday], focusBot); // ?bot=: once, later polls leave focus alone
      focusBot = null;
      const r = callsPerMin(sessions, seenCalls, prevT ? t - prevT : 0);
      if (prevT) {
        rate = rate * 0.5 + r * 0.5;
        actHist.push({ t, rate, working: agents });
        trim(actHist, t);
      }
      prevT = t;
      hud.live({ sessions: sessions.length, agents, rate });
      watchBar();
      calls.update([...sessions, ...lastToday]);
      if (flowView === 'team') team.update(teamSessions(), t);
      stream.update([...sessions, ...(today ?? [])], calls.graph().mail); // calls of what ran earlier today too: the log is never blank between runs
      flowCount.textContent = S.home.flowCount(sessions.length);
      // ?bot='s card is scrolled to after calls.draw(): its call rows grow the cards above and would push it off centre
      requestAnimationFrame(() => { if (flowView === 'work') { drawWires(); calls.draw(); sparkle(sessions); } if (target) focusCard(target); });
    } catch { /* offline: the next poll tries again */ } finally { busyLive = false; }
  }
  async function pollSystem() {
    if (document.hidden || busySys) return;
    busySys = true;
    try {
      const s = await fetchSystem(sysHist.at(-1)?.t ?? 0);
      if (!alive) return;
      mergeHistory(sysHist, s.history);
      trim(sysHist, s.t);
      hud.system(s);
      watchBar();
    } catch { /* next poll */ } finally { busySys = false; }
  }

  setFlowView(flowView, false);
  return {
    el: root,
    start() {
      if (timers.length) return;
      pollLive();
      pollSystem();
      timers = [setInterval(pollLive, LIVE_MS), setInterval(pollSystem, SYS_MS)];
    },
    destroy() {
      alive = false;
      barIo?.disconnect();
      stream.destroy();
      calls.destroy();
      team.destroy();
      timers.forEach(clearInterval);
      timers = [];
      ro.disconnect();
      root.remove();
    },
  };
}
