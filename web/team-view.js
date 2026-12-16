// Team view: swimlanes. One row per bot, time left to right on one continuous strip, now at its right end. Each
// request (handoff, question) is a box on the row of the bot doing it, labelled with its work's name (every box of one
// work reads the same; the sender is the dot at its start), as wide as its words (at most 170 px) whether it is open or
// closed: its width says nothing of how long it took. Open, it is tinted in that bot's colour with a border, a tick at
// its right end (pulsing while that bot is at work) and its age (" · 4h", warn from an hour); closed, it is grey. The
// asker's row says "waiting on Dev" while now is in view. Every other message is a faint dot. No legend: the words say it.
// Picking a work (a click or Enter on a box, or its chip above the lanes) numbers its boxes ①②… by send time, joins
// them with elbow lines, dims every other box and tells its steps under the lanes. The same box or chip again, Esc or
// a click on empty lane space clears it. No request.
// Earlier time: scroll sideways (wheel, trackpad, a drag, ‹ ›, ← →); End or "Back to now →" goes back. Only at the
// right end is it live (it follows now); scrolled back, nothing moves under the pointer and no timer runs. Hours come
// an hour at a time (team-strip.js): the one before is asked for once the scroll nears the loaded range's left end,
// at most 3 are kept, and only boxes near the visible range are drawn (a quarter view each side).
// A box's detail card: pointing at a box (150 ms) or focusing it opens one card with the request's whole life, from
// what the loaded hours brought (no request of its own); a click or Enter pins it and picks its work (Tab then goes
// into the card), Esc closes both. Only one at a time.
// Real traffic (R1–R6): idle stretches (6 min with no message) fold to 28 px ("⋯14m"), across hours too; a row's
// crowd past two lanes and a 60 px push folds into "+N", which lists them in the card.
// Motion: live, the strip is laid out again once a second, moving only what moved (a box by its transform). Nothing
// runs on a hidden tab, under the Work view or scrolled back; reduced motion repaints every 5 s and the ticks stay still.
import { S } from './strings.js';
import { cardOf, laneModel } from './team-model.js';
import { ago, botDot, botColor, W_MS } from './bot-calls.js';
import { workerBoxes, workerDescription, workerRows, workerSuffix } from './team-strip.js';
import { axisKeep, barLayout, chainPaths, circled, cleanTitle, clearLabels, fitText, homeOf, keepFocus, laneRows as rowsOf, laneTaken, openTitle, nameBeside, textW, waitLayout } from './lane-layout.js';
import { addLive, addSlot, atStart, trim, clock, day, liveFrom, liveOnly, mergeParts, openNow, range, rangeText, roundTimes, stripAxis, tickStep, timeAt, trimLive, wantEarlier, wantLater } from './team-strip.js';

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const svgEl = (tag, attrs = {}, parent) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); parent?.append(n); return n; };
const reduced = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const ROW = 60; const HEAD = 26; const DIVIDER = 22; // px: a bot's row, the axis labels, a gap above another team
const BAR = 15; const LANE_GAP = 4; const CW = 6.4; // px: a bar's height, between its two lanes, a label character
const BAR_MAX = 170; const DRIFT = 60; const CHIP_MAX = 230; // px: a box at most, how far a box is pushed before "+N", a chip at most
/** A box's words measured in their font (canvas measureText, cached), not CW a character: an open box's are .on (650),
 *  a closed one's 500, both 11.5 px (app.css .tl-bt). Without a canvas (Node), CW a character. */
let ctx; const widths = new Map();
function measurer(root) {
  ctx ??= globalThis.document?.createElement('canvas').getContext?.('2d') ?? null;
  if (!ctx) return undefined;
  const family = getComputedStyle(root).getPropertyValue('--sans').trim() || 'system-ui, sans-serif';
  return (s, q) => {
    const font = `${q?.bold ? 650 : 500} 11.5px ${family}`; const k = `${font}\n${s}`;
    let w = widths.get(k);
    if (w === undefined) { if (widths.size > 5000) widths.clear(); ctx.font = font; w = ctx.measureText(s).width; widths.set(k, w); }
    return w;
  };
}
const MIN_W = Math.ceil(18 + 4 * CW); // px: a box shrunk near now keeps 3 characters and "…" (fitText's least)
const NARROW = 560; // px: a Team panel narrower takes the plugin's measures (a 96 px name column, boxes 96 px, 30 px drift)
const WAIT_W = 150; // px: "waiting on …" at most, then cut with …
const CARD_W = 320; const CARD_GAP = 8; const OPEN_MS = 150; const CLOSE_MS = 120; // the detail card

/** Row centres: the axis first, then the rows, a gap above another team's first row. */
export const laneRows = (rows) => rowsOf(rows, { row: ROW, head: HEAD, divider: DIVIDER });

/** Where an open box `w` px wide starts on the axis `x`: its send time, or earlier when that would run past `right`
 *  (now), so it keeps its width. barLayout then lanes it like any box: the next lane over a box it would cross. */
export const openStart = (at, w, { x, from, to, right }) => (x(at) + w > right ? timeAt(x, from, to, right - w) : at);

/** An open box's tail: its age, " · 4h"; `warn` from an hour (an ask that has waited long). */
export const openAge = (q, now) => ({ tail: ` · ${ago(Math.max(0, now - q.at))}`, warn: now - q.at >= W_MS });

/**
 * Where the detail card goes, relative to the view (`root`): as wide as CARD_W or the view less 8 px a side, at its
 * bar's left kept inside the view; above the bar when that is inside the lanes or below would run past the window's
 * bottom (`vh`), else below. `bar`, `root`, `lanes`: client rects; `h`: the card's height at that width.
 */
export function placeCard({ bar, root, lanes, h, vh, vw = Infinity }) {
  // the screen, not the view's box or the bar: a narrow window scrolls the lanes sideways past the view's own box
  // (they overflow it), and a bar mostly scrolled off must not squeeze the card
  const w = Math.max(0, Math.min(CARD_W, vw - 2 * CARD_GAP));
  const left = Math.min(Math.max(bar.left, CARD_GAP), vw - CARD_GAP - w) - root.left;
  const up = bar.top - CARD_GAP - h; const down = bar.bottom + CARD_GAP;
  return { w, left, top: (up >= lanes.top || (down + h > vh && up >= 0) ? up : down) - root.top };
}

/**
 * An open bar while live: "working 14m" with its tip pulsing when the bot it went to is at work (its row's line 2
 * says running), else "to answer · 14m" and a still tip. Scrolled back (not live): its age only, no pulse.
 */
// A bar whose label didn't fit (or lost to another) still says it: its <title> is the label, so hover shows it
export const droppedTitle = (b, q, drop) => (!b.text || drop.has(`${b.id}:text`) ? q.label : null);

/**
 * The picked work's steps for the story: `bar`, its bar is in the window (a button that swaps the card); `on`, the
 * card's. One sender's same step and subject to several bots (a broadcast) is one row, `tos` its receivers in order
 * ("② 14:31 · Lead → Planner, Designer, …"): its id the first with a bar, open while any of them is.
 */
export function storyRows(w, requests, cardId) {
  const out = [];
  for (const st of w.steps) {
    const bar = requests.some((r) => r.id === st.id); const p = out.at(-1);
    if (p && p.step === st.step && p.from === st.from && p.subject === st.subject) {
      p.tos.push(st.to); p.end = p.end == null || st.end == null ? null : Math.max(p.end, st.end);
      if (bar && !p.bar) { p.bar = true; p.id = st.id; }
      p.on ||= st.id === cardId;
    } else out.push({ ...st, tos: [st.to], bar, on: st.id === cardId });
  }
  return out;
}
/** Where the card goes: a click or Enter picked its work, so it docks in the story; hover or focus floats it by its bar. */
export const cardHome = (pinned, picked) => (pinned && picked ? 'story' : 'float');

/** Rebuild the lanes; a focused bar that went (a step folded back into "+N" once the pick cleared) gives focus to its
 *  home, `home(id)`: the "+N" box now holding it. Esc, Enter or a click on the bar: focus never falls to the page. */
export function refocus(doc, rebuild, home) {
  const a = doc.activeElement; const id = a?.closest?.('.tl-bar')?.dataset.l;
  rebuild();
  if (id && !a.isConnected) home(id)?.focus();
}

/** A "+N" box's words: its count, then each picked step in it once, in order ("+4 ③④"). */
export const crowdText = (n, steps) => { const k = [...new Set(steps.map((q) => q.step))].sort((a, b) => a - b).map(circled).join(''); return k ? `${S.team.more(n)} ${k}` : S.team.more(n); };

export function openBar(q, rows, live, tail) {
  if (!live) return { state: tail, tip: false };
  const busy = rows.find((r) => r.name === q.to)?.line?.kind === 'running';
  return { state: (busy ? S.team.working : S.team.toAnswer)(tail), tip: busy };
}

/** Focus on a bar opens its card, unless the card is already its own or focus is only coming back to it (Esc). */
export const focusOpens = (id, cardId, returning) => !!id && id !== cardId && !returning;

/**
 * Tab while a card is pinned (Enter): from its bar into the card's button, from the button (Shift+Tab) back to the
 * bar, or on (Tab) to the next bar. `at`: 'bar' (the pinned one) or 'button'. Returns where focus goes, or null:
 * the browser's own order.
 */
export function cardTab({ at, shift, pinned, hasButton, hasNext }) {
  if (!pinned) return null;
  if (at === 'bar') return !shift && hasButton ? 'button' : null;
  return shift ? 'bar' : hasNext ? 'next' : null;
}
/**
 * @param {{ onWork, onOpen, canOpenWork?, fetchWindow? }} o fetchWindow({ from, to }): an earlier hour's
 *   { lanes: laneModel's shape (rows with `sid`), first } from GET /api/team?from=&to=
 */
export function createTeamView({ onWork, onOpen, canOpenWork = () => false, fetchWindow = null }) {
  const root = el('div', 'team-view');
  const names = el('div', 'tl-names');
  const time = el('div', 'tl-time'); time.tabIndex = 0; time.setAttribute('aria-label', S.team.lanes); // ← → and End scroll it
  const stage = el('div', 'tl-stage'); // as wide as the loaded hours: what scrolls
  const svg = svgEl('svg', { class: 'tl-svg' });
  const hide = { 'aria-hidden': 'true' }; // only the bars are for a screen reader: buttons that open their card
  const gFold = svgEl('g', hide, svg); const gAxis = svgEl('g', hide, svg); const gDots = svgEl('g', hide, svg);
  const gChain = svgEl('g', hide, svg); const gBars = svgEl('g', {}, svg); // the picked work's connectors, under its bars
  const gLeft = svgEl('g', hide, svg); // a picked step's number left of its box when its words didn't fit
  const gWaitText = svgEl('g', {}, svg); // "waiting on …": a button over any bar it crosses
  const gEdge = svgEl('g', {}, svg); // the loaded range's left end: loading, Retry, start of history
  const glow = el('div', 'tl-glow'); // the open boxes' ticks: HTML boxes (an animated SVG element repaints its whole SVG)
  stage.append(svg, glow); time.append(stage);
  const other = el('div', 'team-other');
  const empty = el('div', 'team-empty', S.team.empty);
  const card = el('div', 'tl-card'); card.id = 'tl-card'; card.hidden = true;
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', S.team.card.label);
  const chips = el('div', 'tl-chips'); chips.setAttribute('role', 'toolbar'); chips.setAttribute('aria-label', S.team.works);
  // the story under the lanes: the picked work's steps, and beside them (under them when narrow) the clicked bar's card
  const story = el('div', 'tl-story'); story.hidden = true;
  const sMain = el('div', 'tl-s-main'); sMain.setAttribute('aria-live', 'polite');
  const sWrap = el('div', 'tl-s-wrap'); sWrap.append(sMain); story.append(sWrap);
  root.append(chips, names, time, story, other, empty, card);
  // the pager sits in the flow's head, where a legend would be: ‹ range [Back to now →] ›
  const pager = el('div', 'team-pager');
  const earlier = el('button', 'tl-page', '‹'); earlier.type = 'button'; earlier.setAttribute('aria-label', S.team.earlier);
  const label = el('span', 'tl-window num');
  const toNow = el('button', 'tl-now', S.team.toNow); toNow.type = 'button';
  const later = el('button', 'tl-page', '›'); later.type = 'button'; later.setAttribute('aria-label', S.team.later);
  label.tabIndex = -1;
  pager.append(earlier, label, toNow, later);

  let sessions = null; let liveM = null; // the newest poll's sessions, and the live part's model from them
  let strip = liveOnly(); // the loaded hours (team-strip.js)
  let model = null; // the loaded hours merged: what is drawn
  let lay = null; // the strip laid out: axis, boxes, "+N" (paintTime); drawn near the visible range only
  let follow = true; // at the right end while live: follows now
  let ys = []; let height = 0; let shown = false;
  let busy = false; let loading = null; let failed = null; // an hour being fetched (one at a time); the one that failed
  let timer = null; let ticks = 0;
  const nameRows = new Map(); const dividers = new Map();
  const pulses = new Map(); // request id -> its tick box
  let picked = null; // the picked work's id
  let folded = new Map(); const mores = new Map(); // request id -> its "+N" box's key; that key -> the request ids in it
  let listing = null; // the "+N" box whose list the card shows
  let visIds = new Set(); // the requests drawn in the visible range: their works are the chips

  function nameRow(r) {
    let n = nameRows.get(r.name);
    if (!n) {
      const button = el('button', 'tl-name'); button.type = 'button';
      const head = el('span', 'tl-who'); const lbl = el('span', 'tl-label'); head.append(botDot(r.name), lbl);
      const line = el('span', 'tl-line2'); const line3 = el('span', 'tl-line2 tl-reports');
      button.append(head, line, line3);
      n = { button, label: lbl, line, line3, sid: r.sid };
      button.addEventListener('click', () => (canOpenWork(n.sid) ? onWork({ id: n.sid }) : onOpen(n.sid)));
      nameRows.set(r.name, n);
    }
    n.sid = r.sid;
    n.label.textContent = r.label;
    if (r.workerCount) n.label.append(el('span', 'tl-worker-count', workerSuffix(r.workerCount, root.clientWidth)));
    // many reports: "↙ N reports" is line 2, unless the bot is at work or waiting, which keeps line 2 (then line 3)
    const busy = ['working', 'running', 'waiting'].includes(r.line?.kind);
    const reports = r.reports ? S.team.reports(r.reports) : '';
    n.line.textContent = reports && !busy ? reports : r.line?.text ?? '';
    n.line3.textContent = busy ? reports : '';
    n.line3.hidden = !n.line3.textContent;
    n.line.classList.toggle('run', !(reports && !busy) && r.line?.kind === 'running'); // lit only while its agent runs
    const all = [r.line?.text, reports].filter(Boolean).join(' · ');
    n.button.title = all;
    n.button.setAttribute('aria-label', (canOpenWork(r.sid) ? S.team.rowOpen : S.team.rowTimeline)(r.name, all));
    return n.button;
  }
  function paintNames() {
    const kids = [];
    model.rows.forEach((r, i) => {
      if (r.divider) {
        if (!dividers.has(r.team)) dividers.set(r.team, el('div', 'tl-team', r.team));
        const t = dividers.get(r.team); t.style.top = `${ys[i] - ROW / 2 - DIVIDER}px`; kids.push(t);
      }
      const b = nameRow(r); b.style.top = `${ys[i] - ROW / 2}px`; kids.push(b);
    });
    if (names.children.length !== kids.length || kids.some((k, i) => names.children[i] !== k)) names.replaceChildren(...kids);
    names.style.height = `${height}px`;
  }

  // The time area keeps its elements by key and only moves what moved (a bar's end, its age): rebuilding the whole
  // SVG each second cost layout and style for every element. Layers keep dots under bars, waiting text on top.
  const kept = new Map(); let used = new Set();
  function at(layer, key, tag, attrs, text) {
    let n = kept.get(key);
    if (!n) { n = svgEl(tag, {}, layer); kept.set(key, n); }
    used.add(key);
    for (const [k, v] of Object.entries(attrs)) { const s = String(v); if (n.getAttribute(k) !== s) n.setAttribute(k, s); }
    if (text !== undefined && n.textContent !== text) n.textContent = text;
    return n;
  }
  function dropTime() { // the hours left: nothing of them stays
    closeCard();
    for (const n of kept.values()) n.remove();
    kept.clear(); lay = null;
    for (const b of pulses.values()) b.remove();
    pulses.clear();
  }

  /** The strip laid out (`lay`): its axis at a fixed px a ms (the view's width an hour of activity), every box and
   *  "+N". The scroll keeps its place by a time: what was in the middle stays there (or the right end, following). */
  function layout() {
    const narrow = root.clientWidth > 0 && root.clientWidth < NARROW;
    if (root.classList.contains('narrow') !== narrow) root.classList.toggle('narrow', narrow); // before measuring: it narrows the names
    const vw = time.clientWidth;
    if (!vw) return;
    const anchor = lay && !follow ? timeAt(lay.X, lay.from, lay.to, time.scrollLeft + vw / 2) : null;
    const { from, to } = model.window; const now = Date.now();
    const k = (vw - 14) / W_MS;
    const times = [...model.requests.flatMap((q) => [q.at, q.end ?? q.at]), ...model.dots.map((d) => d.at), ...(model.workers ?? []).flatMap(worker => [worker.at, worker.end])];
    const w0 = stripAxis(times, { from, to, k }).width;
    const L = Math.max(4, vw - 10 - w0); // fewer than a view's worth: kept at the right, now at its edge
    const fx = stripAxis(times, { from, to, k, left: L });
    const X = fx.x; const R = L + fx.width; const W = R + 10;
    const y = new Map(model.rows.map((r, i) => [r.name, ys[i]]));
    const byId = new Map(model.requests.map((q) => [q.id, q]));
    const inWork = (q) => picked != null && q.work === picked;
    const measure = measurer(root); const mw = (s, q) => textW(s, CW, measure && ((x) => measure(x, q)));
    const open = new Map(); // id -> its age's tail, while open now
    // a request sent before the loaded range has no box yet (it comes with its hour); its work's chip and "waiting on" still say it
    const shownReqs = model.requests.filter((q) => q.at >= from && y.has(q.to) && y.has(q.from)).map((q) => {
      const label = inWork(q) ? `${circled(q.step)} ${q.label}` : q.label;
      const mark = inWork(q) ? { mark: circled(q.step) } : {}; // in a "+N", its box makes room for the step's number
      if (!openNow(q, now)) return { ...q, label, tail: q.end - q.at >= 60e3 ? ` · ${dur(q.end - q.at)}` : '', ...mark };
      // likely done (team-model.js stageOf): a closed box's size, up to when its receiver went quiet; drawn dashed, unfilled
      if (q.stage?.kind === 'likely-done') return { ...q, label, end: Math.max(q.stage.since, q.at + 60e3), tail: '', ...mark };
      const age = openAge(q, now); open.set(q.id, age);
      // as wide as its words, like a closed box (the age goes first when cut); too near now for that, it starts earlier
      // (its send time is in its card), never squeezed against now
      const at = openStart(q.at, Math.min(narrow ? 96 : BAR_MAX, 18 + mw(label + age.tail, { bold: true })), { x: X, from, to, right: R });
      return { ...q, label, at, end: at, tail: age.tail, bold: true, ...mark };
    });
    const laid = barLayout(shownReqs, { x: X, left: L, right: R, cw: CW, maxW: narrow ? 96 : BAR_MAX, drift: narrow ? 30 : DRIFT, minW: MIN_W, keep: true, measure });
    const bars = laid.bars.map((b) => (b.text || !inWork(byId.get(b.id)) ? b : { ...b, text: circled(byId.get(b.id).step), place: 'left' })); // a picked step keeps its number
    const topOf = (row, lane) => y.get(row) - BAR - LANE_GAP / 2 + lane * (BAR + LANE_GAP);
    // "waiting on …" at the asker's row's right end (now), text only; a bar on the lower lane under it: it goes under the line
    const waits = [];
    for (const wt of waitLayout(model.requests.filter((q) => openNow(q, now) && q.stage?.kind !== 'likely-done'), { x: X, left: L })) {
      if (!y.has(wt.row) || !strip.live) continue;
      const yw = y.get(wt.row) + ROW / 2 - 9;
      const text = fitText(S.team.waitingOn(wt.names.map((n) => nameBeside(model.rows, wt.row, n)).join(', ')), Math.min(R - L - 4, WAIT_W), CW);
      const tw = textW(text, CW);
      const yt = text && laneTaken([...bars, ...laid.more], wt.row, 1, R - 4 - tw, R - 4) ? yw + 11 : yw - 4;
      if (text) waits.push({ row: wt.row, id: wt.lines.at(-1).id, yt, text, tw });
    }
    // every label's box: "waiting on …" and the picked work's always win; a closed box's text that would cross one (or
    // sit within a few px of another label) is not drawn, its card still says it. A box's words are measured (measurer), the rest estimated.
    const boxes = []; const box = (x0, x1, y0, y1, win, what) => boxes.push({ x0, x1, y0, y1, win, what });
    for (const w of waits) box(R - 4 - w.tw, R - 4, w.yt - 9, w.yt + 3, true);
    const geo = bars.map((b) => {
      const q = byId.get(b.id); const top = topOf(q.to, b.lane);
      const w = mw(b.text + b.tail, { bold: open.has(b.id) });
      if (b.text) box(b.place === 'left' ? b.x0 - 5 - w : b.x0 + 14, b.place === 'left' ? b.x0 - 5 : b.x0 + 14 + w, top, top + BAR, open.has(b.id) || inWork(q), { b, k: 'text' });
      return top;
    });
    const drop = new Set();
    clearLabels(boxes).forEach((kp, i) => { if (!kp && boxes[i].what) drop.add(`${boxes[i].what.b.id}:${boxes[i].what.k}`); });
    folded = new Map(laid.more.flatMap((m) => m.ids.map((id) => [id, `m:${m.row}:${m.ids[0]}`])));
    lay = { from, to, k, L, R, W, X, fx, y, byId, bars, more: laid.more, geo, drop, open, waits, topOf, mw, none: Boolean(!model.requests.length && !model.dots.length && !model.workers?.length) };
    svg.setAttribute('width', W); svg.setAttribute('height', height); svg.setAttribute('viewBox', `0 0 ${W} ${height}`);
    stage.style.width = `${W}px`; stage.style.height = `${height}px`;
    const want = follow ? W - vw : anchor != null ? X(anchor) - vw / 2 : time.scrollLeft;
    if (Math.abs(want - time.scrollLeft) > 0.5) { time.scrollLeft = want; if (aim != null) glide(aim); } // a smooth scroll under way goes on to its time
  }

  // Draw what is near the visible range (a quarter view each side) from `lay`: a scroll moves no box, it only adds the
  // ones coming into view and drops the ones gone far out of it.
  function draw() {
    if (!lay) return;
    const { L, R, X, fx, y, byId, bars, geo, drop, open, from, to } = lay;
    const sl = time.scrollLeft; const vw = time.clientWidth;
    const near = (x0, x1) => x1 >= sl - vw / 4 && x0 <= sl + 1.25 * vw;
    const seen = (x0, x1) => x1 >= sl && x0 <= sl + vw;
    const live = strip.live; const now = Date.now();
    const inWork = (q) => picked != null && q.work === picked;
    used = new Set();
    for (const [index, center] of ys.entries()) {
      const bottom = center + ROW / 2 + model.rows[index].workerHeight;
      at(gAxis, `h:${index}`, 'line', { x1: L, x2: R, y1: bottom, y2: bottom, class: 'tl-hair' });
    }
    workerDetails.clear();
    for (const box of workerBoxes(model, y, X, ROW, false)) {
      const { key, left, top, width, height, more, active, details } = box;
      workerDetails.set(key, details.map(workerDescription));
      const group = at(gBars, key, 'g', { class: `tl-worker${more ? ' overflow' : ''}`, 'data-worker': key,
        transform: `translate(${left} ${top})`, tabindex: 0, role: 'button', 'aria-label': more ? `${box.bot} workers` : workerDescription(details[0]) });
      const rect = at(group, `${key}:box`, 'rect', { width, height, rx: 3 });
      rect.style.fill = active ? `color-mix(in srgb, ${botColor(box.bot)} 18%, var(--bg))` : '';
      if (active) at(group, `${key}:tick`, 'rect', { class: 'tick', x: width - 2, width: 2, height });
      if (box.text) at(group, `${key}:label`, 'text', { x: 3, y: 8 }, box.text);
    }
    if (workerKey) fillWorker();
    if (lay.none) at(gAxis, 'none', 'text', { x: sl + vw / 2, y: (HEAD + height) / 2, class: 'tl-none', 'text-anchor': 'middle' }, live ? S.team.empty : S.team.emptyPast);
    // the axis: a band with "⋯14m" for each fold, a line and the time at each round time, now (or the end) at the end
    fx.folds.forEach((f, i) => { if (near(f.x0, f.x1)) at(gFold, `f:${i}:${f.a}`, 'rect', { x: f.x0 + 2, y: HEAD - 6, width: Math.max(0, f.x1 - f.x0 - 4), height: height - HEAD + 6, rx: 3, class: 'tl-fold' }); });
    const endT = live ? S.team.now : clock(to);
    const tk = [{ kind: 'end', x0: R - textW(endT, CW), x1: R, key: 'end', x: R, anchor: 'end', text: endT }];
    // the loaded range's left end: loading the hour before, it failed (Retry), or the start of ARI's records
    const edge = loading && loading.to <= from ? S.team.loading(clock(loading.from), clock(loading.to))
      : failed && failed.to <= from ? S.team.loadFailed(clock(failed.from), clock(failed.to)) : atStart(strip, now) ? S.team.start : null;
    if (edge) {
      const cls = loading ? 'tl-edge load' : failed ? 'tl-edge fail' : 'tl-edge start';
      at(gEdge, 'e:l', 'line', { x1: L, x2: L, y1: HEAD - 16, y2: height, class: cls });
      const retryShown = (failed && !loading) || (loading && retrying); // pressed, Retry stays (busy) while the hour loads: focus stays on it
      const tw = textW(edge, CW); tk.push({ kind: 'end', x0: L, x1: L + 6 + tw + (retryShown ? textW(S.team.retry, CW) + 10 : 0), key: 'e:t', skip: true }); // 10 px mono: CW over-measures it a little, a gap before Retry
      at(gEdge, 'e:t', 'text', { x: L + 5, y: HEAD - 10, class: `${cls} tl-edge-t` }, edge);
      if (retryShown) {
        const rx = L + 5 + tw + 6; const rw = textW(S.team.retry, CW * 0.95);
        at(gEdge, 'e:r', 'text', { x: rx, y: HEAD - 10, class: `tl-edge-retry${loading ? ' busy' : ''}`, role: 'button', tabindex: 0, 'aria-disabled': String(Boolean(loading)) }, S.team.retry);
        at(gEdge, 'e:rr', 'rect', { x: rx - 3, y: HEAD - 21, width: rw + 6, height: 15, rx: 3, class: 'tl-edge-ring' }); // after Retry: its focus ring (CSS +)
      }
    }
    const step = tickStep(lay.k);
    for (const r of roundTimes(from, to, step)) {
      const f = fx.folds.find((g) => g.a < r.t && r.t < g.b);
      if (f && !r.midnight) continue; // inside a fold: its band, no time
      const x = f ? f.x1 : X(r.t);
      if (!near(x - 60, x + 60)) continue;
      if (r.midnight) { // a full-height line and the date, the only bold label
        at(gFold, `m:${r.t}`, 'line', { x1: x, x2: x, y1: HEAD - 16, y2: height, class: 'tl-midnight' });
        const text = day(r.t); tk.push({ kind: 'end', x0: x + 3, x1: x + 3 + textW(text, CW), key: `t:${r.t}`, x: x + 3, anchor: 'start', text, date: true });
      } else {
        if (x > L + 1) at(gFold, `g:${r.t}`, 'line', { x1: x, x2: x, y1: HEAD - 6, y2: height, class: 'tl-grid' });
        const text = clock(r.t); tk.push({ kind: 'time', x0: x + 3, x1: x + 3 + textW(text, CW), key: `t:${r.t}`, x: x + 3, anchor: 'start', text });
      }
    }
    fx.folds.forEach((f, i) => {
      if (!near(f.x0, f.x1)) return;
      const text = S.team.idle(Math.round(f.idle / 60e3)); const tw = textW(text, CW);
      const last = f.b === to; const x = last ? f.x0 - 2 : (f.x0 + f.x1) / 2; // idle up to the end: its "⋯14m" goes left of the band
      tk.push({ kind: 'fold', x0: last ? x - tw : x - tw / 2, x1: last ? x : x + tw / 2, key: `f:${i}:${f.a}:t`, x, anchor: last ? 'end' : 'middle', text, fold: true });
    });
    tk.sort((a, b) => a.x0 - b.x0);
    axisKeep(tk).forEach((kp, i) => {
      const t = tk[i]; if (!kp || t.skip) return;
      at(gFold, t.key, 'text', { x: t.x, y: HEAD - 10, class: `tl-tick${t.fold ? ' tl-fold-t' : ''}${t.date ? ' tl-date' : ''}`, 'text-anchor': t.anchor }, t.text);
    });
    for (const d of model.dots) {
      if (!y.has(d.from) || d.at < from) continue;
      const cx = X(d.at); if (!near(cx, cx)) continue;
      const dot = at(gDots, `d:${d.id}`, 'circle', { cx, cy: y.get(d.from) + ROW / 2 - 5, r: 1.6, class: 'tl-dot' });
      at(dot, `d:${d.id}:t`, 'title', {}, d.title);
    }
    const ids = new Set(); // drawn in the visible range: the chips
    const tips = new Set(); const rm = reduced();
    bars.forEach((b, i) => {
      if (!near(b.x0, b.x1)) return;
      const q = byId.get(b.id); const o = open.get(b.id);
      if (seen(b.x0, b.x1)) ids.add(q.id);
      const top = geo[i]; const mid = BAR / 2; const k = `b:${q.id}`;
      // a <title> only when the label was dropped (the card is the tooltip otherwise); a screen reader always gets the label first
      const ob = o ? openBar(q, model.rows, live, o.tail.slice(3)) : null;
      // placed by its transform (the one attribute a tick changes); what is in it is drawn from its own left end
      const g = at(gBars, k, 'g', { class: `tl-bar k-${q.kind}${o ? ' open' : ''}${!o && q.stage?.kind === 'likely-done' ? ' likely' : ''}${q.id === cardId ? ' hot' : ''}${inWork(q) ? ' in' : ''}`, 'data-l': q.id, role: 'button', tabindex: 0,
        transform: `translate(${b.x0} ${top})`,
        'aria-label': `${q.label} · ` + S.team.barTitle(q.from, q.to, S.team.card.kind[q.kind], q.subject, clock(q.at), stageTitle(q) ?? ob?.state ?? null, q.expired),
        'aria-pressed': String(inWork(q)) });
      at(g, `${k}:u`, 'rect', { width: b.x1 - b.x0, height: BAR, rx: 4, class: 'tl-back' }); // opaque: a connector passes behind
      const rect = at(g, `${k}:r`, 'rect', { width: b.x1 - b.x0, height: BAR, rx: 4 });
      // CSSOM, not a style attribute: the app's CSP (default-src 'self') drops inline style attributes
      const fill = o ? `color-mix(in srgb, ${botColor(q.to)} 18%, transparent)` : '';
      if (rect.style.fill !== fill) { rect.style.fill = fill; rect.style.stroke = o ? botColor(q.to) : ''; }
      if (b.dot) { const dot = at(g, `${k}:d`, 'circle', { cx: 7, cy: mid, r: 3 }); if (!dot.style.fill) dot.style.fill = botColor(q.from); }
      const tip = droppedTitle(b, q, drop);
      if (tip) at(g, `${k}:t`, 'title', {}, `${tip} · ${clock(q.at)}`);
      else {
        if (b.place === 'left') { const lw = lay.mw(b.text, { bold: true }); at(gLeft, `${k}:Lb`, 'rect', { x: b.x0 - 7 - lw, y: top, width: lw + 4, height: BAR, class: 'tl-left-back' }); } // a connector passes behind
        const t = b.place === 'left' ? at(gLeft, `${k}:L`, 'text', { x: b.x0 - 5, y: top + mid + 4, 'text-anchor': 'end', class: `tl-bt on halo${inWork(q) ? ' in' : ''}`, 'data-l': q.id })
          : at(g, `${k}:l`, 'text', { x: 14, y: mid + 4, class: `tl-bt${o ? ' on' : ''}` });
        const tc = `tl-tail${o?.warn ? ' warn' : ''}`;
        if (t.firstChild?.nodeValue !== b.text || t.childNodes.length !== (b.tail ? 2 : 1) || (b.tail && (t.lastChild.textContent !== b.tail || t.lastChild.getAttribute('class') !== tc))) { // the label, then " · 3m" faint
          t.replaceChildren(b.text);
          if (b.tail) { const ts = svgEl('tspan', { class: tc }, t); ts.textContent = b.tail; }
        }
      }
      if (o) { // the tick inside its right end: pulsing a few times while its bot is at work (live), else still
        tips.add(q.id);
        if (!pulses.has(q.id)) { const p = el('span', 'tl-cap'); p.style.background = botColor(q.to); pulses.set(q.id, p); glow.append(p); }
        const p = pulses.get(q.id); p.style.left = `${b.x1 - 4}px`; p.style.top = `${top + 1.5}px`;
        p.classList.toggle('pulse', Boolean(ob?.tip) && !rm);
      }
    });
    // a row's crowd: one "+N" box, a press lists them in the card
    const crowdSteps = []; // the picked work's steps in a "+N": their connectors end at that box
    for (const m of lay.more) {
      if (!near(m.x0, m.x1)) continue;
      const k = `m:${m.row}:${m.ids[0]}`; const top = lay.topOf(m.row, m.lane);
      if (seen(m.x0, m.x1)) for (const id of m.ids) ids.add(id);
      const steps = m.ids.map((id) => byId.get(id)).filter(inWork); // the picked steps in it: full strength, "+4 ③④"
      const text = crowdText(m.ids.length, steps);
      const mw = Math.max(m.x1 - m.x0, textW(text, CW) + 12);
      const g = at(gBars, k, 'g', { class: `tl-crowd${k === listing ? ' hot' : ''}${steps.length ? ' in' : ''}`, 'data-m': k, role: 'button', tabindex: 0, transform: `translate(${m.x0} ${top})`,
        'aria-label': S.team.moreReqs(m.ids.length), 'aria-haspopup': 'dialog' });
      at(g, `${k}:r`, 'rect', { width: mw, height: BAR, rx: 4 });
      at(g, `${k}:l`, 'text', { x: mw / 2, y: BAR / 2 + 4, 'text-anchor': 'middle', class: 'tl-bt' }, text);
      for (const st of steps) crowdSteps.push({ id: st.id, step: st.step, from: st.from, to: st.to, x0: m.x0, x1: m.x0 + mw, y: top + BAR / 2, y0: top, y1: top + BAR });
      at(g, `${k}:t`, 'title', {}, m.ids.map((id) => { const q = byId.get(id); return `${clock(q.at)} ${q.from} → ${q.to} · ${cleanTitle(q.subject)}`; }).join('\n'));
      mores.set(k, m.ids);
    }
    // "waiting on …" only while now is in view: a "now" fact over past time misleads (the row's line 2 still says it)
    if (seen(R - 1, R)) {
      for (const w of lay.waits) {
        const t = at(gWaitText, `wt:${w.row}`, 'text', { x: R - 4, y: w.yt, class: 'tl-wt', 'text-anchor': 'end', role: 'button', tabindex: 0, 'data-w': w.id }, w.text);
        t.setAttribute('aria-label', w.text);
      }
    }
    svg.classList.toggle('picking', picked != null);
    if (picked != null) { // the picked work's steps, joined in order
      const mine = bars.flatMap((b, i) => { const q = byId.get(b.id); return inWork(q) ? [{ ...b, step: q.step, from: q.from, to: q.to, y: geo[i] + BAR / 2, y0: geo[i], y1: geo[i] + BAR }] : []; });
      for (const c of chainPaths([...mine, ...crowdSteps])) at(gChain, `c:${c.id}`, 'path', { d: c.d, class: 'tl-chain' });
    }
    for (const q of model.requests) if (openNow(q, now)) ids.add(q.id); // open work anywhere loaded: its chip leads
    visIds = ids;
    for (const [k, n] of kept) if (!used.has(k)) { n.remove(); kept.delete(k); }
    for (const k of mores.keys()) if (!used.has(k)) mores.delete(k);
    for (const [id, p] of pulses) if (!tips.has(id)) { p.remove(); pulses.delete(id); }
    if (listing) { if (mores.has(listing)) fillList(); else closeCard(); }
    else if (cardId) { if (kept.has(`b:${cardId}`) || (folded.has(cardId) && kept.has(folded.get(cardId)))) fillCard(); else closeCard(); }
  }
  function paintTime() { layout(); draw(); }

  // ---- the detail card: one at a time, anchored to its bar, filled from the window's model ----
  let cardId = null; let pinned = false; let openT = 0; let closeT = 0; let cardKey = '';
  const barOf = (id) => kept.get(`b:${id}`);
  const anchorOf = (id) => barOf(id) ?? kept.get(folded.get(id)); // a request folded into "+N": the card goes by that box
  function fillCard() {
    const q = model?.requests.find((r) => r.id === cardId);
    const g = anchorOf(cardId);
    if (!q || !g) { closeCard(); return; }
    // the card tells how the request stands now: working only while its bot's agent runs (the newest live rows)
    const c = cardOf(q, model.window, Date.now(), (liveM ?? model).rows.find((r) => r.name === q.to)?.line?.kind === 'running');
    const key = JSON.stringify([q, c]);
    if (key !== cardKey) { // the age ticks once a minute: the card is built again only when what it says changed
      cardKey = key;
      const C = S.team.card;
      const dim = (edge) => (edge ? [el('span', 'tl-c-edge', ` ${C[edge]}`)] : []);
      const who = (name) => [botDot(name), el('b', '', model.rows.find((r) => r.name === name)?.label ?? name)];
      const st = el('span', `tl-c-st ${c.state}${c.pulse ? ' pulse' : ''}`); st.append(el('i'), c.state === 'done' ? C.done : C[c.state](c.age));
      const sg = q.stage && q.stage.kind !== 'done' ? q.stage : null; // the stage replaces the status word while open
      const head = el('div', 'tl-c-head'); head.append(...who(q.from), ' → ', ...who(q.to), el('span', 'tl-c-kind', C.kind[q.kind]), ...(sg ? [] : [st]));
      const times = el('div', 'tl-c-time num'); times.append(`${C.sent} `, el('b', '', clock(q.at)), ...dim(c.sent.edge));
      if (c.back) times.append(` → ${C.back} `, el('b', '', clock(c.back.at)), ` · ${c.back.took}`);
      else if (q.closeBy === 'item') times.append(` · ${C.itemClosed(clock(q.end))}`);
      else times.append(` · ${c.expired ? C.noReply : C.noReplyYet}`);
      const title = q.end == null ? openTitle(q) : q.subject;
      const kids = [head, el('div', 'tl-c-title', title)];
      if (title !== q.subject) kids.push(el('div', 'tl-c-body', q.subject));
      if (sg) kids.push(stageBlock(sg, (n) => model.rows.find((r) => r.name === n)?.label ?? n));
      const steps = sg?.source === 'chain' ? model.works?.[q.work]?.steps ?? [] : [];
      if (steps.length) { // the chain, numbered, then where it stands now: the one ink row
        const nameOf = (n) => model.rows.find((r) => r.name === n)?.label ?? n;
        const ol = el('ol', 'tl-c-chain');
        const row = (n, text, t, cls = '') => { const li = el('li', cls); li.append(el('span', 'num', String(n)), el('span', 'tx', text), el('span', 'num', clock(t))); ol.append(li); };
        for (const x of steps) row(x.step, `${nameOf(x.from)} → ${nameOf(x.to)} · ${x.subject}`, x.at);
        row(Math.max(...steps.map((x) => x.step)) + 1, `${nameOf(sg.bot)} · ${sg.label}`, sg.since, 'cur');
        kids.push(ol);
      }
      if (q.body) kids.push(el('div', 'tl-c-body', q.body));
      kids.push(times);
      if (c.back) {
        const rp = el('div', 'tl-c-reply'); const h = el('div', 'tl-c-rh', C.replied(model.rows.find((r) => r.name === c.back.from)?.label ?? c.back.from, clock(c.back.at)));
        h.append(...dim(c.back.edge)); rp.append(h);
        if (c.back.excerpt) rp.append(el('div', 'tl-c-rx', c.back.excerpt));
        kids.push(rp);
      }
      const foot = el('div', 'tl-c-foot');
      if (q.sid) { const go = el('button', 'tl-c-open', C.open); go.type = 'button'; go.addEventListener('click', () => { closeCard(); onOpen(q.sid); }); foot.append(go); } // the opened run takes focus (app.js)
      foot.append(el('span', 'tl-c-esc', sg ? `${C.openFor(c.age)} · ${C.from(sg.basis ? `${sg.source} + ${sg.basis}` : sg.source)}` : C.esc));
      card.replaceChildren(...kids, foot);
    }
    placeCardBy(g);
  }
  /** A bar's state for a screen reader, as its card says it: "now at Reviewer · waiting: merge", "likely done, no
   *  reply yet"; null without a stage (an older model) or once closed. */
  function stageTitle(q) {
    const sg = q.stage; if (!sg || sg.kind === 'done') return null;
    return sg.kind === 'likely-done' ? S.team.likelyTitle : S.team.nowTitle(model.rows.find((r) => r.name === sg.bot)?.label ?? sg.bot, sg.label);
  }
  /** An open request's stage on its card: "Now at Reviewer · waiting: merge" (a dashed ring and "Likely done · no
   *  reply" once quiet), then the line it was told from: its item, its handoff, the receiver's turn. */
  function stageBlock(sg, nameOf) {
    const C = S.team.card; const bot = nameOf(sg.bot);
    const line = el('div', `tl-c-stage k-${sg.kind}`); line.append(el('i', 'tl-c-g'), sg.kind === 'likely-done' ? C.likely : C.now(bot, sg.label));
    const ev = sg.item ? [C.since(clock(sg.since)), C.item(bot, sg.item.title, C.itemStatus[sg.item.status] ?? sg.item.status)]
      : sg.kind === 'unread' ? [C.unread(clock(sg.since))]
        : sg.kind === 'likely-done' ? [C.quiet(bot, clock(sg.since)), sg.label.replace(/, .*$/, '')]
          : [C.since(clock(sg.since))];
    if (sg.via) ev.push(C.via(nameOf(sg.via)));
    const b = el('div', 'tl-c-sb'); b.append(line, el('div', 'tl-c-ev', ev.join(' · ')));
    return b;
  }
  /** The card by its box (`g`), or docked in the story under the lanes: picked by a click or Enter, never over the picked bars. */
  function placeCardBy(g, float = false) {
    card.hidden = false;
    const docked = !float && cardHome(pinned, picked != null) === 'story';
    card.classList.toggle('docked', docked);
    if (docked) { if (card.parentNode !== sWrap) sWrap.append(card); card.style.left = card.style.top = card.style.width = ''; return; }
    if (card.parentNode !== root) root.append(card);
    // see placeCard; CSSOM only (the CSP)
    const r = g.querySelector('rect').getBoundingClientRect(); const box = root.getBoundingClientRect(); const lanes = time.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const w = placeCard({ bar: r, root: box, lanes, h: 0, vh: 0, vw }).w; card.style.width = `${w}px`;
    const p = placeCard({ bar: r, root: box, lanes, h: card.offsetHeight, vh: window.innerHeight, vw });
    card.style.left = `${p.left}px`; card.style.top = `${p.top}px`;
  }
  function openCard(id, pin = false) {
    clearTimeout(openT); clearTimeout(closeT);
    if (cardId !== id) { closeCard(); cardId = id; barOf(id)?.classList.add('hot'); barOf(id)?.setAttribute('aria-describedby', card.id); }
    pinned = pin || pinned;
    fillCard();
    if (model) paintStory(); // the step in bold is the card's
  }
  /** A "+N" box's list: a row per request in it (its time, sender → receiver, name); a row picks its work and shows its card. */
  function fillList() {
    const g = kept.get(listing); const ids = mores.get(listing) ?? [];
    const qs = ids.map((id) => model.requests.find((r) => r.id === id)).filter(Boolean).sort((a, b) => (b.work === picked) - (a.work === picked));
    const key = JSON.stringify(['list', listing, picked, qs.map((q) => [q.id, q.end, q.subject, q.workName, q.stage?.item?.title])]);
    if (key !== cardKey) {
      cardKey = key;
      const list = el('div', 'tl-c-list'); list.setAttribute('role', 'list');
      for (const q of qs) {
        const b = el('button', 'tl-c-item'); b.type = 'button'; b.dataset.f = q.id; b.setAttribute('role', 'listitem');
        const who = (n) => model.rows.find((r) => r.name === n)?.label ?? n;
        const own = q.end == null ? openTitle(q) : cleanTitle(q.subject); const mine = picked != null && q.work === picked;
        if (mine) b.classList.add('in');
        b.append(el('span', 'num', clock(q.at)), ' ', botDot(q.from), who(q.from), ' → ', botDot(q.to), who(q.to), el('span', 'tl-c-iname', mine ? `${circled(q.step)} ${own}` : own));
        if (q.end != null && q.workName && cleanTitle(q.workName) !== own) b.append(el('span', 'tl-c-iwork', `· ${cleanTitle(q.workName)}`));
        b.addEventListener('click', () => { const id = q.id; closeCard(); pickBar(id); returning = true; homeOf(id, mores, kept)?.focus(); returning = false; }); // the list is gone: focus to its bar or "+N"
        list.append(b);
      }
      const foot = el('div', 'tl-c-foot'); foot.append(el('span', 'tl-c-esc', S.team.card.esc));
      keepFocus(card, () => card.replaceChildren(el('div', 'tl-c-head', S.team.moreReqs(qs.length)), list, foot));
    }
    placeCardBy(g, true);
  }
  function openList(k) {
    if (listing === k) { closeCard(); return; }
    closeCard(); listing = k; pinned = true; kept.get(k)?.classList.add('hot');
    fillList();
    card.querySelector('.tl-c-item')?.focus();
  }
  const workerDetails = new Map();
  let workerKey = null;
  function fillWorker() {
    const details = workerDetails.get(workerKey);
    if (!details) { closeCard(); return; }
    const next = JSON.stringify(details);
    if (cardKey !== next) {
      cardKey = next;
      card.setAttribute('aria-label', 'Worker detail');
      card.replaceChildren(...details.map(text => el('div', 'tl-c-time', text)), el('div', 'tl-c-esc', S.team.card.esc));
    }
    placeCardBy(kept.get(workerKey), true);
  }
  function pickWorker(event) {
    const key = event.target.closest('[data-worker]')?.dataset.worker;
    if (!key || moved || (event.key && !['Enter', ' '].includes(event.key))) return;
    event.preventDefault();
    const toggle = workerKey === key;
    closeCard();
    if (!toggle) { workerKey = key; pinned = true; fillWorker(); }
  }
  gBars.addEventListener('click', pickWorker);
  gBars.addEventListener('keydown', pickWorker);
  function closeCard() {
    workerKey = null; card.setAttribute('aria-label', S.team.card.label);
    clearTimeout(openT); clearTimeout(closeT);
    if (cardId) { barOf(cardId)?.classList.remove('hot'); barOf(cardId)?.removeAttribute('aria-describedby'); }
    if (listing) kept.get(listing)?.classList.remove('hot');
    cardId = null; listing = null; pinned = false; cardKey = ''; card.hidden = true; card.replaceChildren();
    if (model) paintStory();
  }
  // the pointer left bar and card: close soon, unless pinned or its bar has focus (a tap focuses it)
  const soonClose = () => { clearTimeout(openT); if (!pinned && barOf(cardId) !== document.activeElement) { clearTimeout(closeT); closeT = setTimeout(closeCard, CLOSE_MS); } };
  const barAt = (n) => n?.closest?.('.tl-bar')?.dataset.l ?? null;
  const moreAt = (n) => n?.closest?.('.tl-crowd')?.dataset.m ?? null;
  gBars.addEventListener('pointerover', (e) => {
    const id = barAt(e.target);
    if (!id || pinned || drag) return;
    clearTimeout(closeT);
    if (id !== cardId) { clearTimeout(openT); openT = setTimeout(() => openCard(id), OPEN_MS); }
  });
  gBars.addEventListener('pointerout', (e) => { if (barAt(e.relatedTarget) !== barAt(e.target) && !card.contains(e.relatedTarget)) soonClose(); });
  card.addEventListener('pointerenter', () => clearTimeout(closeT));
  card.addEventListener('pointerleave', (e) => { if (barAt(e.relatedTarget) !== cardId) soonClose(); });
  let returning = false; // Esc gives focus back to the bar: that focus must not open the card again
  gBars.addEventListener('focusin', (e) => { const id = barAt(e.target); if (focusOpens(id, cardId, returning)) { pinned = false; openCard(id); } });
  gBars.addEventListener('focusout', (e) => { if (!pinned && !card.contains(e.relatedTarget) && !barAt(e.relatedTarget)) closeCard(); });
  gBars.addEventListener('keydown', (e) => {
    const id = barAt(e.target);
    if (id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickBar(id); }
    const m = moreAt(e.target);
    if (m && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openList(m); }
    const go = card.querySelector('.tl-c-open');
    if (e.key === 'Tab' && id === cardId && cardTab({ at: 'bar', shift: e.shiftKey, pinned, hasButton: !!go }) === 'button') { e.preventDefault(); go.focus(); }
  });
  card.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || !e.target.closest?.('.tl-c-open')) return;
    const bars = [...gBars.querySelectorAll('.tl-bar')]; const b = barOf(cardId); const next = bars[bars.indexOf(b) + 1];
    const to = cardTab({ at: 'button', shift: e.shiftKey, pinned, hasNext: !!next });
    if (to) { e.preventDefault(); (to === 'bar' ? b : next).focus(); }
  });
  root.addEventListener('keydown', (e) => { // Esc: the card closes and the pick clears, focus stays on its bar (or goes back to it from the card or a step)
    if (e.key !== 'Escape' || (!workerKey && !cardId && !listing && picked == null)) return;
    e.preventDefault();
    const g = barOf(cardId) ?? kept.get(listing ?? folded.get(cardId)); const inCard = card.contains(document.activeElement) || story.contains(document.activeElement); // the docked card, a step: both go
    closeCard(); pick(null); if (inCard) { returning = true; g?.focus(); returning = false; }
  });
  // ---- picking a work: no request, only the window's model drawn again ----
  function repaint() { if (model?.rows.length && !document.hidden) { paintTime(); paintStory(); paintChips(); } }
  function pick(id) {
    if (picked === id) return;
    picked = id;
    refocus(document, repaint, (q) => homeOf(q, mores, kept)); // the bar is gone: its "+N", not a bar (no card opens)
  }
  /** A click or Enter on a bar: pins its card and picks its work; on the pinned bar of the picked work, clears both. */
  function pickBar(id) {
    const q = model?.requests.find((r) => r.id === id);
    if (!q) return;
    if (picked === q.work && cardId === id && pinned) { closeCard(); pick(null); return; }
    const was = picked; picked = q.work; // first: the card docks in the story only with a work picked
    openCard(id, true); if (was !== picked) repaint();
  }
  gBars.addEventListener('click', (e) => { const id = barAt(e.target); const m = moreAt(e.target); if (moved) return; if (id) pickBar(id); else if (m) openList(m); });
  time.addEventListener('click', (e) => { if (!barAt(e.target) && !moreAt(e.target) && !e.target.closest?.('[data-w], .tl-edge-retry') && !moved) { if (pinned) closeCard(); pick(null); } }); // empty lane space: the pick and its card

  const dur = (ms) => (ms < 60e3 ? '<1m' : ago(ms));
  // an open work's stage: its latest open step's (/api/team 0.33.9+), null when none is known
  const workStage = (w) => { for (const st of [...w.steps].reverse()) { const sg = st.end == null ? model.requests.find((q) => q.id === st.id)?.stage : null; if (sg && sg.kind !== 'done') return sg; } return null; };
  let storyKey = '';
  function paintStory() {
    const w = picked != null ? model.works?.[picked] : null;
    story.hidden = !w;
    if (!w) { if (storyKey) { storyKey = ''; sMain.replaceChildren(); } return; }
    const now = Date.now(); const key = JSON.stringify([w, workStage(w), Math.floor(now / 60e3), cardId]); // an open step's age is to now, whatever hours are loaded
    if (key === storyKey) return;
    storyKey = key;
    const T = S.team.story;
    const name = (n) => model.rows.find((r) => r.name === n)?.label ?? n;
    const head = el('div', 'tl-s-head'); const ws = w.end == null ? workStage(w) : null;
    head.append(el('b', '', w.name), ws ? ' · ' : w.end == null ? T.open : T.done(dur(w.end - w.at)));
    if (ws) head.append(el('span', `tl-s-st k-${ws.kind}`, ws.kind === 'likely-done' ? T.likely : ws.label)); // in place of "in progress", the OPEN row's colours
    const steps = el('ol', 'tl-s-steps'); steps.setAttribute('aria-label', T.label);
    steps.append(...storyRows(w, model.requests, cardId).map((st) => {
      const li = el('li');
      // a step with its bar in the window is a button: its card takes the place of the one shown, its line goes bold
      const row = st.bar ? el('button', `tl-s-step${st.on ? ' on' : ''}`) : li;
      if (st.bar) { row.type = 'button'; row.dataset.f = st.id; if (st.on) row.setAttribute('aria-current', 'step'); row.addEventListener('click', () => openCard(st.id, true)); li.append(row); }
      row.append(el('span', 'tl-s-n', circled(st.step)), el('span', 'num', clock(st.at)), ' · ', botDot(st.from), name(st.from), ' → ', ...st.tos.flatMap((t, i) => [i ? ', ' : '', botDot(t), name(t)]),
        `: ${st.subject} · `, el('span', 'num', st.end == null ? dur(now - st.at) : dur(st.end - st.at)));
      return li;
    }));
    const kids = [head, steps];
    if (w.end != null && w.steps.some((st) => !st.expired)) kids.push(el('div', 'tl-s-end', T.back(name(w.from), clock(w.end))));
    keepFocus(sMain, () => sMain.replaceChildren(...kids)); // a step just clicked keeps focus
  }
  // the works of the visible range (and every open one loaded) as chips over the lanes, one per work, open ones first, then the newest, on one row: the
  // rest behind "+N". A broadcast says how many it went to ("→5"); with two projects or more each says its own, faint
  let allChips = false; let chipsKey = '';
  function paintChips() {
    const seen = new Set(); const ws = [];
    for (const q of model.requests) if (visIds.has(q.id) && !seen.has(q.work) && model.works?.[q.work]) { seen.add(q.work); ws.push(model.works[q.work]); }
    ws.sort((a, b) => (a.end == null ? 0 : 1) - (b.end == null ? 0 : 1) || b.at - a.at);
    const width = root.clientWidth;
    const projects = new Set(ws.map((w) => w.project).filter(Boolean)).size > 1;
    const key = JSON.stringify([ws.map((w) => [w.id, w.name, w.from, w.end == null, w.to, w.project]), projects, picked, allChips, width]);
    if (key === chipsKey) return;
    chipsKey = key;
    chips.hidden = !ws.length;
    const twins = new Set(ws.filter((w, i) => ws.findIndex((o) => o.name === w.name) !== i).map((w) => w.name)); // two works, one name: each says its sender
    const extra = (w) => [...(w.to > 1 ? [S.team.to(w.to)] : []), ...(twins.has(w.name) ? [model.rows.find((r) => r.name === w.from)?.label ?? w.from] : []), ...(projects && w.project ? [w.project] : [])];
    const chipW = (w) => Math.min(CHIP_MAX, textW([w.name, ...extra(w)].join('  '), CW) + 22); // 22: its padding and border
    let room = width - 48; let n = ws.length; // 48: room for "+N"
    if (!allChips) for (let i = 0; i < ws.length; i++) { room -= chipW(ws[i]) + 6; if (room < 0) { n = Math.max(1, i); break; } }
    const kids = ws.slice(0, n).map((w) => {
      const b = el('button', `tl-chip${w.end == null ? ' open' : ''}`); b.type = 'button';
      // the name is cut by CSS (max-width, ellipsis); the receiver count and project stay whole after it
      b.append(el('span', 'tl-chip-t', w.name), ...extra(w).map((x) => el('span', 'tl-chip-n', x)));
      b.title = [w.name, ...extra(w)].join(' · '); b.dataset.f = w.id; b.setAttribute('aria-pressed', String(w.id === picked));
      b.addEventListener('click', () => { // an open work's chip scrolls to its newest open box too
        closeCard(); const on = picked !== w.id; pick(on ? w.id : null);
        const q = on && w.end == null ? model.requests.findLast((r) => r.work === w.id && openNow(r, Date.now())) : null;
        if (q) scrollToReq(q.id);
      });
      return b;
    });
    if (n < ws.length || allChips) {
      const more = el('button', 'tl-chip tl-more', allChips ? S.team.fewer : S.team.more(ws.length - n)); more.type = 'button';
      more.setAttribute('aria-expanded', String(allChips)); more.dataset.f = '+';
      more.addEventListener('click', () => { allChips = !allChips; paintChips(); });
      kids.push(more);
    }
    chips.classList.toggle('all', allChips);
    keepFocus(chips, () => chips.replaceChildren(...kids)); // Enter or Esc on a chip keeps it focused
  }
  /** The header: the visible range ("13:52–now · live", "13:52–14:52 · past"), ‹ off at the start of history, › and
   *  "Back to now →" only scrolled back. */
  function paintHead() {
    const vw = time.clientWidth; const sl = time.scrollLeft;
    if (lay && vw) {
      const a = timeAt(lay.X, lay.from, lay.to, Math.max(lay.L, sl)); const b = timeAt(lay.X, lay.from, lay.to, Math.min(lay.R, sl + vw));
      const live = follow || (strip.live && (homing || sl + vw >= lay.R - 2)); // gliding home or now in view: live, never a past end past now
      label.textContent = rangeText(a, live ? Math.min(b, Date.now()) : b, live, Date.now());
    } else label.textContent = rangeText(Date.now() - W_MS, Date.now(), true, Date.now());
    toNow.hidden = follow; later.disabled = follow;
    earlier.disabled = !fetchWindow || (atStart(strip, Date.now()) && sl <= (lay?.L ?? 0) + 1);
    root.classList.toggle('past', !follow);
  }

  function show(next) {
    model = { ...next, rows: next.rows.map(row => ({ ...row, workerHeight: workerRows((next.workers ?? []).filter(worker => worker.bot === row.name)).height })) };
    ({ ys, height } = laneRows(model.rows));
    const has = model.rows.length > 0;
    names.hidden = time.hidden = !has; empty.hidden = has;
    other.replaceChildren(); other.hidden = !model.external.length;
    if (model.external.length) other.append(el('span', '', S.team.other), ...model.external.map((name) => el('span', 'team-external', name)));
    if (picked != null && !model.requests.some((q) => q.work === picked)) picked = null; // the work is not in the loaded hours
    if (has && !document.hidden) { paintNames(); paintTime(); paintStory(); paintChips(); } else story.hidden = chips.hidden = true;
    paintHead();
  }
  const withSid = (m) => ({ ...m, rows: m.rows.map((r) => ({ ...r, sid: r.sid ?? r.session?.id })) });
  /** The live part again from the newest poll: from the seam once an earlier hour is in, else the last hour. */
  function liveModel(now) { liveM = sessions ? withSid(laneModel(sessions, now, { from: liveFrom(strip, now) })) : null; }
  /** The loaded hours merged and drawn again (the live part slid to `now`). */
  function paint(now = Date.now()) {
    if (!shown || !liveM) return;
    if (follow) strip = trimLive(strip, now);
    if (lay && time.clientWidth) { // past 3 hours, the far ones a view or more out of view go (twice the prefetch's half view: no back and forth)
      const sl = time.scrollLeft; const vw = time.clientWidth;
      const a = sl - vw > lay.L ? timeAt(lay.X, lay.from, lay.to, sl - vw) : -Infinity; const b = sl + 2 * vw < lay.R ? timeAt(lay.X, lay.from, lay.to, sl + 2 * vw) : Infinity;
      strip = trim(strip, a, b, now);
    }
    if (!strip.live) follow = false;
    const { from, to } = range(strip, now);
    const parts = [...strip.past.map((p) => p.model), ...(strip.live ? [liveM] : [])];
    const m = mergeParts(parts, { from, to, live: strip.live }, now);
    show({ ...m, rows: liveM.rows });
    check(); seek();
  }

  // ---- the hours: the one before is fetched once the scroll nears the loaded range's left end (half a view), the
  // one after likewise once the live part was dropped; one fetch at a time, never the same hour twice at once, and a
  // failed hour only again by Retry ----
  const same = (a, b) => a && b && a.from === b.from && a.to === b.to;
  let lastLoad = { slot: null, at: 0 }; // an hour just fetched is not fetched again within 5 s (a guard against back and forth)
  const again = (s) => same(s, failed) || (same(s, lastLoad.slot) && Date.now() - lastLoad.at < 5e3);
  function check() {
    if (!fetchWindow || busy || !lay || document.hidden) return;
    const sl = time.scrollLeft; const vw = time.clientWidth; const now = Date.now();
    if (lay.L > sl - vw / 2 && !atStart(strip, now)) {
      if (strip.seam == null) { strip = { ...strip, seam: liveFrom(strip, now) }; liveModel(now); } // the live hour stops sliding: the hour before is one fixed hour
      const s = wantEarlier(strip, now); if (s && !again(s)) { void load(s); return; }
    }
    if (!strip.live && lay.R < sl + 1.5 * vw) {
      const s = wantLater(strip, now);
      if (s === 'live') { strip = addLive(strip); liveModel(now); paint(now); return; } else if (s && !again(s)) void load(s);
    }
  }
  async function load(slot) {
    busy = true; loading = slot; failed = null; lastLoad = { slot, at: Date.now() }; draw();
    const r = kept.get('e:r'); const hadFocus = Boolean(r) && document.activeElement === r;
    await new Promise((r) => setTimeout(r)); // a task between fetches: the page keeps answering while hours chain in
    let got = null;
    try { got = await fetchWindow(slot); } catch { /* the left end says it failed, with Retry */ }
    busy = false; loading = null;
    if (!shown) return;
    if (!got?.lanes) { failed = slot; goTo = null; retrying = false; draw(); paintHead(); return; } // Retry is the same element: focus stays
    const now = Date.now();
    const n = addSlot({ ...strip, first: got.first ?? strip.first }, { ...slot, model: withSid(got.lanes) }, now);
    strip = n ?? { ...strip, first: got.first ?? strip.first }; // not next to the range any more (back to now meanwhile): dropped
    if (n) liveModel(now); // the seam may be new
    retrying = false; paint(now);
    if (hadFocus && !kept.get('e:r')?.isConnected) time.focus({ preventScroll: true }); // it loaded, Retry went: focus to the lanes, not the page
  }
  let retrying = false;
  const retryNow = () => { if (loading) return; failed = null; retrying = true; lastLoad = { slot: null, at: 0 }; check(); };
  gEdge.addEventListener('click', (e) => { if (e.target.closest?.('.tl-edge-retry')) retryNow(); });
  gEdge.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('.tl-edge-retry')) { e.preventDefault(); retryNow(); } });

  /** Scroll to a request's box (a chip, "waiting on …"): its middle in the middle of the view. Sent before the loaded
   *  range (an ask open for hours): to the left end, so the hours before load one by one until its box is in. */
  let goTo = null;
  let aim = null; // where a smooth scroll is going, as a time: an hour joined or dropped meanwhile moves it, not the scroll's end
  function glide(t) {
    aim = t; const left = lay.X(t) - time.clientWidth / 2;
    time.scrollTo({ left, behavior: reduced() ? 'auto' : 'smooth' });
  }
  function scrollToReq(id) {
    goTo = id; seek();
  }
  function seek() {
    if (!goTo || !lay) return;
    const b = lay.bars.find((x) => x.id === goTo) ?? lay.more.find((m) => m.ids.includes(goTo));
    if (b) { goTo = null; glide(timeAt(lay.X, lay.from, lay.to, (b.x0 + b.x1) / 2)); return; }
    if (!fetchWindow || atStart(strip, Date.now()) || !model.requests.some((q) => q.id === goTo)) { goTo = null; return; }
    follow = false; stop(); time.scrollLeft = 0; check();
  }
  /** "waiting on …": picks the newest open request's work and scrolls to its box. */
  function waitPick(id) {
    const q = model?.requests.find((r) => r.id === id); if (!q) return;
    closeCard(); picked = null; pick(q.work); scrollToReq(id);
  }
  gWaitText.addEventListener('click', (e) => { const id = e.target.closest?.('[data-w]')?.dataset.w; if (id && !moved) waitPick(id); });
  gWaitText.addEventListener('keydown', (e) => { const id = e.target.closest?.('[data-w]')?.dataset.w; if (id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); waitPick(id); } });

  let homing = false; // End or "Back to now →" gliding to the right end
  function backToNow() {
    aim = null; goTo = null;
    if (strip.live) { follow = true; homing = true; time.scrollTo({ left: time.scrollWidth, behavior: reduced() ? 'auto' : 'smooth' }); run(); paintHead(); return; }
    dropTime(); strip = { ...liveOnly(), first: strip.first }; failed = null; follow = true; goTo = null;
    liveModel(Date.now()); paint(); run();
  }
  const page = (d) => { if (lay) glide(timeAt(lay.X, lay.from, lay.to, Math.min(lay.R, Math.max(lay.L, (aim != null ? lay.X(aim) : time.scrollLeft + time.clientWidth / 2) + d * time.clientWidth)))); };
  earlier.addEventListener('click', () => page(-1));
  later.addEventListener('click', () => page(1));
  toNow.addEventListener('click', backToNow);
  time.addEventListener('keydown', (e) => { // the lanes focused (or a box in them): ← → half a view, End back to now
    if (e.target.closest?.('[data-w], .tl-edge-retry')) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); page(e.key === 'ArrowLeft' ? -0.5 : 0.5); } else if (e.key === 'End') { e.preventDefault(); backToNow(); }
  });
  // a scroll: follow only at the right end while live; draw what came near, the header and chips, then maybe fetch
  let frame = 0;
  time.addEventListener('scroll', () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!lay) return;
      const vw = time.clientWidth; const max = time.scrollWidth - vw;
      if (aim != null) { const x = lay.X(aim) - vw / 2; if (Math.abs(time.scrollLeft - x) < 2 || (x <= 0 && time.scrollLeft <= 1) || (x >= max && time.scrollLeft >= max - 1)) aim = null; } // got there
      const f = strip.live && time.scrollLeft >= time.scrollWidth - time.clientWidth - 2;
      if (f) homing = false;
      if (f !== follow) { follow = f; if (f) { run(); paint(); return; } stop(); }
      draw(); paintHead(); paintChips(); check();
    });
  }, { passive: true });
  time.addEventListener('wheel', () => { aim = null; goTo = null; homing = false; }, { passive: true }); // the user's own scroll wins
  // a mouse drags the lanes (touch and trackpads scroll them natively); a drag picks nothing
  let drag = null; let moved = false;
  time.addEventListener('pointerdown', (e) => {
    moved = false;
    if (e.button !== 0) return;
    if (!barAt(e.target) && !moreAt(e.target)) closeCard(); // a press beside the bars closes even a pinned card
    aim = null; goTo = null; homing = false;
    if (e.pointerType === 'mouse') drag = { x: e.clientX, sl: time.scrollLeft, dx: 0 }; // captured only once it moves: a plain click must still land on its bar
  });
  time.addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.dx = e.clientX - drag.x;
    if (Math.abs(drag.dx) > 3 && !time.hasPointerCapture?.(e.pointerId)) time.setPointerCapture?.(e.pointerId);
    if (Math.abs(drag.dx) > 3) time.scrollLeft = drag.sl - drag.dx;
  });
  const endDrag = () => { if (drag) { moved = Math.abs(drag.dx) > 3; drag = null; } };
  time.addEventListener('pointerup', endDrag); time.addEventListener('pointercancel', endDrag);

  function tick() { ticks += 1; if (reduced() && ticks % 5) return; paint(); }
  function run() { if (!timer && shown && follow && !document.hidden) timer = setInterval(tick, 1000); }
  function stop() { clearInterval(timer); timer = null; }
  const onVisible = () => { root.classList.toggle('paused', document.hidden); if (document.hidden) stop(); else { run(); paint(); } };
  document.addEventListener('visibilitychange', onVisible);

  function update(next, now = Date.now()) {
    sessions = next; shown = true;
    liveModel(now);
    paint(now); // a poll on a hidden tab draws nothing (show checks); scrolled back, what is seen keeps its place
    run();
  }
  return {
    el: root, legend: pager, update,
    close() { shown = false; stop(); dropTime(); strip = { ...liveOnly(), first: strip.first }; follow = true; failed = null; }, // the Work view is shown: nothing runs; back on Team it is live
    destroy() { stop(); document.removeEventListener('visibilitychange', onVisible); root.remove(); pager.remove(); },
  };
}
