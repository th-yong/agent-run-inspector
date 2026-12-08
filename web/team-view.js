// Team view: swimlanes. One row per bot, an hour left to right (now at the right edge while live). Each request
// (handoff, question) is a bar on the row of the bot doing it, labelled with its work's name (every bar of one work
// reads the same; the sender is the dot at its start): open, it is filled in that bot's colour, runs to now and says
// its age; closed, it turns grey. The asker's row says "waiting on Dev" while it waits. Every other message is a faint
// dot. No legend: the words say it.
// Picking a work (a click or Enter on a bar, or its chip above the lanes) numbers its bars ①②… by send time, joins
// them with elbow lines, dims every other bar and tells its steps under the lanes. The same bar or chip again, Esc or
// a click on empty lane space clears it; it stays while paging as long as the work is in the window. No request.
// Earlier time: drag the lanes right, swipe or scroll sideways, or ‹ ›. Only the window landed on is fetched and
// drawn; the one left is dropped. A past window is still: no timer, no pulse.
// A bar's detail card: pointing at a bar (150 ms) or focusing it opens one card with the request's whole life, from
// what the window brought (no request of its own); a click or Enter pins it and picks its work (Tab then goes into
// the card), Esc closes both. Only one at a time.
// Real traffic (R1–R6): a closed request is a box as wide as its words (" · 3m" when it took a minute or more), only
// an open one runs to now; an hour's idle stretches (6 min with no message) fold to 28 px ("⋯14m"); a row's crowd past
// two lanes and a 60 px push folds into "+N", which lists them in the card.
// Motion: live, the time area is drawn again once a second, moving only what moved (a box by its transform); an open
// bar's tip pulses a few times. Nothing runs on a hidden tab, under the Work view or in the past; reduced motion repaints every 5 s, still.
import { S } from './strings.js';
import { cardOf, laneModel } from './team-model.js';
import { ago, botDot, botColor, W_MS } from './bot-calls.js';
import { axisKeep, barLayout, chainPaths, circled, cleanTitle, clearLabels, fitText, foldX, homeOf, keepFocus, laneRows as rowsOf, laneTaken, nameBeside, textW, waitLayout } from './lane-layout.js';

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const svgEl = (tag, attrs = {}, parent) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); parent?.append(n); return n; };
const reduced = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const ROW = 60; const HEAD = 26; const DIVIDER = 22; // px: a bot's row, the axis labels, a gap above another team
const BAR = 15; const LANE_GAP = 4; const CW = 6.4; // px: a bar's height, between its two lanes, a label character
const BAR_MAX = 170; const DRIFT = 60; const CHIP_MAX = 230; // px: a closed box at most, how far a box is pushed before "+N", a chip at most
const MIN_W = Math.ceil(18 + 4 * CW); // px: a box shrunk near now keeps 3 characters and "…" (fitText's least)
const NARROW = 560; // px: a Team panel narrower takes the plugin's measures (a 96 px name column, boxes 96 px, 30 px drift)
const WHEEL = 120; // sideways scroll that turns a page
const CARD_W = 320; const CARD_GAP = 8; const OPEN_MS = 150; const CLOSE_MS = 120; // the detail card
const two = (n) => String(n).padStart(2, '0');
const clock = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

/** Row centres: the axis first, then the rows, a gap above another team's first row. */
export const laneRows = (rows) => rowsOf(rows, { row: ROW, head: HEAD, divider: DIVIDER });

/** The window a page turn lands on: `d` hours earlier (1), later (-1) or now (0) from the one ending at `base`.
 *  Infinity is live: now, and any window that would still overlap the last hour (a past page left open a while). */
export function pageTo(base, d, now) {
  const to = base - d * W_MS;
  return d === 0 || to > now - W_MS ? Infinity : to;
}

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
 * says running), else "to answer · 14m" and a still tip. A past hour: "open at 15:20", no tip (`rm` aside).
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
 * @param {{ onWork, onOpen, canOpenWork?, fetchWindow? }} o fetchWindow({ from, to }): a past window's
 *   { lanes: laneModel's shape (rows with `sid`), first } from GET /api/team?from=&to=
 */
export function createTeamView({ onWork, onOpen, canOpenWork = () => false, fetchWindow = null }) {
  const root = el('div', 'team-view');
  const names = el('div', 'tl-names');
  const time = el('div', 'tl-time');
  const stage = el('div', 'tl-stage'); // what a drag moves
  const svg = svgEl('svg', { class: 'tl-svg' });
  const hide = { 'aria-hidden': 'true' }; // only the bars are for a screen reader: buttons that open their card
  const gFold = svgEl('g', hide, svg); const gAxis = svgEl('g', hide, svg); const gDots = svgEl('g', hide, svg); const gWait = svgEl('g', hide, svg);
  const gChain = svgEl('g', hide, svg); const gBars = svgEl('g', {}, svg); // the picked work's connectors, under its bars
  const gLeft = svgEl('g', hide, svg); // an open bar's words left of it: over any box they cross (the bar's own label says them)
  const gWaitText = svgEl('g', hide, svg); // "waiting on …" over any bar it crosses
  const glow = el('div', 'tl-glow'); // the pulsing tips: HTML boxes (an animated SVG element repaints its whole SVG)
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
  // the pager sits in the flow's head, where a legend would be
  const pager = el('div', 'team-pager');
  const earlier = el('button', 'tl-page', '‹'); earlier.type = 'button'; earlier.setAttribute('aria-label', S.team.earlier);
  const label = el('span', 'tl-window num');
  const toNow = el('button', 'tl-now', S.team.toNow); toNow.type = 'button';
  const later = el('button', 'tl-page', '›'); later.type = 'button'; later.setAttribute('aria-label', S.team.later);
  const retry = el('button', 'tl-now tl-retry', S.team.retry); retry.type = 'button'; retry.hidden = true;
  label.tabIndex = -1; // where focus goes when Retry, having worked, hides
  pager.append(earlier, label, retry, toNow, later);

  let live = null; let model = null; // live: the newest poll's model; model: the one drawn (live, or a past window's)
  let ys = []; let height = 0; let shown = false;
  let past = null; // { from, to } while a past window is shown
  let first = null; // the oldest time ARI has a record for (a past window's answer says)
  let busy = false; // a window is being fetched: one at a time, then the last one landed on if it moved meanwhile
  let timer = null; let ticks = 0;
  const nameRows = new Map(); const dividers = new Map();
  const pulses = new Map(); // request id -> its tip box
  let picked = null; // the picked work's id
  let folded = new Map(); const mores = new Map(); // request id -> its "+N" box's key; that key -> the request ids in it
  let listing = null; // the "+N" box whose list the card shows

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
  // SVG each second cost layout and style for every element. Layers keep dots under waits under bars, waiting text on top.
  const kept = new Map(); let used = new Set(); let axisKey = '';
  function at(layer, key, tag, attrs, text) {
    let n = kept.get(key);
    if (!n) { n = svgEl(tag, {}, layer); kept.set(key, n); }
    used.add(key);
    for (const [k, v] of Object.entries(attrs)) { const s = String(v); if (n.getAttribute(k) !== s) n.setAttribute(k, s); }
    if (text !== undefined && n.textContent !== text) n.textContent = text;
    return n;
  }
  function dropTime() { // a window left: nothing of it stays
    closeCard();
    for (const n of kept.values()) n.remove();
    kept.clear(); axisKey = '';
    for (const b of pulses.values()) b.remove();
    pulses.clear();
  }

  function paintTime() {
    const narrow = root.clientWidth > 0 && root.clientWidth < NARROW;
    if (root.classList.contains('narrow') !== narrow) root.classList.toggle('narrow', narrow); // before measuring: it narrows the names
    const w = time.clientWidth;
    if (!w) return;
    const { from, to, live } = model.window;
    const L = 4; const R = w - 10;
    // time to x, idle stretches folded: every x below (boxes, dots, waits, connectors, the axis) comes from this one
    const fx = foldX([...model.requests.flatMap((q) => [q.at, q.end ?? q.at]), ...model.dots.map((d) => d.at)], { from, to, left: L, right: R });
    const X = fx.x;
    const y = new Map(model.rows.map((r, i) => [r.name, ys[i]]));
    const none = Boolean(model.failed) || (!model.requests.length && !model.dots.length);
    const key = `${w} ${height} ${ys.join()} ${none} ${model.failed} ${live}`;
    if (key !== axisKey) { // the hairlines change with the size and the rows
      axisKey = key;
      svg.setAttribute('width', w); svg.setAttribute('height', height); svg.setAttribute('viewBox', `0 0 ${w} ${height}`);
      gAxis.replaceChildren();
      for (const c of ys) svgEl('line', { x1: L, x2: R, y1: c + ROW / 2, y2: c + ROW / 2, class: 'tl-hair' }, gAxis);
      if (none) svgEl('text', { x: (L + R) / 2, y: (HEAD + height) / 2, class: 'tl-none', 'text-anchor': 'middle' }, gAxis).textContent = model.failed ? S.team.pastFailed : live ? S.team.empty : S.team.emptyPast;
    }
    used = new Set();
    // the axis: a band with "⋯14m" for each fold, a line and the time at each active stretch's start, now at the end
    const last = fx.folds.at(-1)?.b === to ? fx.folds.at(-1) : null; // idle up to the end: its "⋯14m" goes left of the band, clear of now
    fx.folds.forEach((f, i) => {
      at(gFold, `f:${i}`, 'rect', { x: f.x0 + 2, y: HEAD - 6, width: Math.max(0, f.x1 - f.x0 - 4), height: height - HEAD + 6, rx: 3, class: 'tl-fold' });
    });
    // the texts over the axis: "now" always, a time 40 px after the last one, a fold's "⋯14m" only where nothing else is
    const endT = live ? S.team.now : clock(to); const ticks = [{ kind: 'end', x0: R - textW(endT, CW), x1: R, key: 'end', x: R, end: true, text: endT }];
    fx.starts.forEach((st, i) => {
      if (st.x > L + 1) at(gFold, `g:${i}`, 'line', { x1: st.x, x2: st.x, y1: HEAD - 6, y2: height, class: 'tl-grid' });
      const x = Math.max(L, st.x); const text = clock(st.t); const tw = textW(text, CW);
      ticks.push({ kind: 'time', x0: x, x1: x + tw, key: `s:${i}`, x, text });
    });
    fx.folds.forEach((f, i) => {
      const text = S.team.idle(Math.round(f.idle / 60e3)); const tw = textW(text, CW);
      const x = f === last ? f.x0 - 2 : (f.x0 + f.x1) / 2; // idle up to the end: its "⋯14m" goes left of the band
      ticks.push({ kind: 'fold', x0: f === last ? x - tw : x - tw / 2, x1: f === last ? x : x + tw / 2, key: `f:${i}:t`, x, end: f === last, text, fold: true });
    });
    axisKeep(ticks).forEach((k, i) => {
      const t = ticks[i]; if (!k) return;
      at(gFold, t.key, 'text', { x: t.x, y: HEAD - 10, class: `tl-tick${t.fold ? ' tl-fold-t' : ''}`, 'text-anchor': t.end ? 'end' : t.fold ? 'middle' : 'start' }, t.text);
    });
    const rm = reduced() || !live;
    for (const d of model.dots) {
      if (!y.has(d.from) || d.at < from) continue;
      const dot = at(gDots, `d:${d.id}`, 'circle', { cx: X(d.at), cy: y.get(d.from) + ROW / 2 - 5, r: 1.6, class: 'tl-dot' });
      at(dot, `d:${d.id}:t`, 'title', {}, d.title);
    }
    const byId = new Map(model.requests.map((q) => [q.id, q]));
    // an open bar says its age while live; a past hour is frozen, so it says it was still open at the hour's end
    const openTail = (q) => (live ? ago(Math.max(0, to - q.at)) : S.team.openAt(clock(to)));
    const inWork = (q) => picked != null && q.work === picked;
    const shownReqs = model.requests.filter((q) => (q.end == null || q.end >= from) && y.has(q.to) && y.has(q.from)).map((q) => {
      const label = inWork(q) ? `${circled(q.step)} ${q.label}` : q.label;
      return { ...q, label: q.end == null ? `${label} · ${openTail(q)}` : label, tail: q.end != null && q.end - q.at >= 60e3 ? ` · ${dur(q.end - q.at)}` : '',
        ...(inWork(q) ? { mark: circled(q.step) } : {}) }; // in a "+N", its box makes room for the step's number
    });
    const laid = barLayout(shownReqs, { x: X, left: L, right: R, cw: CW, maxW: narrow ? 96 : BAR_MAX, drift: narrow ? 30 : DRIFT, minW: MIN_W, keep: true });
    const bars = laid.bars.map((b) => (b.text || !inWork(byId.get(b.id)) ? b : { ...b, text: circled(byId.get(b.id).step), place: 'left' })); // a picked step keeps its number
    folded = new Map(laid.more.flatMap((m) => m.ids.map((id) => [id, `m:${m.row}:${m.ids[0]}`])));
    // Every label's box first: open work and "waiting on …" always win; a closed bar's text that would cross one (or
    // sit within a few px of another closed label) is not drawn, its card still says it. Widths are estimated.
    const boxes = []; const box = (x0, x1, y0, y1, win, what) => boxes.push({ x0, x1, y0, y1, win, what });
    // a bar on a row's lower lane under "waiting on …" (an open one ends at now, where it sits): the text goes under its line instead
    const waits = [];
    for (const wt of waitLayout(model.requests, { x: X, left: L })) {
      if (!y.has(wt.row)) continue;
      const yw = y.get(wt.row) + ROW / 2 - 9;
      const text = fitText(S.team.waitingOn(wt.names.map((n) => nameBeside(model.rows, wt.row, n)).join(', ')), Math.min(R - L - 4, Math.max(R - Math.min(...wt.lines.map((l) => l.x0)) - 6, 150)), CW);
      const tw = textW(text, CW);
      const yt = text && laneTaken([...bars, ...laid.more], wt.row, 1, R - 4 - tw, R - 4) ? yw + 11 : yw - 4;
      if (text) box(R - 4 - tw, R - 4, yt - 9, yt + 3, true);
      waits.push({ wt, yw, yt, text, tw });
    }
    const topOf = (row, lane) => y.get(row) - BAR - LANE_GAP / 2 + lane * (BAR + LANE_GAP);
    const geo = bars.map((b) => {
      const q = byId.get(b.id);
      const top = topOf(q.to, b.lane);
      if (b.open) box(b.x0, b.x1, top, top + BAR, true); // open work wins over closed labels near it
      const w = textW(b.text + b.tail, CW);
      if (b.text) box(b.place === 'left' ? b.x0 - 5 - w : b.x0 + 14, b.place === 'left' ? b.x0 - 5 : b.x0 + 14 + w, top, top + BAR, b.open || inWork(q), { b, k: 'text' });
      return top;
    });
    const drop = new Set();
    clearLabels(boxes).forEach((k, i) => { if (!k && boxes[i].what) drop.add(`${boxes[i].what.b.id}:${boxes[i].what.k}`); });
    for (const { wt, yw, yt, text, tw } of waits) {
      for (const l of wt.lines) at(gWait, `w:${l.id}`, 'line', { x1: l.x0, x2: R, y1: yw, y2: yw, class: 'tl-wait', 'data-l': l.id });
      if (text) { // an opaque box behind the words: a connector passes behind them
        at(gWaitText, `wb:${wt.row}`, 'rect', { x: R - 6 - tw, y: yt - 10, width: tw + 4, height: 13, class: 'tl-wt-back' });
        at(gWaitText, `wt:${wt.row}`, 'text', { x: R - 4, y: yt, class: 'tl-wt', 'text-anchor': 'end' }, text);
      }
    }
    const tips = new Set();
    bars.forEach((b, i) => {
      const q = byId.get(b.id);
      const top = geo[i]; const mid = BAR / 2; const k = `b:${q.id}`;
      // a <title> only when the label was dropped (the card is the tooltip otherwise); a screen reader always gets the label first
      const ob = b.open ? openBar(q, model.rows, !!live, openTail(q)) : null;
      // placed by its transform (the one attribute a tick changes); what is in it is drawn from its own left end
      const g = at(gBars, k, 'g', { class: `tl-bar k-${q.kind}${b.open ? ' open' : ''}${q.id === cardId ? ' hot' : ''}${inWork(q) ? ' in' : ''}`, 'data-l': q.id, role: 'button', tabindex: 0,
        transform: `translate(${b.x0} ${top})`,
        'aria-label': `${q.label} · ` + S.team.barTitle(q.from, q.to, S.team.card.kind[q.kind], q.subject, clock(q.at), ob?.state ?? null, q.expired),
        'aria-pressed': String(inWork(q)) });
      at(g, `${k}:u`, 'rect', { width: b.x1 - b.x0, height: BAR, rx: 4, class: 'tl-back' }); // opaque: a connector passes behind
      const rect = at(g, `${k}:r`, 'rect', { width: b.x1 - b.x0, height: BAR, rx: 4 });
      // CSSOM, not a style attribute: the app's CSP (default-src 'self') drops inline style attributes
      const fill = b.open ? `color-mix(in srgb, ${botColor(q.to)} 30%, transparent)` : '';
      if (rect.style.fill !== fill) { rect.style.fill = fill; rect.style.stroke = b.open ? botColor(q.to) : ''; }
      if (b.dot) { const dot = at(g, `${k}:d`, 'circle', { cx: 7, cy: mid, r: 3 }); if (!dot.style.fill) dot.style.fill = botColor(q.from); }
      const tip = droppedTitle(b, q, drop);
      if (tip) at(g, `${k}:t`, 'title', {}, `${tip} · ${clock(q.at)}`);
      else {
        if (b.place === 'left') { const lw = textW(b.text, CW); at(gLeft, `${k}:Lb`, 'rect', { x: b.x0 - 7 - lw, y: top, width: lw + 4, height: BAR, class: 'tl-left-back' }); } // a connector passes behind
        const t = b.place === 'left' ? at(gLeft, `${k}:L`, 'text', { x: b.x0 - 5, y: top + mid + 4, 'text-anchor': 'end', class: `tl-bt on halo${inWork(q) ? ' in' : ''}`, 'data-l': q.id })
          : at(g, `${k}:l`, 'text', { x: 14, y: mid + 4, class: `tl-bt${b.open ? ' on' : ''}` });
        if (t.firstChild?.nodeValue !== b.text || t.childNodes.length !== (b.tail ? 2 : 1)) { // the label, then " · 3m" faint
          t.replaceChildren(b.text);
          if (b.tail) { const ts = svgEl('tspan', { class: 'tl-tail' }, t); ts.textContent = b.tail; }
        }
      }
      if (ob?.tip && !rm) { // the tip at now: a few pulses when the request first shows, then still; none for an idle bot
        tips.add(q.id);
        if (!pulses.has(q.id)) { const p = el('span', 'tl-cap'); p.style.background = botColor(q.to); pulses.set(q.id, p); glow.append(p); }
        const p = pulses.get(q.id); p.style.left = `${R - 3}px`; p.style.top = `${top}px`;
      }
    });
    // a row's crowd: one "+N" box, a press lists them in the card
    const crowdSteps = []; // the picked work's steps in a "+N": their connectors end at that box
    for (const m of laid.more) {
      const k = `m:${m.row}:${m.ids[0]}`; const top = topOf(m.row, m.lane);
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
    svg.classList.toggle('picking', picked != null);
    if (picked != null) { // the picked work's steps, joined in order
      const mine = bars.flatMap((b, i) => { const q = byId.get(b.id); return inWork(q) ? [{ ...b, step: q.step, from: q.from, to: q.to, y: geo[i] + BAR / 2, y0: geo[i], y1: geo[i] + BAR }] : []; });
      for (const c of chainPaths([...mine, ...crowdSteps])) at(gChain, `c:${c.id}`, 'path', { d: c.d, class: 'tl-chain' });
    }
    for (const [k, n] of kept) if (!used.has(k)) { n.remove(); kept.delete(k); }
    for (const k of mores.keys()) if (!used.has(k)) mores.delete(k);
    for (const [id, p] of pulses) if (!tips.has(id)) { p.remove(); pulses.delete(id); }
    if (listing) { if (mores.has(listing)) fillList(); else closeCard(); }
    else if (cardId) { if (bars.some((b) => b.id === cardId) || folded.has(cardId)) fillCard(); else closeCard(); }
  }

  // ---- the detail card: one at a time, anchored to its bar, filled from the window's model ----
  let cardId = null; let pinned = false; let openT = 0; let closeT = 0; let cardKey = '';
  const barOf = (id) => kept.get(`b:${id}`);
  const anchorOf = (id) => barOf(id) ?? kept.get(folded.get(id)); // a request folded into "+N": the card goes by that box
  function fillCard() {
    const q = model?.requests.find((r) => r.id === cardId);
    const g = anchorOf(cardId);
    if (!q || !g) { closeCard(); return; }
    // the card tells how the request stands now: working only while its bot's agent runs (the newest live rows)
    const c = cardOf(q, model.window, Date.now(), (live ?? model).rows.find((r) => r.name === q.to)?.line?.kind === 'running');
    const key = JSON.stringify([q, c]);
    if (key !== cardKey) { // the age ticks once a minute: the card is built again only when what it says changed
      cardKey = key;
      const C = S.team.card;
      const dim = (edge) => (edge ? [el('span', 'tl-c-edge', ` ${C[edge]}`)] : []);
      const who = (name) => [botDot(name), el('b', '', model.rows.find((r) => r.name === name)?.label ?? name)];
      const st = el('span', `tl-c-st ${c.state}${c.pulse ? ' pulse' : ''}`); st.append(el('i'), c.state === 'done' ? C.done : C[c.state](c.age));
      const head = el('div', 'tl-c-head'); head.append(...who(q.from), ' → ', ...who(q.to), el('span', 'tl-c-kind', C.kind[q.kind]), st);
      const times = el('div', 'tl-c-time num'); times.append(`${C.sent} `, el('b', '', clock(q.at)), ...dim(c.sent.edge));
      if (c.back) times.append(` → ${C.back} `, el('b', '', clock(c.back.at)), ` · ${c.back.took}`);
      else times.append(` · ${c.expired ? C.noReply : C.noReplyYet}`);
      const kids = [head, el('div', 'tl-c-title', q.subject)];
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
      foot.append(el('span', 'tl-c-esc', C.esc));
      card.replaceChildren(...kids, foot);
    }
    placeCardBy(g);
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
    const key = JSON.stringify(['list', listing, picked, qs.map((q) => [q.id, q.end, q.subject, q.workName])]);
    if (key !== cardKey) {
      cardKey = key;
      const list = el('div', 'tl-c-list'); list.setAttribute('role', 'list');
      for (const q of qs) {
        const b = el('button', 'tl-c-item'); b.type = 'button'; b.dataset.f = q.id; b.setAttribute('role', 'listitem');
        const who = (n) => model.rows.find((r) => r.name === n)?.label ?? n;
        const own = cleanTitle(q.subject); const mine = picked != null && q.work === picked;
        if (mine) b.classList.add('in');
        b.append(el('span', 'num', clock(q.at)), ' ', botDot(q.from), who(q.from), ' → ', botDot(q.to), who(q.to), el('span', 'tl-c-iname', mine ? `${circled(q.step)} ${own}` : own));
        if (q.workName && cleanTitle(q.workName) !== own) b.append(el('span', 'tl-c-iwork', `· ${cleanTitle(q.workName)}`));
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
  function closeCard() {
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
    if (e.key !== 'Escape' || (!cardId && !listing && picked == null)) return;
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
  time.addEventListener('click', (e) => { if (!barAt(e.target) && !moreAt(e.target) && !moved) { if (pinned) closeCard(); pick(null); } }); // empty lane space: the pick and its card

  const dur = (ms) => (ms < 60e3 ? '<1m' : ago(ms));
  let storyKey = '';
  function paintStory() {
    const w = picked != null ? model.works?.[picked] : null;
    story.hidden = !w;
    if (!w) { if (storyKey) { storyKey = ''; sMain.replaceChildren(); } return; }
    const { to, live } = model.window;
    const key = JSON.stringify([w, live ? Math.floor(to / 60e3) : to, cardId]);
    if (key === storyKey) return;
    storyKey = key;
    const T = S.team.story;
    const name = (n) => model.rows.find((r) => r.name === n)?.label ?? n;
    const head = el('div', 'tl-s-head'); head.append(el('b', '', w.name), w.end == null ? T.open : T.done(dur(w.end - w.at)));
    const steps = el('ol', 'tl-s-steps'); steps.setAttribute('aria-label', T.label);
    steps.append(...storyRows(w, model.requests, cardId).map((st) => {
      const li = el('li');
      // a step with its bar in the window is a button: its card takes the place of the one shown, its line goes bold
      const row = st.bar ? el('button', `tl-s-step${st.on ? ' on' : ''}`) : li;
      if (st.bar) { row.type = 'button'; row.dataset.f = st.id; if (st.on) row.setAttribute('aria-current', 'step'); row.addEventListener('click', () => openCard(st.id, true)); li.append(row); }
      row.append(el('span', 'tl-s-n', circled(st.step)), el('span', 'num', clock(st.at)), ' · ', botDot(st.from), name(st.from), ' → ', ...st.tos.flatMap((t, i) => [i ? ', ' : '', botDot(t), name(t)]),
        `: ${st.subject} · `, el('span', 'num', st.end == null ? dur(to - st.at) : dur(st.end - st.at)));
      return li;
    }));
    const kids = [head, steps];
    if (w.end != null && w.steps.some((st) => !st.expired)) kids.push(el('div', 'tl-s-end', T.back(name(w.from), clock(w.end))));
    keepFocus(sMain, () => sMain.replaceChildren(...kids)); // a step just clicked keeps focus
  }
  // the works of the window as chips over the lanes, one per work, open ones first, then the newest, on one row: the
  // rest behind "+N". A broadcast says how many it went to ("→5"); with two projects or more each says its own, faint
  let allChips = false; let chipsKey = '';
  function paintChips() {
    const seen = new Set(); const ws = [];
    for (const q of model.requests) if (!seen.has(q.work) && model.works?.[q.work]) { seen.add(q.work); ws.push(model.works[q.work]); }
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
      b.addEventListener('click', () => { closeCard(); pick(picked === w.id ? null : w.id); });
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

  function paintPager() {
    const isLive = !past;
    const failed = !isLive && model?.failed && model.window.to === past.to; // a failed hour says so here, not like an empty one
    label.textContent = isLive ? S.team.live(Math.round(W_MS / 60e3)) : (failed ? S.team.pastFailedWin : S.team.past)(clock(past.from), clock(past.to));
    retry.hidden = !failed;
    toNow.hidden = isLive; later.disabled = isLive;
    earlier.disabled = !fetchWindow || (first != null && (past?.from ?? Date.now() - W_MS) <= first);
    root.classList.toggle('past', !isLive);
  }

  function show(next) {
    model = next;
    ({ ys, height } = laneRows(model.rows));
    const has = model.rows.length > 0;
    names.hidden = time.hidden = !has; empty.hidden = has;
    other.replaceChildren(); other.hidden = !model.external.length;
    if (model.external.length) other.append(el('span', '', S.team.other), ...model.external.map((name) => el('span', 'team-external', name)));
    if (picked != null && !model.requests.some((q) => q.work === picked)) picked = null; // the work is not in this window
    paintPager();
    if (has && !document.hidden) { paintNames(); paintTime(); paintStory(); paintChips(); } else story.hidden = chips.hidden = true;
  }
  /** The live model at `now`: the poll's requests and dots, the window slid to now (the poll recomputes the rest). */
  function paint(now = Date.now()) {
    if (!shown || past || !live) return;
    show({ ...live, window: { from: now - W_MS, to: now, live: true } });
  }
  const withSid = (m) => ({ ...m, rows: m.rows.map((r) => ({ ...r, sid: r.sid ?? r.session?.id })) });

  /** Earlier (`d` 1), later (-1) or now (0): fetch that one window and draw only it. */
  async function go(d) {
    if (d > 0 && earlier.disabled) return;
    const now = Date.now();
    return open(pageTo(past?.to ?? now, d, now));
  }
  /** The window ending at `to` (now or later: live). */
  async function open(to) {
    dropTime();
    if (to >= Date.now() - 1000) { past = null; paintPager(); paint(); run(); return; }
    // ponytail: a past window is fetched again each time it is landed on; no cache, as the spec asks
    past = { from: to - W_MS, to };
    stop(); paintPager();
    if (busy) return; // fast swipes: the fetch under way finishes, then only the window landed on last is asked for
    busy = true;
    try {
      for (let want = past; want; want = past !== want ? past : null) {
        let got = null;
        try { got = await fetchWindow(want); } catch { /* drawn as a failed window below */ }
        if (past !== want) continue; // moved on (or back to now) meanwhile
        first = got?.first ?? first;
        show(withSid(got?.lanes ?? { window: { ...want, live: false }, rows: model?.rows ?? [], requests: [], dots: [], external: [], failed: true }));
      }
    } finally { busy = false; }
  }
  earlier.addEventListener('click', () => void go(1));
  later.addEventListener('click', () => void go(-1));
  toNow.addEventListener('click', () => void go(0));
  retry.addEventListener('click', async () => {
    if (!past) return;
    await open(past.to);
    // it worked, so Retry is gone: focus would fall to the page; ‹ (or the hour's label) keeps the place
    if (retry.hidden && document.activeElement !== retry && (document.activeElement === document.body || !document.activeElement)) (earlier.disabled ? label : earlier).focus();
  });
  // drag the lanes right for earlier time, left for later: they follow at half speed, a sixth of the width turns the page
  let drag = null; let moved = false; // moved: the press was a drag, so its click picks nothing
  time.addEventListener('pointerdown', (e) => {
    moved = false;
    if (e.button !== 0 || !fetchWindow) return;
    if (!barAt(e.target) && !moreAt(e.target)) closeCard(); // a press beside the bars closes even a pinned card
    drag = { x: e.clientX, dx: 0 }; // captured only once it moves: a plain click must still land on its bar
  });
  time.addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.dx = e.clientX - drag.x;
    if (Math.abs(drag.dx) > 3 && !time.hasPointerCapture?.(e.pointerId)) time.setPointerCapture?.(e.pointerId);
    stage.style.transform = Math.abs(drag.dx) > 3 ? `translateX(${drag.dx * 0.5}px)` : '';
  });
  const endDrag = () => {
    if (!drag) return;
    const { dx } = drag; drag = null; stage.style.transform = ''; moved = Math.abs(dx) > 3;
    const turn = time.clientWidth / 6;
    if (dx > turn) void go(1); else if (dx < -turn && past) void go(-1);
  };
  time.addEventListener('pointerup', endDrag); time.addEventListener('pointercancel', endDrag);
  let wheel = 0;
  time.addEventListener('wheel', (e) => {
    if (!fetchWindow || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault(); wheel += e.deltaX;
    if (wheel < -WHEEL) { wheel = 0; void go(1); } else if (wheel > WHEEL) { wheel = 0; if (past) void go(-1); }
  }, { passive: false });

  function tick() { ticks += 1; if (reduced() && ticks % 5) return; paint(); }
  function run() { if (!timer && shown && !past && !document.hidden) timer = setInterval(tick, 1000); }
  function stop() { clearInterval(timer); timer = null; }
  const onVisible = () => { root.classList.toggle('paused', document.hidden); if (document.hidden) stop(); else { run(); paint(); } };
  document.addEventListener('visibilitychange', onVisible);

  function update(sessions, now = Date.now()) {
    live = withSid(laneModel(sessions, now));
    shown = true;
    if (past) return; // a past window stays as it was fetched
    paint(now); // a poll on a hidden tab draws nothing (show checks)
    run();
  }
  return {
    el: root, legend: pager, update,
    close() { shown = false; stop(); if (past) { past = null; dropTime(); paintPager(); } }, // the Work view is shown: nothing runs; back on Team it is live
    destroy() { stop(); document.removeEventListener('visibilitychange', onVisible); root.remove(); pager.remove(); },
  };
}
