// Home: this machine's load (GET /api/system) and every running session as a live flow (GET /api/live):
// the session's main agent on the left, its working agents to the right, joined by wires that light up
// while they work. Polled only while Home is on screen and the page is visible.
import { S } from './strings.js';
import { fmtDuration } from './format.js';
import { providerTile } from './card.js';
import { nowOf } from './mini.js';

const LIVE_MS = 3000;
const SYS_MS = 2000;
const HISTORY = 45; // CPU samples in the sparkline (~90 s)
const SHOWN = 6; // working agents drawn per session; the rest are counted
const SPARKS_MAX = 12;
const SVG = 'http://www.w3.org/2000/svg';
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

/** One session's flow: its main agent, the working agents in two columns (depth 1, deeper) with the
 *  node each hangs from, and how many finished or did not fit. */
export function laneOf(session, max = SHOWN) {
  const agents = session.agents ?? [];
  const root = agents.find((a) => a.depth === 0) ?? null;
  const kids = agents.filter((a) => a.depth > 0);
  const running = kids.filter((a) => a.status === 'running').sort((a, b) => (b.nowStart || b.start) - (a.nowStart || a.start));
  const shown = running.slice(0, max);
  const ids = new Set(shown.map((a) => a.id));
  const nodes = shown.map((a) => ({ ...a, from: a.parentId && ids.has(a.parentId) ? a.parentId : root?.id ?? null, col: a.depth > 1 && a.parentId && ids.has(a.parentId) ? 2 : 1 }));
  return { root, nodes, done: kids.length - running.length, more: running.length - shown.length };
}

/** Calls per minute from two totals `dt` ms apart; a session that left the list is not negative work. */
export const ratePerMin = (prev, next, dt) => (dt > 0 ? Math.max(0, ((next - prev) / dt) * 60000) : 0);

const pct = (v) => (v == null ? '—' : String(Math.round(v * 100)));

function tile(key) {
  const t = el('div', 'h-tile');
  const k = el('div', 'h-tile-k', key);
  const v = el('div', 'h-tile-v num');
  const sub = el('div', 'h-tile-sub num');
  t.append(k, v, sub);
  return { el: t, v, sub };
}

function createHud() {
  const box = el('div', 'h-hud');
  const cpu = tile(S.home.cpu);
  const spark = svgEl('svg', { class: 'h-spark', viewBox: `0 0 ${HISTORY - 1} 30`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const area = svgEl('polygon', { class: 'h-spark-area' });
  const line = svgEl('polyline', { class: 'h-spark-line' });
  spark.append(area, line);
  cpu.el.append(spark);
  const mem = tile(S.home.memory);
  const bar = el('div', 'h-bar');
  const fill = el('i');
  bar.append(fill);
  mem.el.insertBefore(bar, mem.sub);
  const load = tile(S.home.load);
  const gauge = svgEl('svg', { class: 'h-gauge', viewBox: '0 0 44 44', 'aria-hidden': 'true' });
  const C = 2 * Math.PI * 18;
  const arc = svgEl('circle', { class: 'h-gauge-v', cx: 22, cy: 22, r: 18, 'stroke-dasharray': `0 ${C}`, transform: 'rotate(-90 22 22)' });
  gauge.append(svgEl('circle', { class: 'h-gauge-bg', cx: 22, cy: 22, r: 18 }), arc);
  load.el.append(gauge);
  const live = tile(S.home.live);
  box.append(cpu.el, mem.el, load.el, live.el);
  const hist = [];
  return {
    el: box,
    system(s) {
      if (s.cpu != null) hist.push(s.cpu);
      while (hist.length > HISTORY) hist.shift();
      cpu.v.replaceChildren(pct(s.cpu), el('span', 'h-tile-u', '%'));
      cpu.sub.textContent = S.home.cores(s.cores);
      const pts = hist.map((v, i) => `${i + HISTORY - hist.length},${(30 - v * 28).toFixed(1)}`);
      line.setAttribute('points', pts.join(' '));
      area.setAttribute('points', pts.length ? `${HISTORY - hist.length},30 ${pts.join(' ')} ${HISTORY - 1},30` : '');
      const gb = s.mem.total / 2 ** 30;
      mem.v.replaceChildren(pct(s.mem.used), el('span', 'h-tile-u', '%'));
      mem.sub.textContent = S.home.memOf(Math.round(gb));
      fill.style.width = `${Math.round((s.mem.used ?? 0) * 100)}%`;
      const [l1, l5, l15] = s.load;
      load.v.replaceChildren(l1.toFixed(1));
      load.sub.textContent = S.home.loadAvg(l5.toFixed(1), l15.toFixed(1));
      const busy = Math.min(1, l1 / Math.max(1, s.cores));
      arc.setAttribute('stroke-dasharray', `${(busy * C).toFixed(1)} ${C.toFixed(1)}`);
      load.el.classList.toggle('hot', busy > 0.85);
    },
    live({ sessions, agents, rate }) {
      live.v.replaceChildren(String(agents), el('span', 'h-tile-u', S.home.agentsUnit));
      live.sub.textContent = S.home.liveSub(sessions, Math.round(rate));
    },
  };
}

function rootTitle(s) {
  return s.bot ? `${S.list.bot} · ${s.title && !s.routine ? s.title : s.bot}` : s.title || s.project || S.list.untitled;
}

function nowText(a, now) {
  if (!a) return '';
  if (a.now) return `${a.now}${a.nowStart ? ` · ${fmtDuration(now - a.nowStart)}` : ''}`;
  return S.home.thinking;
}

export function createHome({ onOpen, fetchLive, fetchSystem }) {
  const root = el('div', 'home');
  const hud = createHud();
  const flow = el('section', 'h-flow');
  const head = el('div', 'h-flow-head');
  head.append(el('span', 'h-tile-k', S.home.flow), el('span', 'h-flow-live num'));
  const lanesBox = el('div', 'h-lanes');
  flow.append(head, lanesBox);
  root.append(hud.el, flow);
  root.addEventListener('click', (e) => {
    const n = e.target.closest('[data-sid]');
    if (n) onOpen(n.dataset.sid, n.dataset.aid || null);
  });

  const lanes = new Map(); // session id -> { el, svg, rootBtn, cols, chips: Map, lane }
  const lastCalls = new Map(); // agent id -> calls seen
  let sparks = 0;
  let prevTotal = null;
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

  function laneFor(s) {
    let l = lanes.get(s.id);
    if (!l) {
      const box = el('div', 'h-lane');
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
      const c1 = el('div', 'h-lane-col');
      const c2 = el('div', 'h-lane-col');
      box.append(svg, rootBtn, c1, c2);
      l = { el: box, svg, rootBtn, orb, nm, now, meta, cols: [c1, c2], chips: new Map(), wires: new Map(), model: null };
      lanes.set(s.id, l);
    }
    return l;
  }

  function place(parent, kids) {
    const same = parent.children.length === kids.length && kids.every((k, i) => parent.children[i] === k);
    if (!same) parent.replaceChildren(...kids); // moving nodes restarts their animations: only when the order changed
  }

  function paintLive(sessions) {
    const now = Date.now();
    const order = [];
    let agents = 0;
    let total = 0;
    for (const s of sessions) {
      const model = laneOf(s);
      const l = laneFor(s);
      l.model = model;
      l.el.classList.toggle('bot', Boolean(s.bot));
      l.el.classList.toggle('routine', Boolean(s.routine));
      if (!l.orb.firstChild || l.orb.dataset.m !== (model.root?.model ?? s.models?.[0] ?? '')) {
        l.orb.dataset.m = model.root?.model ?? s.models?.[0] ?? '';
        l.orb.replaceChildren(providerTile(l.orb.dataset.m || null));
      }
      l.nm.replaceChildren(...(s.bot ? [el('span', 'badge bot', S.list.bot), document.createTextNode(s.routine ? s.title ?? s.bot : s.bot)] : [document.createTextNode(rootTitle(s))]));
      const n = nowOf(s.agents ?? []);
      l.now.textContent = n ? `${n.agent.depth > 0 ? `${n.agent.name} · ` : ''}${n.tool ?? S.home.thinking}${n.since ? ` · ${fmtDuration(now - n.since)}` : ''}` : s.background ? S.status.background : S.home.idle;
      l.meta.textContent = S.home.rootMeta((s.agents?.length ?? 1), fmtDuration(now - (s.start || now)));
      const cols = [[], []];
      const keep = new Set();
      for (const a of model.nodes) {
        const c = chipFor(l, a, s.id);
        c.now.textContent = nowText(a, now);
        cols[a.col - 1].push(c.el);
        keep.add(a.id);
      }
      for (const [id, c] of l.chips) if (!keep.has(id)) { c.el.remove(); l.chips.delete(id); }
      const tail = [];
      if (model.more) tail.push(el('span', 'h-node h-more num', S.home.more(model.more)));
      if (model.done) {
        const d = el('button', 'h-node h-done-chip num', S.home.done(model.done));
        d.type = 'button';
        d.dataset.sid = s.id;
        tail.push(d);
      }
      place(l.cols[0], [...cols[0], ...tail]);
      place(l.cols[1], cols[1]);
      l.el.classList.toggle('solo', !cols[0].length && !tail.length);
      order.push(l.el);
      for (const a of s.agents ?? []) {
        if (a.status === 'running') agents += 1;
        total += a.calls ?? 0;
      }
    }
    for (const [id, l] of lanes) if (!sessions.some((s) => s.id === id)) { l.el.remove(); lanes.delete(id); }
    if (!sessions.length) lanesBox.replaceChildren(emptyNote());
    else place(lanesBox, order);
    return { agents, total };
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
      const from = (a) => (a.from && a.from !== l.model.root?.id ? l.chips.get(a.from)?.el : l.rootBtn) ?? l.rootBtn;
      for (const a of l.model.nodes) {
        const c = l.chips.get(a.id);
        if (c) paths.push({ id: a.id, a: at(from(a), 'r'), b: at(c.el, 'l'), run: true });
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

  const ro = new ResizeObserver(() => drawWires());
  ro.observe(lanesBox);

  async function pollLive() {
    if (document.hidden) return;
    try {
      const sessions = await fetchLive();
      if (!alive) return;
      const t = Date.now();
      const { agents, total } = paintLive(sessions);
      if (prevTotal) rate = rate * 0.5 + ratePerMin(prevTotal.total, total, t - prevTotal.t) * 0.5;
      prevTotal = { total, t };
      hud.live({ sessions: sessions.length, agents, rate });
      head.lastChild.textContent = S.home.flowCount(sessions.length);
      requestAnimationFrame(() => { drawWires(); sparkle(sessions); });
    } catch { /* offline: the next poll tries again */ }
  }
  async function pollSystem() {
    if (document.hidden) return;
    try {
      const s = await fetchSystem();
      if (alive) hud.system(s);
    } catch { /* next poll */ }
  }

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
      timers.forEach(clearInterval);
      timers = [];
      ro.disconnect();
      root.remove();
    },
  };
}
