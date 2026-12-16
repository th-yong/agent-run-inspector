// Swimlane geometry, shared: the Team view (team-view.js) and the Orca plugin's sidebar panel, both an hour, place
// rows, times and request bars with these. Pure and import-free on purpose: the plugin has no
// build step and keeps a byte-for-byte copy (plugin/src/lane-layout.js, checked by a test). Sizes and the window
// length are arguments (the plugin's: 8 px words, its box and drift widths from the panel's); nothing here knows the DOM.

/** Row centres: the axis first, then the rows, a gap of `divider` above another team's first row (`r.divider`). */
export function laneRows(rows, { row, head, divider }) {
  let y = head;
  const ys = rows.map((r) => { if (r.divider) y += divider; const c = y + row / 2; y += row + (r.workerHeight ?? 0); return c; });
  return { ys, height: y + 4 };
}

/** Time to x: `end` (the window's end, now when live) at `right`, `span` ms earlier at `left`. */
export const timeX = (end, left, right, span) => (t) => right - ((end - t) / span) * (right - left);

/** `s`'s width at `cw` px a character, a wide (Hangul, CJK) one counting WIDE of them; `m` (the Team view's canvas
 *  measureText) measures it instead when given. */
export const WIDE = 1.6; // measured: Hangul ~1.55 of a Latin character at the bars' size
const wide = (c) => /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(c);
export const textW = (s, cw, m) => { if (m) return m(s); let w = 0; for (const c of s) w += wide(c) ? WIDE * cw : cw; return w; };

/** `s` cut with "…" to fit `px` at `cw` px a character (see textW; `m` measures instead); '' when under 4 characters' room. */
export function fitText(s, px, cw, m) {
  if (textW(s, cw, m) <= px + 0.01) return s; // 0.01: sums of fractions (a box sized to its words must fit them)
  if (px < 4 * cw) return '';
  let out = ''; let w = cw; // the "…"
  if (m) { for (const c of s) { if (m(`${out}${c}…`) > px) break; out += c; } return `${out}…`; }
  for (const c of s) { const d = wide(c) ? WIDE * cw : cw; if (w + d > px) break; out += c; w += d; }
  return `${out}…`;
}

/**
 * A title as chips, bars and the story show it: no leading "Re:" or "[project]", owner/repo#N as #N
 * ("Re: [ari] 리뷰: owner/repo#156" reads "리뷰 #156"). The service's work names and both views use this one.
 */
export function cleanTitle(s = '') {
  const t = s.replace(/^((re:|\[[^\]]*\])\s*)+/i, '').replace(/[\w.-]+\/[\w.-]+#(\d+)/g, '#$1').replace(/:\s+#(?=\d)/g, ' #').trim();
  return t || s;
}

export function openTitle({ stage, workName, subject }) {
  const title = stage?.item?.title?.trim();
  return cleanTitle(title && title !== '(hidden)' ? title : workName?.trim() || subject);
}

/**
 * Time to x with idle time folded: a stretch of IDLE or more with no message (`times`) becomes a FOLD px band, the
 * minute beside each message kept, and the rest of the width is shared out over the time left. Without a message
 * nothing folds (plain timeX). Every x of the lanes goes through this: bars, dots, waits, connectors, the axis.
 * @returns {{ x: (t: number) => number, folds: { a, b, x0, x1, idle }[], starts: { t, x }[] }} folds: each band and
 *   the idle time it stands for (message to message, or to the window's edge); starts: where each active stretch begins
 */
export const IDLE = 6 * 60e3; export const FOLD = 28; const EDGE = 60e3;
export function foldX(times, { from, to, left, right, idle = IDLE, fold = FOLD }) {
  const ts = times.filter((t) => t >= from && t <= to).sort((a, b) => a - b);
  const cut = []; // [a, b, idle]: the folded stretches
  if (ts.length) {
    if (ts[0] - from >= idle) cut.push([from, ts[0] - EDGE, ts[0] - from]);
    for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] >= idle) cut.push([ts[i - 1] + EDGE, ts[i] - EDGE, ts[i] - ts[i - 1]]);
    if (to - ts.at(-1) >= idle) cut.push([ts.at(-1) + EDGE, to, to - ts.at(-1)]);
  }
  const f = cut.length ? Math.min(fold, (right - left) / (2 * cut.length)) : 0;
  const k = (right - left - cut.length * f) / (to - from - cut.reduce((n, [a, b]) => n + b - a, 0)); // px a ms of activity
  const segs = []; let t = from; let x = left; // [a, b, x0, px per ms, folded]
  for (const [a, b] of cut) { if (a > t) { segs.push([t, a, x, k]); x += (a - t) * k; } segs.push([a, b, x, f / (b - a), true]); x += f; t = b; }
  if (to > t || !segs.length) segs.push([t, to, x, k]);
  const X = (u) => {
    if (u <= from) return left - (from - u) * k;
    const s = segs.find((g) => u <= g[1]) ?? segs.at(-1);
    return s[2] + (u - s[0]) * s[3];
  };
  return {
    x: X,
    folds: cut.map(([a, b, n]) => ({ a, b, x0: X(a), x1: X(b), idle: n })),
    starts: segs.filter((g) => !g[4]).map((g) => ({ t: g[0], x: g[2] })),
  };
}

/**
 * Each request as a box on its receiver's row. A closed one is as wide as its sender's dot and label, with `tail`
 * (" · 3m") after it while that fits, at most `maxW` px: its width says nothing of how long it took. An open one
 * runs to `right` (now), so a long bar is work still going. Its left end is its send time, on the first of the row's
 * two lanes free there. Both taken: it is pushed right onto the lane that frees first, up to `drift` px; past that it
 * goes into the row's "+N" box there (`more`; a later one close by joins it). An open bar is never folded: it goes on
 * the lane that frees first (pushed, or over what is there). Nothing runs past `right`: a closed box too near it is
 * shrunk, to `minW` at least, then moved left, never back over its lane's last box (on the other lane, up to its full
 * width, when that one frees earlier; with both full, at its full width over the older box there, which is cut like
 * one under open work: the newest wins). The exact time is in its title and card.
 * The label sits inside; an open bar too short for it has it at its left, right-aligned; with under 4 characters of
 * room only the sender's dot is left; its words there may run over the closed boxes before it (not a "+N"), each
 * keeping its start and a few characters. Open work
 * always wins: a closed box on its lane ends before the open bar and its words, cut with …. A closed box's label another
 * closed one on its lane still crosses is dropped whole (its card still says it), never cut. A sender's dot closer than DOT_GAP px to the one before it on
 * its lane is not drawn (`dot` false): one dot stands for both, the card names each sender.
 * `keep` (the Team view and the plugin) gives every box words or a place in "+N":
 * - an open bar or a picked box that would start over its lane's boxes starts after each one's few characters and any
 *   "+N" (its send time is in its card); open work takes the free lane with more room for its words;
 * - a closed box at now with both lanes full goes into "+N" instead of over the older box; a "+N" cuts what it crosses;
 * - a closed box left with only its dot joins the "+N" on its lane (else the row's nearest) or becomes one;
 * - an open bar left with no words: the "+N" in its way moves left (the box before it keeps a few characters), else a
 *   picked box before it keeps only a few characters.
 * A request with `win` (the plugin's open boxes, drawn as wide as their words) gets the same rules as a picked one
 * below, without a number, and more: it never goes over an earlier one (the other lane when that one is clear there) and a
 * "+N" never covers it (the "+N" moves left of it, the closed boxes it then crosses cut, into it when left a dot). A request with a `mark` (the picked work's step number, "③") is the picked work's: with `keep` it is folded into
 * "+N" only when it would be left a dot, never shrunk, and wins over the closed boxes beside it (they are cut, it keeps
 * its words; a picked open bar's words cut them too); in a "+N" its mark widens the box ("+4 ③").
 * @param {{ id, from, to, kind, at, end: number|null, label: string, tail?: string, mark?: string }[]} requests `end`: closed at
 * @param {{ x: (t: number) => number, left: number, right: number, cw: number, pad?: number, leftMax?: number,
 *   maxW?: number, drift?: number, minW?: number, openW?: number, keep?: boolean, measure?: (s: string, q: object) => number, moreGap?: number }} o openW: an open bar at least this wide, ending at
 *   `right` (the plugin: its sender's dot and some room); cw: px per label character (textW); pad: px a box needs besides
 *   its text (the dot); leftMax: widest label left of a bar; measure: a box's words (label and tail) measured in its
 *   request's font instead of `cw` a character (canvas); spacing rules (a few characters, "+N") keep `cw`; moreGap: px
 *   between a "+N" and a box on its lane (GAP, 3; the plugin's 4: its dashed "+N" read as touching at 3)
 * @returns {{ bars: { id, row, lane, x0, x1, open: boolean, place: 'in'|'left'|'dot', text: string, tail: string, dot: boolean }[],
 *   more: { row, lane, x0, x1, ids: string[] }[] }}
 */
export const DOT_GAP = 6; const GAP = 3; const MORE_W = 30; // px: between two boxes on a lane; room for "+N"
export function barLayout(requests, { x, left, right, cw, pad = 18, leftMax = 230, maxW = 170, drift = 60, minW = 40, openW = 3, keep = false, measure, moreGap = GAP }) {
  const MG = moreGap; // px between a "+N" and a box on its lane
  const mq = (q) => measure && ((s) => measure(s, q)); // a box's words in its request's font
  const ends = new Map(); // row -> where lane 1 and lane 2 are free from
  const more = []; const last = new Map(); // row -> its newest "+N"
  const crowdEnd = (row, lane, x) => Math.max(-Infinity, ...more.filter((m) => m.row === row && m.lane === lane && m.x0 < x).map((m) => m.x1 + MG)); // never back over a "+N"
  // a "+N" says its count and the marks of the requests in it ("+4 ③④", each mark once): as wide as that, and its lane
  // free after it, kept left of `right`
  const moreW = (m) => Math.max(22, textW(`+${m.ids.length}`, cw) + (m.marks.length ? cw + textW(m.marks.join(''), cw) : 0) + 12);
  const grow = (m, q) => {
    if (q.mark && !m.marks.includes(q.mark)) m.marks.push(q.mark);
    const w = Math.max(MORE_W, moreW(m)); m.x0 = Math.max(left, Math.min(m.x0, right - w)); m.x1 = m.x0 + w;
    const lanes = ends.get(m.row); lanes[m.lane] = Math.max(lanes[m.lane], m.x1 + MG);
  };
  const bars = []; const wins = new Set(); const picks = new Set(); // picks: the picked work's closed boxes (keep) // wins: closed boxes at now with no lane free, they win like open work
  const byId = new Map(requests.map((q) => [q.id, q]));
  const cut = (b, x1) => { // a closed box ends at x1: its words cut with …, or only its dot
    b.x1 = x1; const room = b.x1 - b.x0 - pad;
    const q = byId.get(b.id);
    if (textW(b.text + b.tail, cw, mq(q)) > room + 0.01) { b.tail = ''; b.text = fitText(q.label, room, cw, mq(q)); }
    if (!b.text) b.place = 'dot';
  };
  const fold = (q, t0, lane) => { // into the row's newest "+N" when close by, else a new one on `lane`
    const g = last.get(q.to);
    if (g && t0 <= g.x1 + drift) { g.ids.push(q.id); grow(g, q); return; }
    if (keep) { // not over open work or a picked box: the other lane, else the row's nearest "+N"
      const fits = (l) => !bars.some((b) => b.row === q.to && b.lane === l && (b.open || (picks.has(b.id) && b.x1 + MG > Math.min(ends.get(q.to)[l] + MG - GAP, right - MORE_W))));
      const n = more.filter((m) => m.row === q.to).sort((p, r) => Math.abs(p.x0 - t0) - Math.abs(r.x0 - t0))[0];
      if (!fits(lane) && fits(1 - lane)) lane = 1 - lane; else if (!fits(lane) && n) { n.ids.push(q.id); grow(n, q); return; }
    }
    const x0 = Math.min(ends.get(q.to)[lane] + MG - GAP, right - MORE_W); // its lane is free GAP after a box: MG
    const m = { row: q.to, lane, x0, x1: x0 + MORE_W, ids: [q.id], marks: [] };
    more.push(m); last.set(q.to, m); grow(m, q);
  };
  const few = pad + 5 * cw; // a box another one wins over keeps its start and a few characters (cut with …), or all of it
  // where words or a box may start after the closed boxes before x on a lane: each keeps a few characters, a picked one
  // all of it; 'picks': only the picked ones count; 'few': a picked one keeps a few characters too
  const keepEnd = (row, lane, x, mode = '') => Math.max(-Infinity, ...bars.filter((b) => !b.open && (mode !== 'picks' || picks.has(b.id)) && b.row === row && b.lane === lane && b.x0 < x)
    .map((b) => b.x0 + Math.min(b.x1 - b.x0, picks.has(b.id) && mode !== 'few' ? Infinity : few) + GAP));
  for (const q of [...requests].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))) {
    const open = q.end == null; const tail = open ? '' : q.tail ?? '';
    const t0 = Math.max(left, x(q.at));
    const lanes = ends.get(q.to) ?? [-Infinity, -Infinity]; ends.set(q.to, lanes);
    let free = lanes.findIndex((e) => e <= t0 + 1);
    if (keep && q.end == null && free === 0 && lanes[1] <= t0 + 1) { // keep: open work takes the free lane with more room for its words
      const st = (l) => Math.max(crowdEnd(q.to, l, t0), keepEnd(q.to, l, t0));
      if (st(1) < st(0)) free = 1;
    }
    const soon = lanes[0] <= lanes[1] ? 0 : 1; const pushed = Math.min(lanes[soon], right - (open ? openW : minW));
    const pick = keep && !open && Boolean(q.mark || q.win); // `win` (the plugin's open boxes): a pick's rules, unnumbered
    // keep: pushed back over its lane's last box (capped short of now) is folded too
    if (free < 0 && !open && !pick && (pushed - t0 > drift || (keep && lanes[soon] > pushed + 0.5))) { fold(q, t0, soon); continue; }
    let lane = free < 0 ? soon : free;
    let x0 = free < 0 && pushed - t0 <= drift ? Math.max(t0, pushed) : t0;
    if (open) x0 = Math.min(x0, right - openW); // never past now
    const w = open ? openW : Math.min(maxW, pad + textW(q.label + tail, cw, mq(q)));
    if (keep && (open || pick) && (free < 0 || pick)) x0 = Math.min(Math.max(x0, crowdEnd(q.to, lane, x0 + (pick ? w : 1)), keepEnd(q.to, lane, x0 + (pick ? w : 1))), right - (open ? openW : minW)); // a pick: after a box or "+N" it would cross
    if (pick) { wins.add(q.id); picks.add(q.id); }
    let x1;
    if (open) x1 = Math.max(x0 + openW, right);
    else {
      x1 = Math.min(right, x0 + w);
      const need = pick ? w : Math.min(minW, w); // a picked box is never shrunk
      if (x1 - x0 < need) { // never back over its lane's last box; the other lane, when that gives it more room
        const here = Math.max(left, lanes[lane], Math.min(x0, x1 - need)); const there = Math.max(left, lanes[1 - lane], Math.min(x0, x1 - w));
        const full = here > x1 - need; // its lane too full for minW (a pick: for all of it; the other lane only if it fits whole there)
        if (full && there < here && (!q.win || there <= x1 - w + 0.5)) { lane = 1 - lane; x0 = there; } else if (full && keep && !pick) { fold(q, t0, lane); continue; } else if (full) { x0 = Math.max(left, crowdEnd(q.to, lane, x0), pick ? -Infinity : Math.min(keepEnd(q.to, lane, x0), x1 - Math.min(w, few)), Math.min(x0, x1 - w)); wins.add(q.id); } else x0 = here; // at now: a few characters of its own too
      }
    }
    if (q.win) { // not over an earlier one: the other lane when that one is clear of them there
      const hit = (l) => bars.some((b) => byId.get(b.id).win && b.row === q.to && b.lane === l && b.x1 + GAP > x0 && b.x0 < x1);
      if (hit(lane) && !hit(1 - lane)) lane = 1 - lane;
    }
    // its words left of it stop at a "+N" and leave each box a few characters; the picked work's (keep) leave only a
    // picked box whole: a box under them is cut, into "+N" when left a dot
    const stop = Math.max(left, crowdEnd(q.to, lane, x0), keepEnd(q.to, lane, x0, keep && open && q.mark ? 'picks' : ''));
    lanes[lane] = Math.max(lanes[lane], x1 + GAP);
    let place = 'in'; let text; let t = '';
    if (!open && textW(q.label + tail, cw, mq(q)) <= x1 - x0 - pad + 0.01) { text = q.label; t = tail; } else text = fitText(q.label, x1 - x0 - pad, cw, open ? undefined : mq(q));
    if (open && text !== q.label) {
      const room = Math.min(x0 - stop - 8, leftMax);
      const outside = fitText(q.label, room, cw);
      if (outside.length > text.length) { place = 'left'; text = outside; }
    }
    if (!text) place = 'dot';
    bars.push({ id: q.id, row: q.to, lane, x0, x1, open, place, text, tail: t, dot: true });
  }
  // ponytail: O(n²) over a window's bars (at most MAX_BARS, 40)
  const same = (b, o) => o !== b && o.row === b.row && o.lane === b.lane;
  // open work always wins: a closed box on its lane ends before the open bar and its words left of it, cut with …
  const under = (o, older) => { // the closed boxes before an open bar (or a box that wins) end before it and its words
    const from = (o.place === 'left' ? o.x0 - 5 - textW(o.text, cw) - (keep ? cw / 2 : 0) : o.x0) - GAP; // keep: cw / 2 more, the estimate runs short by a few px
    for (const b of older) if (!b.open && same(b, o) && b.x1 > from) cut(b, Math.max(from, b.x0 + 10)); // under the words whole: a stub with its dot
  };
  bars.forEach((o, i) => { if (o.open || wins.has(o.id)) under(o, bars.slice(0, i)); }); // the older ones: a newer box at now wins over an older one
  for (const b of bars) {
    if (!b.open && !wins.has(b.id) && b.text && bars.some((o) => same(b, o) && o.x0 < b.x1 && b.x0 < o.x1)) { b.text = ''; b.tail = ''; b.place = 'dot'; }
    const i = bars.indexOf(b);
    if (bars.slice(0, i).some((o) => same(b, o) && o.dot && Math.abs(o.x0 - b.x0) < DOT_GAP)) b.dot = false;
  }
  if (keep) {
    // a "+N" never ends past `right`, nor covers a `win` box (one folded before it, there when the box came): it moves left
    const moveTo = (m, x0, w) => { // a "+N" moved left: the closed boxes it would cross end before it
      m.x0 = Math.max(left, x0); m.x1 = m.x0 + w;
      for (const b of [...bars]) {
        if (b.open || picks.has(b.id) || !same(b, m) || b.x0 >= m.x0 || b.x1 <= m.x0 - MG) continue;
        cut(b, Math.max(m.x0 - MG, b.x0 + 10));
        if (!b.text) { m.ids.push(b.id); bars.splice(bars.indexOf(b), 1); } // left a dot: it joins the "+N"
      }
    };
    const clearPicks = () => {
      for (const m of more) { const w = moreW(m); if (m.x0 + w > right) moveTo(m, right - w, w); } // never past `right` (now)
      for (const p of bars.filter((b) => byId.get(b.id).win).sort((u, v) => v.x0 - u.x0)) {
        for (const m of more) if (m.row === p.row && m.lane === p.lane && m.x0 < p.x1 + MG && m.x1 + MG > p.x0) { const w = Math.max(MORE_W, moreW(m)); moveTo(m, p.x0 - MG - w, w); }
      }
    };
    clearPicks();
    // a "+N" near now (with no room, a box there joins one) cuts the closed boxes it would cross, like open work
    for (const m of more) for (const b of bars) if (!b.open && !picks.has(b.id) && b.row === m.row && b.lane === m.lane && b.x0 < m.x0 && b.x1 > m.x0 - MG) cut(b, Math.max(m.x0 - MG, b.x0 + 10));
    // a closed box left with only its dot (a picked one too: its mark goes with it) joins the "+N" before it on its lane
    // (else the one after it, else the row's nearest), or becomes one where it has the room
    for (const b of bars.filter((o) => !o.open && !o.text)) {
      const on = more.filter((g) => g.row === b.row && g.lane === b.lane).sort((p, q) => p.x0 - q.x0);
      const near = more.filter((g) => g.row === b.row).sort((p, q) => Math.abs(p.x0 - b.x0) - Math.abs(q.x0 - b.x0))[0];
      const m = on.filter((g) => g.x0 < b.x0).at(-1) ?? on[0] ?? (b.x1 - b.x0 < 22 ? near : undefined);
      const clear = !bars.some((o) => o !== b && !o.open && o.row === b.row && o.lane === b.lane && o.x0 < b.x0 + 22 && b.x0 < o.x1); // open words over it give way below
      if (m) { m.ids.push(b.id); grow(m, byId.get(b.id)); } else if (clear) more.push({ row: b.row, lane: b.lane, x0: b.x0 + MG - GAP, x1: Math.max(b.x1, b.x0 + MG - GAP + 22), ids: [b.id], marks: [] });
      else continue;
      bars.splice(bars.indexOf(b), 1);
    }
    clearPicks(); // a "+N" grown by a box joining it
    // an open bar's words left of it again (a "+N" may be new, each now as wide as its words, not the 30 px it held);
    // with none: a "+N" in the way moves left, the box before it keeping a few characters
    for (const m of more) m.x1 = m.x0 + moreW(m);
    for (const o of bars.filter((b) => b.open && b.place !== 'in')) {
      const label = byId.get(o.id).label; const mode = byId.get(o.id).mark ? 'picks' : '';
      const stopAt = (x, md = mode) => Math.max(left, crowdEnd(o.row, o.lane, x), keepEnd(o.row, o.lane, x, md));
      const fit = (md) => fitText(label, Math.min(o.x0 - stopAt(o.x0, md) - 8, leftMax), cw);
      const m = more.filter((g) => g.row === o.row && g.lane === o.lane && g.x0 < o.x0).sort((p, q) => p.x0 - q.x0).at(-1);
      let text = '';
      for (const md of [mode, 'few']) { // still none: a picked box before it (or before that "+N") keeps only a few characters too
        if ((text = fit(md))) break;
        if (m && m.x1 + MG >= stopAt(o.x0, md) - 0.5) {
          const w = m.x1 - m.x0; const x0 = Math.max(stopAt(m.x0, md), Math.min(m.x0, o.x0 - 8 - 6 * cw - MG - w));
          m.x0 = x0; m.x1 = x0 + w;
          for (const b of bars) if (!b.open && b.row === o.row && b.lane === o.lane && b.x0 < x0 && b.x1 > x0 - MG) cut(b, x0 - MG);
        }
        if ((text = fit(md))) break;
      }
      o.place = text ? 'left' : 'dot'; o.text = text;
      if (text) under(o, bars.filter((b) => b.x0 < o.x0));
    }
  }
  for (const m of more) { m.x1 = m.x0 + moreW(m); delete m.marks; }
  return { bars, more };
}

/** A step number as its circled figure (① … ⑳), "(21)" past that. */
export const circled = (n) => (n >= 1 && n <= 20 ? String.fromCodePoint(0x245f + n) : `(${n})`);

/**
 * The picked work's connectors: each step's bars joined to the step before. A line starts and ends on a bar's edge,
 * never inside it, and meets a bar at its left end: it drops onto the later bar's top or bottom edge (the side facing
 * the earlier bar) just inside its start, so a label written left of the bar stays clear. It leaves the earlier bar from
 * its right end when that ended first (across, then down), from its left end when it was pushed right past the later
 * bar's start, else from its top or bottom edge. Bars of one step and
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
        // the parent pushed right of where this one starts: from its left end, back across, then down
        out.push({ id: b.id, d: p.x1 <= x ? `M${p.x1} ${p.y}H${x}${end}` : p.x0 + 1 > x ? `M${p.x0} ${p.y}H${x}${end}` : `M${x} ${up ? p.y0 : p.y1}${end}` });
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
/**
 * The texts over the time axis that are kept: the end ("now") always; each time `gap` px or more after the last time
 * kept and clear of the rest; a fold's "⋯14m" only where it crosses nothing kept (its band stays without it) and,
 * with `foldGap`, that far from each time kept (start to start, as times; the plugin: 40).
 * @param {{ kind: 'end'|'time'|'fold', x0: number, x1: number }[]} ticks times in x order; x0..x1: its text
 * @returns {boolean[]} keep, one per tick
 */
export function axisKeep(ticks, gap = 40, foldGap = 0) {
  const kept = ticks.filter((t) => t.kind === 'end');
  const clear = (t) => kept.every((k) => t.x1 + 2 <= k.x0 || t.x0 >= k.x1 + 2);
  const keep = ticks.map((t) => t.kind === 'end');
  let last = -Infinity;
  for (const kind of ['time', 'fold']) {
    ticks.forEach((t, i) => {
      if (t.kind !== kind || !clear(t) || (kind === 'time' && t.x0 < last + gap)) return;
      if (kind === 'fold' && kept.some((k) => k.kind === 'time' && Math.abs(t.x0 - k.x0) < foldGap)) return;
      keep[i] = true; kept.push(t); if (kind === 'time') last = t.x0;
    });
  }
  return keep;
}

/**
 * Where focus goes once a request is picked from a "+N" list (the list is gone): its bar, else the "+N" box it is in.
 * @param {string} id @param {Map<string, string[]>} mores "+N" key -> its requests @param {Map<string, Element>} kept key -> element ("b:<id>" a bar)
 */
export const homeOf = (id, mores, kept) => kept.get(`b:${id}`) ?? kept.get([...mores].find(([, ids]) => ids.includes(id))?.[0]);

export function keepFocus(box, rebuild) {
  const a = box.ownerDocument?.activeElement; const f = a && box.contains(a) ? a.dataset?.f : undefined;
  rebuild();
  if (f !== undefined) [...box.querySelectorAll('[data-f]')].find((n) => n.dataset.f === f)?.focus();
}
