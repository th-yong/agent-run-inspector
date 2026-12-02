// Bot-to-bot calls on Home's live flow: which Orca bot sent which a handoff, question or status. Read from
// each bot session's received mail (`mail` in GET /api/live). Drawn over the flow as arcs in a 48px margin
// left of the bot cards (left edge to left edge, so they never meet the item / worker wires on the right);
// a bot with no card on screen is a chip on the receiving card. With no bot mail nothing is added at all.
import { S } from './strings.js';

const SVG = 'http://www.w3.org/2000/svg';
const MAX_EDGES = 12; // arcs drawn before "+N more"
const CHIPS = 1; // chips on one card before "+N"
export const KINDS = ['handoff', 'question', 'status', 'reply'];
const RANK = { handoff: 0, question: 1, status: 2, reply: 3 }; // an arc of several kinds is drawn as its strongest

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
const two = (n) => String(n).padStart(2, '0');
const hm = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

/**
 * Every bot message of these sessions, paired and grouped (pure: no DOM).
 * A reply sits in the requester's session and names the request (`requestId` = the request's own id), which
 * sits in the answerer's session: a pair is found only when both sessions are given.
 * @returns {{ mail: object[], edges: { key, from, to, kind, msgs, counts }[], replies: number, paired: number }}
 *   mail: each message with `sid` and `to` (the receiving bot); a request has `answer` (its reply) once paired,
 *   a reply has `request`. edges: one per sender → receiver, oldest message first, most messages first; a paired
 *   reply is no edge (it shows under its request), a reply whose request is not here is.
 */
export function callGraph(sessions) {
  const mail = [];
  const seen = new Set();
  for (const s of sessions) {
    if (!s.bot) continue;
    const to = s.botName ?? s.bot;
    for (const m of s.mail ?? []) {
      if (m.id && seen.has(m.id)) continue; // ponytail: the same message in two runs of a bot counts once
      if (m.id) seen.add(m.id);
      mail.push({ ...m, sid: s.id, to });
    }
  }
  const byId = new Map(mail.filter((m) => m.id && m.type !== 'reply').map((m) => [m.id, m]));
  let replies = 0; let paired = 0;
  for (const r of mail) {
    if (r.type !== 'reply') continue;
    replies += 1;
    const q = r.requestId ? byId.get(r.requestId) : undefined;
    if (q) { q.answer ??= r; r.request = q; paired += 1; } // a second reply to one request: the first shows under it
  }
  const groups = new Map();
  for (const m of mail) {
    if (m.request || m.from === m.to) continue;
    const key = `${m.from}\u0000${m.to}`;
    let g = groups.get(key);
    if (!g) { g = { key, from: m.from, to: m.to, msgs: [], counts: {} }; groups.set(key, g); }
    g.msgs.push(m);
    g.counts[m.type] = (g.counts[m.type] ?? 0) + 1;
  }
  const edges = [...groups.values()].map((g) => ({
    ...g, msgs: g.msgs.sort((a, b) => a.at - b.at), kind: Object.keys(g.counts).sort((a, b) => RANK[a] - RANK[b])[0],
  })).sort((a, b) => b.msgs.length - a.msgs.length || a.key.localeCompare(b.key));
  return { mail, edges, replies, paired };
}

/** "Lead → Planner · handoff 3 · status 1" */
export const edgeTitle = (e) => `${e.from} → ${e.to} · ${KINDS.filter((k) => e.counts[k]).map((k) => `${S.calls.kind[k]} ${e.counts[k]}`).join(' · ')}`;

const MIN_W = 16; const MAX_W = 42; // an arc's bulge: next-door cards, the farthest pair in the section
const SPREAD = 8; // ends meeting one card, this far apart

/** Geometry of one arc between two card left edges (x, y1) → (x, y2), bulging `w` px to the left; its vertex for the badge. */
export function arcOf(x, y1, y2, w) {
  return { d: `M${x} ${y1.toFixed(1)} C${(x - w).toFixed(1)} ${y1.toFixed(1)} ${(x - w).toFixed(1)} ${y2.toFixed(1)} ${x - 2} ${y2.toFixed(1)}`, vx: x - w * 0.75, vy: (y1 + y2) / 2 };
}

/** Bulge by how many cards apart the two are (1 = next door) out of the section's farthest pair. */
export const bulgeOf = (dist, maxDist) => (maxDist <= 1 ? MIN_W : MIN_W + ((MAX_W - MIN_W) * (dist - 1)) / (maxDist - 1));

/** Offsets for n ends on one card, centre first, alternating: 0, -8, 8, -16, 16 …, never past the card (h). */
export function spreadOf(n, h) {
  const lim = Math.max(0, h / 2 - 6);
  return Array.from({ length: n }, (_, i) => Math.max(-lim, Math.min(lim, (i % 2 ? -1 : 1) * Math.ceil(i / 2) * SPREAD)));
}

function legendMark(kind) {
  const s = svgEl('svg', { width: 26, height: 8, 'aria-hidden': 'true', class: `bc-lg k-${kind}` });
  s.append(svgEl('line', { x1: 0, y1: 4, x2: 20, y2: 4, class: 'bc-line' }), svgEl('path', { d: kind === 'question' ? 'M20 0.5 L26 4 L20 7.5' : kind === 'status' ? 'M21 1.5 L25.5 4 L21 6.5z' : 'M20 0.5 L26 4 L20 7.5z', class: 'bc-tip' }));
  return s;
}

/**
 * The overlay. `flow` is the live flow section (positioned), `boxes` its lane lists (live, earlier today),
 * `cardOf(sid)` a session's root card, `head` the title row the legend joins; `onOpen(sid)` opens a run.
 * update(sessions) takes the polled sessions, draw() places everything after layout.
 */
export function createBotCalls({ flow, boxes, head, cardOf, onOpen }) {
  const svg = svgEl('svg', { class: 'bc-svg', 'aria-hidden': 'false' });
  const defs = svgEl('defs');
  for (const k of KINDS) {
    const m = svgEl('marker', { id: `bc-tip-${k}`, markerWidth: 8, markerHeight: 8, refX: 7, refY: 4, orient: 'auto', markerUnits: 'userSpaceOnUse', class: `k-${k}` });
    m.append(svgEl('path', { class: 'bc-tip', d: k === 'question' ? 'M0.5 0.5 L7.5 4 L0.5 7.5' : k === 'status' ? 'M2 1.5 L7 4 L2 6.5z' : 'M0 0 L8 4 L0 8z' }));
    defs.append(m);
  }
  svg.append(defs);
  const layer = el('div', 'bc-layer'); // chips and the popover
  const legend = el('span', 'bc-legend');
  legend.tabIndex = 0; // a keyboard stop just before the arcs (they follow it in the page order)
  legend.setAttribute('aria-label', S.calls.legend);
  const lgReply = el('span', 'bc-lg-reply');
  const more = el('button', 'bc-more');
  more.type = 'button';
  legend.append(...['handoff', 'question', 'status'].map((k) => { const s = el('span', `bc-lg-i k-${k}`); s.append(legendMark(k), S.calls.kind[k]); return s; }), lgReply, more);
  const pop = el('div', 'bc-pop');
  pop.setAttribute('role', 'dialog');
  pop.hidden = true;
  layer.append(pop);
  let graph = { mail: [], edges: [], replies: 0, paired: 0 };
  let all = false; // "+N more" pressed
  let on = false; // anything added to the page
  const arcs = new Map(); // edge key -> { g, hit, line, badge }
  const chips = new Map(); // `${sid}\0${key}` -> button
  const chipBoxes = new Map(); // sid -> chip row on that card
  let popKey = null; let popFrom = null; let hover = null;
  let rove = null; // the arc that holds the one Tab stop
  let hoverBot = null; // a card under the pointer (or focused): its arcs in Earlier today show
  const botAt = (t) => { const sid = t?.closest?.('.h-lane')?.dataset.lane; const s = sid && sessionsById.get(sid); return s?.bot ? s.botName ?? s.bot : null; };
  const onOver = (e) => { const b = botAt(e.target); if (b !== hoverBot) { hoverBot = b; draw(); } };
  for (const b of boxes) { b.addEventListener('pointerover', onOver); b.addEventListener('focusin', onOver); b.addEventListener('pointerleave', () => { if (hoverBot) { hoverBot = null; draw(); } }); }

  more.addEventListener('click', () => { all = !all; draw(); });

  function setOn(v) {
    if (v === on) return;
    on = v;
    for (const b of boxes) b.classList.toggle('bc-room', v); // the arcs' margin, only with calls
    if (v) { head.append(legend); head.after(svg, layer); } else { svg.remove(); layer.remove(); legend.remove(); closePop(); }
  }

  function focusEdge(key) {
    hover = key;
    svg.classList.toggle('focus', Boolean(key || popKey));
    layer.classList.toggle('focus', Boolean(key || popKey));
    for (const [k, a] of arcs) a.g.classList.toggle('on', k === key || k === popKey);
    for (const [k, c] of chips) c.classList.toggle('on', k.endsWith(`\u0000${key}`) || k.endsWith(`\u0000${popKey}`));
  }

  function rowOf(m) {
    const b = el('button', 'bc-row');
    b.type = 'button';
    const chip = el('span', `bc-kchip k-${m.type}`, S.calls.kind[m.type]);
    const subj = el('span', 'bc-subj', m.subject || '—');
    subj.title = m.subject;
    b.append(chip, subj, el('span', 'bc-at num', hm(m.at)));
    if (m.type === 'handoff' || m.type === 'question') {
      b.append(m.answer ? el('span', 'bc-ans', S.calls.answered(m.answer.from, hm(m.answer.at))) : el('span', 'bc-ans none', S.calls.noAnswer));
    }
    b.addEventListener('click', () => { closePop(); onOpen(m.sid); });
    return b;
  }

  function openPop(key, opener, x, y) {
    const e = graph.edges.find((g) => g.key === key);
    if (!e) return;
    popKey = key; popFrom = opener;
    const hd = el('div', 'bc-pop-h');
    hd.append(el('b', '', `${e.from} → ${e.to}`), el('span', '', ` · ${edgeTitle(e).split(' · ').slice(1).join(' · ')}`));
    const list = el('div', 'bc-pop-list');
    list.append(...e.msgs.map(rowOf));
    pop.replaceChildren(hd, list);
    pop.setAttribute('aria-label', `${e.from} → ${e.to}`);
    pop.hidden = false;
    const fw = flow.clientWidth;
    pop.style.left = `${Math.max(8, Math.min(x + 12, fw - pop.offsetWidth - 8))}px`;
    pop.style.top = `${Math.max(8, y - 16)}px`;
    focusEdge(hover);
    pop.querySelector('.bc-row')?.focus();
  }
  function closePop() {
    if (pop.hidden) return;
    const from = popFrom;
    popKey = null; popFrom = null;
    if (pop.contains(document.activeElement) || document.activeElement === document.body) from?.focus?.(); // keyboard users land where they were
    pop.hidden = true;
    focusEdge(hover);
  }
  const rel = (r) => { const f = flow.getBoundingClientRect(); return { x: r.left - f.left, y: r.top - f.top, w: r.width, h: r.height }; };
  function openFrom(key, node, ev) {
    if (popKey === key) return closePop();
    const r = rel(node.getBoundingClientRect());
    const f = flow.getBoundingClientRect();
    openPop(key, node, ev?.clientX ? ev.clientX - f.left : r.x + r.w, ev?.clientY ? ev.clientY - f.top : r.y);
  }
  const onKey = (e) => { if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); closePop(); } };
  const onDown = (e) => {
    if (pop.hidden || pop.contains(e.target) || e.target.closest?.('.bc-edge, .bc-chip')) return;
    closePop();
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onDown, true);

  function arcFor(e) {
    let a = arcs.get(e.key);
    if (!a) {
      const g = svgEl('g', { class: 'bc-edge', tabindex: -1, role: 'button' });
      g.dataset.key = e.key;
      const hit = svgEl('path', { class: 'bc-hit' });
      const line = svgEl('path', { class: 'bc-line' });
      const badge = svgEl('g', { class: 'bc-badge' });
      badge.append(svgEl('rect', { width: 26, height: 16, rx: 8 }), svgEl('text', { x: 13, y: 11.5, 'text-anchor': 'middle' }));
      g.append(hit, line, badge);
      g.addEventListener('click', (ev) => openFrom(e.key, g, ev));
      g.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openFrom(e.key, g); return; }
        // one Tab stop for all arcs; the arrows move between them (in the order they are drawn, top to bottom)
        const list = [...svg.querySelectorAll('.bc-edge')].filter((x) => x.style.display !== 'none');
        const i = list.indexOf(g);
        const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[ev.key];
        if (to === undefined || !list.length) return;
        ev.preventDefault();
        const next = list[(to + list.length) % list.length];
        rove = next.dataset.key;
        for (const x of list) x.setAttribute('tabindex', x === next ? '0' : '-1');
        next.focus();
      });
      g.addEventListener('pointerenter', () => focusEdge(e.key));
      g.addEventListener('pointerleave', () => focusEdge(null));
      g.addEventListener('focus', () => focusEdge(e.key));
      g.addEventListener('blur', () => focusEdge(null));
      svg.append(g);
      a = { g, hit, line, badge };
      arcs.set(e.key, a);
    }
    return a;
  }

  function chipFor(sid, e) {
    const k = `${sid}\u0000${e.key}`;
    let c = chips.get(k);
    if (!c) {
      c = el('button', 'bc-chip');
      c.type = 'button';
      c.addEventListener('click', (ev) => openFrom(e.key, c, ev));
      c.addEventListener('pointerenter', () => focusEdge(e.key));
      c.addEventListener('pointerleave', () => focusEdge(null));
      chips.set(k, c);
    }
    c.className = `bc-chip k-${e.kind}`;
    c.textContent = `← ${e.from}${e.msgs.length > 1 ? ` ×${e.msgs.length}` : ''}`;
    c.setAttribute('aria-label', S.calls.aria(e.from, e.to, edgeTitle(e).split(' · ').slice(1).join(', ')));
    return c;
  }

  // the card a bot is drawn as: its first lane on screen (live before earlier today)
  // sec: 0 the running section, 1 earlier today; i: its place in that section
  function cards() {
    const out = new Map();
    boxes.forEach((b, sec) => {
      let i = 0;
      for (const lane of b.children) {
        const sid = lane.dataset?.lane;
        const s = sid ? sessionsById.get(sid) : null;
        i += 1;
        if (!s?.bot) continue;
        const name = s.botName ?? s.bot;
        if (!out.has(name)) out.set(name, { sid, el: cardOf(sid), sec, i });
      }
    });
    return out;
  }

  let sessionsById = new Map();
  function update(sessions) {
    sessionsById = new Map(sessions.map((s) => [s.id, s]));
    graph = callGraph(sessions);
    setOn(graph.edges.length > 0);
    if (popKey && !graph.edges.some((e) => e.key === popKey)) closePop();
  }

  function draw() {
    if (!on) return;
    const at = cards();
    const fr = flow.getBoundingClientRect();
    const box = (n) => { const r = n.getBoundingClientRect(); return { x: r.left - fr.left, y: r.top - fr.top, r: r.right - fr.left, h: r.height }; };
    // an arc only between cards of one section; across sections (or no card) it is a chip on the receiver
    const arcable = (e) => at.get(e.from)?.el && at.get(e.to)?.el && at.get(e.from).sec === at.get(e.to).sec;
    const drawn = graph.edges.filter(arcable);
    const listed = all ? drawn : drawn.slice(0, MAX_EDGES);
    // Earlier today's arcs wait for a card under the pointer, or a chosen arc
    const shown = listed.filter((e) => at.get(e.from).sec === 0 || all || e.key === popKey || hoverBot === e.from || hoverBot === e.to);
    const keepArc = new Set(); const keepChip = new Set();
    svg.setAttribute('width', String(flow.clientWidth));
    svg.setAttribute('height', String(flow.clientHeight));
    const maxDist = Math.max(1, ...shown.map((e) => Math.abs(at.get(e.from).i - at.get(e.to).i)));
    // every end on a card gets its own slot, ordered by where the other card is, so arcs do not cross on it
    const ends = new Map(); // bot -> [{ e, other }]
    for (const e of shown) for (const [me, other] of [[e.from, e.to], [e.to, e.from]]) {
      if (!ends.has(me)) ends.set(me, []);
      ends.get(me).push({ e, other: at.get(other).i });
    }
    const slot = new Map(); // `${bot}\0${key}` -> y offset
    for (const [bot, list] of ends) {
      list.sort((p, q) => p.other - q.other);
      const offs = spreadOf(list.length, box(at.get(bot).el).h).sort((p, q) => p - q);
      list.forEach((x, i) => slot.set(`${bot}\u0000${x.e.key}`, offs[i]));
    }
    const badges = []; // placed badge boxes
    const overlaps = (x, y) => badges.some((b) => Math.abs(b.x - x) < 28 && Math.abs(b.y - y) < 18);
    for (const e of [...shown].sort((p, q) => Math.abs(at.get(p.from).i - at.get(p.to).i) - Math.abs(at.get(q.from).i - at.get(q.to).i))) {
      const a = box(at.get(e.from).el); const b = box(at.get(e.to).el);
      const w = bulgeOf(Math.abs(at.get(e.from).i - at.get(e.to).i), maxDist);
      const x0 = Math.round(Math.min(a.x, b.x));
      const { d, vx, vy } = arcOf(x0, a.y + a.h / 2 + slot.get(`${e.from}\u0000${e.key}`), b.y + b.h / 2 + slot.get(`${e.to}\u0000${e.key}`), w);
      const arc = arcFor(e);
      arc.g.setAttribute('class', `bc-edge k-${e.kind}${arc.g.classList.contains('on') ? ' on' : ''}`);
      arc.g.setAttribute('aria-label', S.calls.aria(e.from, e.to, edgeTitle(e).split(' · ').slice(1).join(', ')));
      arc.hit.setAttribute('d', d);
      arc.line.setAttribute('d', d);
      arc.line.setAttribute('marker-end', `url(#bc-tip-${e.kind})`);
      // a badge that would cover another moves out, toward the outer arcs; with no room left it shows no number (the popover has it)
      let bx = vx;
      while (overlaps(bx, vy) && bx - 14 >= x0 - 46 + 13) bx -= 14; // the margin is 48px, the panel edge 2px further
      const fits = e.msgs.length > 1 && !overlaps(bx, vy);
      arc.badge.style.display = fits ? '' : 'none';
      if (fits) badges.push({ x: bx, y: vy });
      arc.badge.setAttribute('transform', `translate(${(bx - 13).toFixed(1)} ${(vy - 8).toFixed(1)})`);
      arc.badge.lastChild.textContent = `×${e.msgs.length}`;
      arc.top = Math.min(a.y, b.y);
      keepArc.add(e.key);
    }
    // a sender with no card on screen: a chip on the receiving card's top right
    const rows = new Map();
    for (const e of graph.edges) {
      if (arcable(e) || !at.get(e.to)?.el) continue;
      const to = at.get(e.to);
      if (!rows.has(to.sid)) rows.set(to.sid, []);
      rows.get(to.sid).push(chipFor(to.sid, e));
      keepChip.add(`${to.sid}\u0000${e.key}`);
    }
    for (const [sid, list] of rows) {
      let row = chipBoxes.get(sid);
      if (!row) {
        row = el('div', 'bc-chips');
        row.rest = el('button', 'bc-chip bc-rest');
        row.rest.type = 'button';
        row.rest.addEventListener('click', () => { row.classList.toggle('all'); draw(); });
        chipBoxes.set(sid, row); layer.append(row);
      }
      // the busiest CHIPS senders; the rest behind "+N" (a bot renamed mid-day sends under each name)
      const open = row.classList.contains('all');
      const kids = list.length > CHIPS + 1 ? [...(open ? list : list.slice(0, CHIPS)), row.rest] : list;
      row.rest.textContent = open ? '−' : `+${list.length - CHIPS}`;
      row.rest.setAttribute('aria-label', open ? S.calls.fewer : S.calls.more(list.length - CHIPS));
      if (kids.length !== row.children.length || kids.some((c, i) => row.children[i] !== c)) row.replaceChildren(...kids);
      row.style.maxWidth = open ? `${Math.round(box(cardOf(sid)).r - box(cardOf(sid)).x - 20)}px` : '';
      const c = box(cardOf(sid));
      row.style.left = `${c.r - 10}px`;
      row.style.top = `${c.y + 9}px`; // its bottom row sits on the card's top edge
    }
    for (const [sid, row] of chipBoxes) if (!rows.has(sid)) { row.remove(); chipBoxes.delete(sid); }
    for (const [k, a] of arcs) if (!keepArc.has(k)) { a.g.remove(); arcs.delete(k); }
    // page order top to bottom (the arrow keys follow it); moved only when it changed, so focus stays
    const order = [...arcs.values()].sort((p, q) => p.top - q.top || (p.g.dataset.key < q.g.dataset.key ? -1 : 1));
    if (order.some((a, i) => svg.children[i + 1] !== a.g)) svg.append(...order.map((a) => a.g)); // children[0] is <defs>
    if (!arcs.has(rove)) rove = order[0]?.g.dataset.key ?? null;
    for (const a of order) a.g.setAttribute('tabindex', a.g.dataset.key === rove ? '0' : '-1');
    for (const [k, c] of chips) if (!keepChip.has(k)) { c.remove(); chips.delete(k); }
    lgReply.textContent = graph.replies ? S.calls.replies(graph.paired, graph.replies) : '';
    lgReply.hidden = !graph.replies;
    more.hidden = drawn.length <= MAX_EDGES;
    more.textContent = all ? S.calls.fewer : S.calls.more(drawn.length - MAX_EDGES);
  }

  const destroy = () => {
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onDown, true);
    for (const b of boxes) { b.removeEventListener('pointerover', onOver); b.removeEventListener('focusin', onOver); }
  };
  return { update, draw, destroy, graph: () => graph };
}

