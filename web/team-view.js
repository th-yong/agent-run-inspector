// Team view: swimlanes. One row per bot, the last hour left to right with now at the right edge, each message a
// vertical arrow from its sender's row to its receiver's. A request still open keeps a work bar (receiver) and a dashed
// rail (sender) running to now, and is written out in the open-work column; its answer stops them there.
// Motion: the time area is repainted once a second (it moves about 0.3 px); the rest is opacity and transform. Nothing runs
// on a hidden tab or under the Work view; reduced motion repaints every 5 s with no motion.
import { S } from './strings.js';
import { laneModel, OPEN_SHOWN, cut } from './team-model.js';
import { botDot, botColor, ago, KINDS, W_MS } from './bot-calls.js';

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const svgEl = (tag, attrs = {}, parent) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); parent?.append(n); return n; };
const reduced = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const ROW = 60; const HEAD = 26; const DIVIDER = 22; // px: a bot's row, the axis labels, a gap above another team
const SENT_BACK_MS = 3000; // "✓ Sent back to" stays this long once the answer is seen
const DASH = { question: '4 3', status: '1.5 3' };

/** Row centres: the axis first, then the rows, a gap above another team's first row. */
export function laneRows(rows) {
  let y = HEAD;
  const out = rows.map((r) => { if (r.divider) y += DIVIDER; const c = y + ROW / 2; y += ROW; return c; });
  return { ys: out, height: y + 4 };
}

export function createTeamView({ onWork, onOpen, canOpenWork = () => false }) {
  const root = el('div', 'team-view');
  const names = el('div', 'tl-names');
  const time = el('div', 'tl-time');
  const openCol = el('div', 'tl-open');
  // Two layers: the axis stays; the moving part is an HTML box (its own compositor layer) around its own SVG, and
  // the pulsing tips and highlight runs are HTML boxes too (an animated SVG element repaints its whole SVG every frame)
  const svg = svgEl('svg', { class: 'tl-svg', 'aria-hidden': 'true' });
  const gAxis = svgEl('g', {}, svg);
  const clip = el('div', 'tl-clip');
  const slide = el('div', 'tl-slide');
  const move = svgEl('svg', { class: 'tl-svg', 'aria-hidden': 'true' });
  const gSlide = svgEl('g', {}, move);
  const glow = el('div', 'tl-glow'); // the tips and runs
  slide.append(move, glow); clip.append(slide);
  time.append(svg, clip);
  const other = el('div', 'team-other');
  const empty = el('div', 'team-empty', S.team.empty);
  root.append(names, time, openCol, other, empty);
  const legend = el('div', 'team-legend');
  for (const kind of KINDS) {
    const item = el('span', `k-${kind}`);
    const mark = svgEl('svg', { width: 23, height: 8, 'aria-hidden': 'true' });
    mark.append(svgEl('path', { d: 'M1 4 H18', class: 'bc-line' }), svgEl('path', { d: 'M17 1 L21 4 L17 7', class: 'bc-tip' }));
    item.append(mark, S.calls.kind[kind]); legend.append(item);
  }
  legend.append(el('span', '', S.team.bar), el('span', '', S.team.rail), el('span', 'team-window', S.team.lastHour));

  let model = null; let ys = []; let height = 0; let shown = false; let painted = false; let hl = null;
  let timer = null; let ticks = 0;
  const seen = new Set(); // arrows already drawn: only a new one draws in
  const wasOpen = new Map(); // request id -> the request, while open: its answer shows "✓ Sent back to"
  const closing = new Map(); // request id -> { row, text, until }
  const nameRows = new Map(); const openRows = new Map(); const lines = new Map(); const dividers = new Map();
  const pulses = new Map(); // `${request}:cap|run` -> its box

  function setHl(id) { hl = id; paintHl(); }
  function paintHl() {
    time.classList.toggle('hl', Boolean(hl));
    for (const n of move.querySelectorAll('[data-l]')) n.classList.toggle('on', n.dataset.l === hl);
  }
  openCol.addEventListener('pointerover', (e) => { const l = e.target.closest?.('.tl-line[data-l]'); if (l) setHl(l.dataset.l); });
  openCol.addEventListener('pointerleave', () => { if (!openCol.contains(document.activeElement)) setHl(null); });
  openCol.addEventListener('focusin', (e) => { const l = e.target.closest?.('.tl-line[data-l]'); setHl(l ? l.dataset.l : null); });
  openCol.addEventListener('focusout', (e) => { if (!e.relatedTarget?.closest?.('.tl-open')) setHl(null); });

  function nameRow(r) {
    let n = nameRows.get(r.name);
    if (!n) {
      const button = el('button', 'tl-name'); button.type = 'button';
      const head = el('span', 'tl-who'); const label = el('span', 'tl-label'); head.append(botDot(r.name), label);
      const line = el('span', 'tl-line2');
      button.append(head, line);
      n = { button, label, line, session: r.session };
      button.addEventListener('click', () => (canOpenWork(n.session.id) ? onWork(n.session) : onOpen(n.session.id)));
      nameRows.set(r.name, n);
    }
    n.session = r.session;
    n.label.textContent = r.label;
    n.line.textContent = r.line?.text ?? '';
    n.line.classList.toggle('run', r.line?.kind === 'working' || r.line?.kind === 'running');
    n.button.title = r.line?.text ?? '';
    n.button.setAttribute('aria-label', (canOpenWork(r.session.id) ? S.team.rowOpen : S.team.rowTimeline)(r.name, r.line?.text ?? ''));
    return n.button;
  }
  function lineEl(key, o, now) {
    let n = lines.get(key);
    if (!n) {
      n = el('div', 'tl-line'); n.tabIndex = 0;
      n.append(el('span', 'tl-txt'), el('span', 'tl-age num'));
      lines.set(key, n);
    }
    n.dataset.l = o.req;
    n.className = `tl-line k-${o.kind}${o.strong ? ' strong' : ''}${o.done ? ' done' : ''}`;
    const txt = cut(o.text); const age = o.done ? '' : ago(Math.max(0, now - o.at));
    if (n.firstChild.textContent !== txt) n.firstChild.textContent = txt;
    if (n.lastChild.textContent !== age) n.lastChild.textContent = age;
    n.title = o.done ? o.text : `${o.text} · ${S.team.openFor(age)}`;
    return n;
  }
  function place(parent, kids) {
    if (parent.children.length === kids.length && kids.every((k, i) => parent.children[i] === k)) return;
    const focused = document.activeElement; // moving a focused line would drop the keyboard's place
    parent.replaceChildren(...kids);
    if (kids.some((k) => k === focused || k.contains?.(focused))) focused.focus();
  }

  /** The columns beside the time area: names and line 2, the open work. */
  function paintColumns(now) {
    const keepLines = new Set();
    const nameKids = []; const openKids = [];
    model.rows.forEach((r, i) => {
      const top = `${ys[i] - ROW / 2}px`;
      if (r.divider) {
        if (!dividers.has(r.team)) dividers.set(r.team, el('div', 'tl-team', r.team));
        const t = dividers.get(r.team); t.style.top = `${ys[i] - ROW / 2 - DIVIDER}px`; nameKids.push(t);
      }
      const b = nameRow(r); b.style.top = top; nameKids.push(b);
      let box = openRows.get(r.name);
      if (!box) { box = { el: el('div', 'tl-open-row'), who: el('span', 'tl-open-who'), list: el('div', 'tl-open-list'), more: el('span', 'tl-more') }; box.el.append(box.who, box.list); openRows.set(r.name, box); }
      box.el.style.top = top;
      box.who.textContent = r.name;
      const done = [...closing.entries()].filter(([, c]) => c.row === r.name).map(([req, c]) => ({ req, text: c.text, kind: 'reply', done: true, at: now }));
      const all = [...done, ...r.open];
      const kids = all.slice(0, OPEN_SHOWN).map((o) => { const key = o.done ? `done:${o.req}` : `${o.req}:${o.strong ? 1 : 0}`; keepLines.add(key); return lineEl(key, o, now); });
      if (all.length > OPEN_SHOWN) { box.more.textContent = S.team.more(all.length - OPEN_SHOWN); kids.push(box.more); }
      place(box.list, kids);
      box.el.classList.toggle('none', !all.length);
      openKids.push(box.el);
    });
    for (const k of [...lines.keys()]) if (!keepLines.has(k)) lines.delete(k);
    place(names, nameKids); place(openCol, openKids);
    names.style.height = openCol.style.height = `${height}px`;
  }

  /** The time area at `now`: axis, bars and rails, arrows; then one slide toward the next second. */
  function paintTime(now) {
    const w = time.clientWidth;
    if (!w) return;
    const rm = reduced();
    const L = 4; const R = w - 10; const X = (t) => R - ((now - t) / W_MS) * (R - L);
    const y = new Map(model.rows.map((r, i) => [r.name, ys[i]]));
    svg.setAttribute('width', w); svg.setAttribute('height', height); svg.setAttribute('viewBox', `0 0 ${w} ${height}`);
    move.setAttribute('width', R + 8); move.setAttribute('height', height); move.setAttribute('viewBox', `0 0 ${R + 8} ${height}`);
    clip.style.width = `${R + 8}px`; clip.style.height = `${height}px`;
    gAxis.replaceChildren();
    for (let m = 0; m <= 60; m += 15) {
      const x = R - (m / 60) * (R - L);
      svgEl('line', { x1: x, x2: x, y1: HEAD - 6, y2: height, class: 'tl-grid' }, gAxis);
      svgEl('text', { x, y: HEAD - 10, class: 'tl-tick', 'text-anchor': m === 60 ? 'start' : m ? 'middle' : 'end' }, gAxis).textContent = S.team.axis(m);
    }
    for (const c of ys) svgEl('line', { x1: L, x2: R, y1: c, y2: c, class: 'tl-hair' }, gAxis);
    if (!model.arrows.length) svgEl('text', { x: (L + R) / 2, y: (HEAD + height) / 2, class: 'tl-none', 'text-anchor': 'middle' }, gAxis).textContent = S.team.empty;
    gSlide.replaceChildren();
    const glows = [];
    const box = (key, cls, x, top, w, color) => { // kept per request, so its few pulses run once and then rest
      if (!pulses.has(key)) pulses.set(key, el('span', cls));
      const b = pulses.get(key); b.style.cssText = `left:${x}px;top:${top}px;width:${w}px${color ? `;background:${color}` : ''}`; glows.push(b);
    };
    const edge = now - W_MS - 60e3;
    for (const q of model.requests) {
      const open = q.end == null; const x0 = X(Math.max(q.at, edge)); const x1 = X(q.end ?? now);
      if (q.kind === 'handoff') {
        const by = y.get(q.to) - 4;
        svgEl('rect', { x: x0, y: by, width: Math.max(2, x1 - x0), height: 8, rx: 4, class: `tl-bar${open ? ' open' : ''}`, style: `fill:${botColor(q.to)}`, 'data-l': q.id }, gSlide);
        if (open && !rm) {
          box(`${q.id}:cap`, 'tl-cap', x1 - 3, by, 3, botColor(q.to));
          if (x1 - x0 > 40) box(`${q.id}:run`, 'tl-shimmer', x1 - 40, by, 14);
        }
      }
      svgEl('line', { x1: x0, x2: x1, y1: y.get(q.from), y2: y.get(q.from), class: `tl-rail k-${q.kind}${open ? ' open' : ''}`, 'data-l': q.id }, gSlide);
    }
    for (const a of model.arrows) {
      const x = X(a.at); const y1 = y.get(a.from); const y2 = y.get(a.to); const d = y2 > y1 ? 1 : -1;
      const fresh = painted && !seen.has(a.id) && !rm;
      const g = svgEl('g', { class: `tl-arrow k-${a.kind}${a.open ? ' open' : ''}${fresh ? ` drawin ${d > 0 ? 'down' : 'up'}` : ''}`, 'data-l': a.req }, gSlide);
      svgEl('line', { x1: x, x2: x, y1, y2: y2 - d * 6, ...(DASH[a.kind] ? { 'stroke-dasharray': DASH[a.kind] } : {}) }, g);
      svgEl('circle', { cx: x, cy: y1, r: 3 }, g);
      svgEl('path', { d: `M${x - 4.5} ${y2 - d * 9} L${x} ${y2 - d * 2} L${x + 4.5} ${y2 - d * 9}`, class: 'tip' }, g);
      svgEl('title', {}, g).textContent = S.team.arrow(a.from, a.to, S.calls.kind[a.kind], a.subject);
      if (fresh) svgEl('circle', { cx: x, cy: y2, r: 4, class: `tl-ping k-${a.kind}` }, gSlide);
    }
    for (const a of model.arrows) seen.add(a.id);
    painted = true;
    for (const k of [...pulses.keys()]) if (!glows.includes(pulses.get(k))) pulses.delete(k);
    place(glow, glows);
    // ponytail: no transition between repaints. The hour moves about 0.3 px a second, which no eye sees smoothed;
    // a 1 s transform transition kept the compositor drawing 60 frames a second for it
    paintHl();
  }

  function paint(now = Date.now()) {
    if (!model || !shown) return;
    for (const [id, c] of closing) if (now >= c.until) closing.delete(id);
    paintColumns(now);
    paintTime(now);
  }
  function tick() { ticks += 1; if (reduced() && ticks % 5) return; paint(); }
  function run() { if (!timer && shown && !document.hidden) timer = setInterval(tick, 1000); }
  function stop() { clearInterval(timer); timer = null; }
  const onVisible = () => { root.classList.toggle('paused', document.hidden); if (document.hidden) stop(); else { run(); paint(); } };
  document.addEventListener('visibilitychange', onVisible);

  function update(sessions, now = Date.now()) {
    model = laneModel(sessions, now);
    ({ ys, height } = laneRows(model.rows));
    const has = model.rows.length > 0;
    names.hidden = time.hidden = openCol.hidden = !has; empty.hidden = has; legend.hidden = !has;
    const ended = new Map(model.requests.filter((q) => q.end != null).map((q) => [q.id, q]));
    for (const [id, q] of wasOpen) {
      if (ended.has(id) && !reduced()) closing.set(id, { row: q.to, text: S.team.sentBack(q.from, q.subject), until: now + SENT_BACK_MS });
    }
    wasOpen.clear();
    for (const q of model.requests) if (q.end == null) wasOpen.set(q.id, q);
    other.replaceChildren(); other.hidden = !model.external.length;
    if (model.external.length) other.append(el('span', '', S.team.other), ...model.external.map((name) => el('span', 'team-external', name)));
    shown = true;
    if (has && !document.hidden) paint(now); // a poll on a hidden tab paints nothing
    run();
  }
  return {
    el: root, legend, update,
    close() { shown = false; stop(); setHl(null); wasOpen.clear(); closing.clear(); }, // back on Team: no stale "Sent back" // the Work view is shown: nothing runs
    destroy() { stop(); document.removeEventListener('visibilitychange', onVisible); root.remove(); legend.remove(); },
  };
}
