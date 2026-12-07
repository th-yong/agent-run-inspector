// The bar layout the Team view and the plugin share (web/lane-layout.js), with made-up requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barLayout, chainPaths, circled, fitText, keepFocus, laneRows, laneTaken, nameBeside, timeX, waitLayout } from '../web/lane-layout.js';

const M = 60e3; const END = 1_000_000_000;
const x = timeX(END, 0, 600, 60 * M); // 10 px a minute
const q = (id, to, at, end, extra = {}) => ({ id, from: 'Lead', to, kind: 'handoff', at: END - at * M, end: end == null ? null : END - end * M, label: `Lead: task ${id}`, ...extra });
const o = { x, left: 0, right: 600, cw: 6 };

test('rows: centres from the axis down, a gap above another team', () => {
  assert.deepEqual(laneRows([{}, {}, { divider: true }], { row: 20, head: 10, divider: 5 }), { ys: [20, 40, 65], height: 79 });
  assert.equal(x(END), 600); assert.equal(x(END - 30 * M), 300);
});

test('fit: whole, cut with …, or nothing under 4 characters', () => {
  assert.equal(fitText('Lead: spec', 60, 6), 'Lead: spec');
  assert.equal(fitText('Lead: spec', 42, 6), 'Lead: …');
  assert.equal(fitText('Lead: spec', 18, 6), '');
});

test('lanes: greedy by start per receiver row; a third overlapping bar goes on lane 2 over the other', () => {
  const bars = barLayout([q('a', 'Dev', 50, 30), q('b', 'Dev', 45, 40), q('c', 'Dev', 42, 35), q('d', 'Dev', 20, 10), q('e', 'QA', 45, 40)], o);
  assert.deepEqual(bars.map((b) => [b.id, b.lane]), [['a', 0], ['b', 1], ['e', 0], ['c', 1], ['d', 0]]);
  assert.deepEqual(bars.find((b) => b.id === 'a'), { id: 'a', row: 'Dev', lane: 0, x0: 100, x1: 300, open: false, place: 'in', text: 'Lead: task a', dot: true });
});

test('labels: inside; an open bar too short has it at its left; no room at all leaves the dot; no "↩ Sender"', () => {
  const [open] = barLayout([q('o', 'Dev', 2, null)], o); // 20 px wide, 580 px to its left
  assert.deepEqual([open.place, open.text, open.x1], ['left', 'Lead: task o', 600]);
  const [edge] = barLayout([q('e', 'Dev', 2, null)], { ...o, left: 575 }); // no room left of it either
  assert.deepEqual([edge.place, edge.text], ['dot', '']);
  const [shut] = barLayout([q('s', 'Dev', 10, 9)], o); // closed and short: its label never moves out
  assert.deepEqual([shut.place, shut.text, 'back' in shut], ['dot', '', false]);
});

test('step numbers: ① … ⑳, then (21)', () => {
  assert.deepEqual([circled(1), circled(3), circled(20), circled(21)], ['①', '③', '⑳', '(21)']);
});

test('connectors: each step joined to the step before, edge to edge, from the bar whose receiver sent it; one parent\'s bars starting together share a trunk', () => {
  const bar = (id, step, from, to, x0, x1, y) => ({ id, step, from, to, x0, x1, y, y0: y - 7, y1: y + 7 });
  const bars = [
    bar('a', 1, 'Lead', 'Planner', 10, 200, 20),
    bar('b', 2, 'Planner', 'Designer', 60, 90, 50), // sent while a was open
    bar('c', 3, 'Planner', 'QA', 120, 150, 80),
    bar('d', 3, 'Planner', 'Dev', 121, 160, 110), // the same step: one sender, at once
  ];
  assert.deepEqual(chainPaths(bars), [
    { id: 'b', d: 'M63 27V43' }, // a still open: from its bottom edge down onto b's top edge, just inside b's start
    { id: 'c', d: 'M90 50H124V73' }, // b ended at 90: from its right end across, then down onto c's top edge
    { id: 'd', d: 'M90 50H124V103' }, // d starts 1px after c: the same trunk at x 124, not a second line
  ]);
  const e = bar('e', 3, 'Planner', 'QA', 140, 170, 140); // 20px later: its own drop
  assert.deepEqual(chainPaths([...bars, e]).map((p) => p.d).slice(1), ['M90 50H124V73', 'M90 50H124V103', 'M90 50H143V133']);
  assert.deepEqual(chainPaths([bars[0], bars[2]]).map((p) => p.id), ['c'], 'a step with no bar here is skipped over');
  assert.deepEqual(chainPaths([bars[0]]), []);
});

// A connector's segments: [x0, y0, x1, y1] from its path (M x y, then H x / V y).
const segs = (d) => {
  const out = []; let x; let y;
  for (const [, c, n] of d.matchAll(/([MHV])\s*([-\d.]+(?:\s+[-\d.]+)?)/g)) {
    const [a, b] = n.split(/\s+/).map(Number);
    if (c === 'M') { x = a; y = b; } else if (c === 'H') { out.push([x, y, a, y]); x = a; } else { out.push([x, y, x, a]); y = a; }
  }
  return out;
};
const inside = ([x0, y0, x1, y1], r) => Math.max(x0, x1) > r.x0 && Math.min(x0, x1) < r.x1 && Math.max(y0, y1) > r.y0 && Math.min(y0, y1) < r.y1;
for (const [size, G] of [['web', { row: 60, bar: 15, gap: 4, cw: 6.4, text: 14 }], ['plugin 320', { row: 36, bar: 12, gap: 4, cw: 6.2, text: 13 }]]) {
  test(`connectors (${size}): start and end on bar edges, never through a joined bar's words or a label left of a bar`, () => {
    // the #158 QA case: ① Lead → Dev open across the hour, ② Dev → Reviewer (the row above) under it, ③ to Designer
    // (above) and QA (below Dev: its trunk crosses Dev's row, behind ①'s body)
    const rowY = { Designer: 1, Reviewer: 2, Dev: 3, QA: 4 };
    const mk = (id, step, from, to, x0, x1, text, place = 'in', lane = 0) => {
      const c = rowY[to] * G.row; const y0 = c - G.bar - G.gap / 2 + lane * (G.bar + G.gap);
      return { id, step, from, to, x0, x1, y0, y1: y0 + G.bar, y: y0 + G.bar / 2, text, place };
    };
    const bars = [
      mk('a', 1, 'Lead', 'Dev', 40, 300, '① Sidebar plugin · 40m'),
      mk('b', 2, 'Dev', 'Reviewer', 120, 180, '② Sidebar plugin'),
      mk('c', 3, 'Reviewer', 'QA', 250, 300, '③ Sidebar plugin · 15m', 'left'), // too short: the label left of the bar
      mk('d', 3, 'Reviewer', 'Designer', 252, 300, '③ ? Sidebar plugin · 14m', 'left'),
      mk('e', 2, 'Dev', 'Reviewer', 60, 110, '② Sidebar plugin'), // ② sent while ① ran, starting under its words
    ];
    const words = bars.map((b) => (b.place === 'left'
      ? { id: b.id, x0: b.x0 - 5 - b.text.length * G.cw, x1: b.x0 - 5, y0: b.y0, y1: b.y1 }
      : { id: b.id, x0: b.x0 + G.text, x1: Math.min(b.x1, b.x0 + G.text + b.text.length * G.cw), y0: b.y0, y1: b.y1 }));
    for (const set of [bars.slice(0, 4), [bars[0], bars[4]]]) {
      const paths = chainPaths(set);
      assert.equal(paths.length, set.length - 1);
      for (const p of paths) {
        const b = set.find((x) => x.id === p.id); const ss = segs(p.d);
        const [sx, sy] = ss[0]; const [, , ex, ey] = ss.at(-1);
        assert.ok((ey === b.y0 || ey === b.y1) && ex > b.x0 && ex < b.x0 + 2 * G.text / 3, `${p.id} ends on its bar's edge at its left end: ${p.d}`);
        const par = set.find((x) => x.step === b.step - 1 && x.to === b.from);
        const onEdge = (sx === par.x1 && sy === par.y) || ((sy === par.y0 || sy === par.y1) && sx >= par.x0 && sx <= par.x1);
        assert.ok(onEdge, `${p.id} starts on ${par.id}'s edge, not inside it: ${p.d}`);
        for (const s of ss) {
          assert.ok(!inside(s, par) && !inside(s, b), `${p.id} never runs inside its own bars: ${p.d}`);
          for (const w of words.filter((x) => set.some((y) => y.id === x.id))) {
            // a line may pass behind a bar's body (its opaque backing hides it), never across words outside a bar
            // nor the words of the bars it joins
            const outside = bars.find((x) => x.id === w.id).place === 'left';
            if (outside || w.id === par.id || w.id === b.id) assert.ok(!inside(s, w), `${p.id} crosses ${w.id}'s words: ${p.d}`);
          }
        }
      }
    }
  });
}

test('names beside a row: short in its own team, whole from another', () => {
  const rows = [{ name: 'demo Lead', label: 'Lead', team: 'demo' }, { name: 'demo Dev', label: 'Dev', team: 'demo' }, { name: 'arena Lead', label: 'Lead', team: 'arena' }];
  assert.equal(nameBeside(rows, 'demo Lead', 'demo Dev'), 'Dev');
  assert.equal(nameBeside(rows, 'demo Lead', 'arena Lead'), 'arena Lead');
  assert.equal(nameBeside(rows, 'nobody', 'demo Dev'), 'Dev');
  assert.equal(nameBeside(rows, 'demo Lead', 'ghost'), 'ghost');
});

test('a closed bar\'s label another bar on its lane still crosses (two lanes full) goes whole, never cut; open labels stay', () => {
  const d = (id, at, end, from = 'Designer') => q(id, 'Dev', at, end, { from, label: `${from}: task ${id}` });
  const over = barLayout([d('x', 40, 10), d('y', 38, 15, 'QA'), d('z', 35, null, 'Lead')], o);
  assert.deepEqual(over.map((x2) => [x2.id, x2.lane, x2.text, x2.place]), [['x', 0, 'Designer: task x', 'in'], ['y', 1, '', 'dot'], ['z', 1, 'Lead: task z', 'in']]);
});

test('sender dots closer than 6 px on one lane merge: the later one is not drawn; another lane or row keeps its own', () => {
  const d = (id, to, at, end) => q(id, to, at, end);
  // 0.4 min = 4 px apart on Dev's lane 1 (a, c); b overlaps a, so lane 2; e on QA at the same time
  const bars = barLayout([d('a', 'Dev', 30, 29.5), d('b', 'Dev', 29.9, 20), d('c', 'Dev', 29.6, 28), d('e', 'QA', 30, 20), d('f', 'Dev', 20, 10)], o);
  assert.deepEqual(bars.map((b) => [b.id, b.lane, b.dot]), [['a', 0, true], ['e', 0, true], ['b', 1, true], ['c', 0, false], ['f', 0, true]]);
});

test('a bar sent before the window starts at its left edge', () => {
  const [b] = barLayout([q('old', 'Dev', 90, 20)], o);
  assert.deepEqual([b.x0, b.x1], [0, 400]);
});

test('waits: one per asker, receivers merged in order, a hairline per open request; closed ones wait for nothing', () => {
  const w = waitLayout([q('a', 'Dev', 10, null), q('b', 'QA', 5, null), q('c', 'Dev', 3, null), q('d', 'QA', 30, 20)], o);
  assert.deepEqual(w, [{ row: 'Lead', names: ['Dev', 'QA'], lines: [{ id: 'a', x0: 500 }, { id: 'b', x0: 550 }, { id: 'c', x0: 570 }] }]);
});

test('labels never cross: open work and "waiting on" always win, closed labels keep a gap', async () => {
  const { clearLabels } = await import('../web/lane-layout.js');
  const box = (x0, x1, win = false, y0 = 0) => ({ x0, x1, y0, y1: y0 + 15, win });
  // the Designer row: the open label moved left of its bar lands on the previous bar's "↩ Planner"
  assert.deepEqual(clearLabels([box(300, 358), box(250, 400, true)]), [false, true]);
  // the Reviewer row: "↩ Dev" under "waiting on QA"; the QA row: "Lead: Sm…" up against the open label
  assert.deepEqual(clearLabels([box(500, 530), box(520, 600, true, 5), box(100, 160), box(162, 300, true)]), [false, true, false, true]);
  // two closed labels 2 px apart: the first one given stays; another row (no vertical overlap) never collides
  assert.deepEqual(clearLabels([box(0, 50), box(52, 90), box(52, 90, false, 20)]), [true, false, true]);
  // made-up crowds: whatever is kept, no two kept boxes cross or come within the gap unless both win
  let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 200; n++) {
    const bs = Array.from({ length: 12 }, () => { const x0 = rnd() * 700; return box(x0, x0 + 20 + rnd() * 120, rnd() < 0.3, Math.floor(rnd() * 3) * 19); });
    const keep = clearLabels(bs);
    bs.forEach((b, i) => { if (b.win) assert.ok(keep[i], 'open work and waiting are always drawn'); });
    const k = bs.filter((_, i) => keep[i]);
    for (const a of k) for (const b of k) {
      if (a === b || (a.win && b.win)) continue;
      assert.ok(!(a.x0 < b.x1 + 4 && b.x0 < a.x1 + 4 && a.y0 < b.y1 && b.y0 < a.y1), 'two kept labels cross');
    }
  }
});

test('page turns: a later page that would still overlap the last hour is live, even after a minute on a past one', async () => {
  const { pageTo } = await import('../web/team-view.js');
  const H = 60 * M; const T = END;
  assert.equal(pageTo(T, 1, T), T - H, '‹ from live: the hour before');
  assert.equal(pageTo(T - H, -1, T + 65e3), Infinity, '› after 65 s on that hour: live, not a frozen copy');
  assert.equal(pageTo(T - 2 * H, -1, T + 65e3), T - H, '› from two hours back: still a past hour');
  assert.equal(pageTo(T - 2 * H, 0, T), Infinity, 'back to now');
});

test('keepFocus: a rebuilt box gives focus back to the new element with the same data-f (a picked chip, a tapped step); none taken when focus was outside', () => {
  const doc = { activeElement: null };
  const node = (f) => ({ dataset: { f }, focus() { doc.activeElement = this; } });
  let kids = [node('w1'), node('w2'), node('+')];
  const box = { ownerDocument: doc, contains: (n) => kids.includes(n), querySelectorAll: () => kids };
  doc.activeElement = kids[1];
  keepFocus(box, () => { kids = [node('w1'), node('w2'), node('+')]; });
  assert.equal(doc.activeElement, kids[1], 'the new w2 chip, not the body');
  const outside = { dataset: { f: 'w1' } }; doc.activeElement = outside;
  keepFocus(box, () => { kids = [node('w1')]; });
  assert.equal(doc.activeElement, outside);
  doc.activeElement = kids[0];
  keepFocus(box, () => { kids = [node('w9')]; }); // its work left the window: nothing to focus, no throw
});

test('"waiting on …" gives way to a bar under it: a lane is taken where a bar of that row and lane reaches into the text', () => {
  const bars = [{ row: 'QA', lane: 1, x0: 200, x1: 300 }, { row: 'QA', lane: 0, x0: 10, x1: 50 }, { row: 'Dev', lane: 1, x0: 0, x1: 400 }];
  assert.equal(laneTaken(bars, 'QA', 1, 250, 320), true, 'the lower lane under the text: it moves up');
  assert.equal(laneTaken(bars, 'QA', 0, 250, 320), false, 'the upper lane is free there');
  assert.equal(laneTaken(bars, 'QA', 1, 300, 320), false, 'a bar that ends where the text starts');
  assert.equal(laneTaken(bars, 'Lead', 1, 0, 400), false, 'another row\'s bar');
});
