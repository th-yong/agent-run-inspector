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
 * The label ("Sender: subject", "? " before a question) sits inside the bar; an open bar too short for it has it at
 * its left, right-aligned; with under 4 characters of room only the sender's dot is left. A closed (not expired)
 * bar is followed by "↩ Sender" when that fits before the right edge; the next bar on its lane starts after it. A closed
 * bar's label or "↩ Sender" that another bar on its lane would still cross (a third bar, two lanes full) is dropped
 * whole (its sheet still says it), never cut.
 * @param {{ id, from, to, kind, at, end: number|null, expired?: boolean, label: string, sender?: string }[]} requests `end`:
 *   closed at; sender: how "↩" names the sender (default `from`)
 * @param {{ x: (t: number) => number, left: number, right: number, cw: number, pad?: number, leftMax?: number }} o
 *   cw: px per label character; pad: px a bar's label needs besides its text (the dot); leftMax: widest label left of
 *   a bar
 * @returns {{ id, row, lane, x0, x1, open: boolean, place: 'in'|'left'|'dot', text: string, back: string }[]}
 */
export function barLayout(requests, { x, left, right, cw, pad = 18, leftMax = 230 }) {
  const ends = new Map(); // row -> [lane 1's end, lane 2's end]
  const bars = [...requests].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).map((q) => {
    const open = q.end == null;
    const x0 = Math.max(left, x(q.at)); const x1 = Math.max(x0 + 3, open ? right : Math.min(right, x(q.end)));
    const lanes = ends.get(q.to) ?? [-Infinity, -Infinity]; ends.set(q.to, lanes);
    const lane = lanes[0] <= x0 + 1 ? 0 : 1;
    const backText = !open && !q.expired ? `↩ ${q.sender ?? q.from}` : '';
    const showBack = Boolean(backText) && x1 + 4 + backText.length * cw <= right;
    lanes[lane] = Math.max(lanes[lane], x1 + (showBack ? 4 + backText.length * cw : 0));
    let place = 'in'; let text = fitText(q.label, x1 - x0 - pad, cw);
    if (open && text !== q.label) {
      const room = Math.min(x0 - left - 8, leftMax);
      const outside = fitText(q.label, room, cw);
      if (outside.length > text.length) { place = 'left'; text = outside; }
    }
    if (!text) place = 'dot';
    return { id: q.id, row: q.to, lane, x0, x1, open, place, text, back: showBack ? backText : '' };
  });
  // ponytail: O(n²) over a window's bars (at most MAX_BARS, 40)
  const crossed = (b, x0, x1) => bars.some((o) => o !== b && o.row === b.row && o.lane === b.lane && o.x0 < x1 && x0 < o.x1);
  for (const b of bars) {
    if (b.open) continue;
    if (b.back && crossed(b, b.x1, b.x1 + 4 + b.back.length * cw)) b.back = '';
    if (b.text && crossed(b, b.x0, b.x1)) { b.text = ''; b.place = 'dot'; }
  }
  return bars;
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
