// Swimlane geometry, shared: the Team view (team-view.js, a 1-hour window) and the Orca plugin's sidebar panel
// (15 minutes) place rows, times and request bars with these. Pure and import-free on purpose: the plugin has no
// build step and keeps a byte-for-byte copy (plugin/src/lane-layout.js, checked by a test). Sizes and the window
// length are arguments; nothing here knows the DOM.

/** Row centres: the axis first, then the rows, a gap of `divider` above another team's first row (`r.divider`). */
export function laneRows(rows, { row, head, divider }) {
  let y = head;
  const ys = rows.map((r) => { if (r.divider) y += divider; const c = y + row / 2; y += row; return c; });
  return { ys, height: y + 4 };
}

/** Time to x: `end` (the window's end, now when live) at `right`, `span` ms earlier at `left`. */
export const timeX = (end, left, right, span) => (t) => right - ((end - t) / span) * (right - left);

/** `s` cut with "…" to fit `px` at `cw` px a character; '' when under 4 characters would be left. */
export function fitText(s, px, cw) {
  const n = Math.floor(px / cw);
  return n >= s.length ? s : n < 4 ? '' : `${s.slice(0, n - 1)}…`;
}

/**
 * Each request as a bar on its receiver's row, from when it was sent to when it closed (open: to the right edge).
 * Two sub-lanes per row, filled greedily by start time; a third overlapping bar goes on lane 2 over the other.
 * The label (its work's name, "? " before a question) sits inside the bar; an open bar too short for it has it at
 * its left, right-aligned; with under 4 characters of room only the sender's dot is left. A closed bar's label that
 * another bar on its lane would still cross (a third bar, two lanes full) is dropped whole (its card still says it),
 * never cut. A sender's dot closer than DOT_GAP px to the one before it on its lane is not drawn (`dot` false): one
 * dot stands for both, the card names each sender.
 * @param {{ id, from, to, kind, at, end: number|null, label: string }[]} requests `end`: closed at
 * @param {{ x: (t: number) => number, left: number, right: number, cw: number, pad?: number, leftMax?: number }} o
 *   cw: px per label character; pad: px a bar's label needs besides its text (the dot); leftMax: widest label left of a bar
 * @returns {{ id, row, lane, x0, x1, open: boolean, place: 'in'|'left'|'dot', text: string, dot: boolean }[]}
 */
export const DOT_GAP = 6;
export function barLayout(requests, { x, left, right, cw, pad = 18, leftMax = 230 }) {
  const ends = new Map(); // row -> [lane 1's end, lane 2's end]
  const bars = [...requests].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).map((q) => {
    const open = q.end == null;
    const x0 = Math.max(left, x(q.at)); const x1 = Math.max(x0 + 3, open ? right : Math.min(right, x(q.end)));
    const lanes = ends.get(q.to) ?? [-Infinity, -Infinity]; ends.set(q.to, lanes);
    const lane = lanes[0] <= x0 + 1 ? 0 : 1;
    lanes[lane] = Math.max(lanes[lane], x1);
    let place = 'in'; let text = fitText(q.label, x1 - x0 - pad, cw);
    if (open && text !== q.label) {
      const room = Math.min(x0 - left - 8, leftMax);
      const outside = fitText(q.label, room, cw);
      if (outside.length > text.length) { place = 'left'; text = outside; }
    }
    if (!text) place = 'dot';
    return { id: q.id, row: q.to, lane, x0, x1, open, place, text, dot: true };
  });
  // ponytail: O(n²) over a window's bars (at most MAX_BARS, 40)
  const same = (b, o) => o !== b && o.row === b.row && o.lane === b.lane;
  for (const b of bars) {
    if (!b.open && b.text && bars.some((o) => same(b, o) && o.x0 < b.x1 && b.x0 < o.x1)) { b.text = ''; b.place = 'dot'; }
    const i = bars.indexOf(b);
    if (bars.slice(0, i).some((o) => same(b, o) && o.dot && Math.abs(o.x0 - b.x0) < DOT_GAP)) b.dot = false;
  }
  return bars;
}

/** A step number as its circled figure (① … ⑳), "(21)" past that. */
export const circled = (n) => (n >= 1 && n <= 20 ? String.fromCodePoint(0x245f + n) : `(${n})`);

/**
 * The picked work's connectors: each step's bars joined to the step before. A line starts and ends on a bar's edge,
 * never inside it, and meets a bar at its left end: it drops onto the later bar's top or bottom edge (the side facing
 * the earlier bar) just inside its start, so a label written left of the bar stays clear. It leaves the earlier bar from
 * its right end when that ended first (across, then down), else from its top or bottom edge. Bars of one step and
 * parent that start within SHARE px of one another hang from one vertical trunk. A bar's parent is the earlier step's
 * bar whose receiver sent it, else that step's first. Only the steps drawn as bars are joined. The lines are drawn
 * under the bars, whose opaque backing hides a line that crosses another row.
 * @param {{ id, step: number, from, to, x0, x1, y, y0, y1 }[]} bars y: the bar's middle; y0, y1: its top and bottom
 * @returns {{ id, d: string }[]} id: the later bar's
 */
const IN = 3; const SHARE = 8; // px: a line meets a bar this far inside its start; starts this close share a trunk
export function chainPaths(bars) {
  const by = new Map();
  for (const b of [...bars].sort((p, q) => p.x0 - q.x0)) { if (!by.has(b.step)) by.set(b.step, []); by.get(b.step).push(b); }
  const steps = [...by.keys()].sort((a, b) => a - b);
  const out = [];
  steps.forEach((n, i) => {
    if (!i) return;
    const prev = by.get(steps[i - 1]);
    const trunks = []; // [parent, bars] in x order: a new trunk where a bar starts SHARE px past the trunk's first
    for (const b of by.get(n)) {
      const p = prev.find((q) => q.to === b.from) ?? prev[0];
      const t = trunks.find(([tp, bs]) => tp === p && b.x0 - bs[0].x0 < SHARE);
      if (t) t[1].push(b); else trunks.push([p, [b]]);
    }
    for (const [p, bs] of trunks) {
      const x = Math.min(Math.max(...bs.map((b) => b.x0)) + IN, ...bs.map((b) => b.x1 - 1));
      for (const b of bs) {
        const up = b.y < p.y; const end = `V${up ? b.y1 : b.y0}`;
        out.push({ id: b.id, d: p.x1 <= x ? `M${p.x1} ${p.y}H${x}${end}` : `M${Math.max(p.x0 + 1, x)} ${up ? p.y0 : p.y1}${end}` });
      }
    }
  });
  return out;
}

/** Whether any of `bars` ({ row, lane, x0, x1 }) on `row`'s `lane` reaches into x0…x1 (where "waiting on …" would sit). */
export const laneTaken = (bars, row, lane, x0, x1) => bars.some((b) => b.row === row && b.lane === lane && b.x0 < x1 && x0 < b.x1);

/** How `name` reads beside `here`'s row: its row label (no team) in the same team, its full name in another. */
export function nameBeside(rows, here, name) {
  const a = rows.find((r) => r.name === here); const b = rows.find((r) => r.name === name);
  return b && (!a || a.team === b.team) ? b.label : name;
}

/** The asker's rows while they wait: one per sender with open requests, the receivers merged ("waiting on Dev, QA"),
 *  and each open request's send→now hairline. */
export function waitLayout(requests, { x, left }) {
  const rows = new Map();
  for (const q of [...requests].sort((a, b) => a.at - b.at)) {
    if (q.end != null) continue;
    const w = rows.get(q.from) ?? { row: q.from, names: [], lines: [] };
    rows.set(q.from, w);
    if (!w.names.includes(q.to)) w.names.push(q.to);
    w.lines.push({ id: q.id, x0: Math.max(left, x(q.at)) });
  }
  return [...rows.values()];
}

/**
 * Labels that would cross one another. Boxes marked `win` (open work, "waiting on …") are always kept; every other box
 * is kept, in the order given, only when it stays `gap` px clear of all the boxes kept so far. Dropped text still lives
 * in its bar's title.
 * @param {{ x0, x1, y0, y1, win?: boolean }[]} boxes
 * @returns {boolean[]} keep, one per box
 */
export function clearLabels(boxes, gap = 4) {
  const hit = (a, b) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 && b.y0 < a.y1;
  const keep = boxes.map((b) => Boolean(b.win));
  const kept = boxes.filter((b) => b.win);
  boxes.forEach((b, i) => { if (!b.win && !kept.some((k) => hit(b, k))) { keep[i] = true; kept.push(b); } });
  return keep;
}

/** Rebuild a box without losing focus: the element focused in it before (marked `data-f`) gets it back afterwards. */
export function keepFocus(box, rebuild) {
  const a = box.ownerDocument?.activeElement; const f = a && box.contains(a) ? a.dataset?.f : undefined;
  rebuild();
  if (f !== undefined) [...box.querySelectorAll('[data-f]')].find((n) => n.dataset.f === f)?.focus();
}
