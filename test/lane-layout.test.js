// The bar layout the Team view and the plugin share (web/lane-layout.js), with made-up requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axisKeep, barLayout, chainPaths, circled, cleanTitle, fitText, foldX, homeOf, keepFocus, laneRows, laneTaken, nameBeside, textW, timeX, waitLayout } from '../web/lane-layout.js';

const M = 60e3; const END = 1_000_000_000;
const x = timeX(END, 0, 600, 60 * M); // 10 px a minute
const q = (id, to, at, end, extra = {}) => ({ id, from: 'Lead', to, kind: 'handoff', at: END - at * M, end: end == null ? null : END - end * M, label: `Lead: task ${id}`, ...extra });
const o = { x, left: 0, right: 600, cw: 6 };
const lay = (reqs, opt = o) => barLayout(reqs, opt).bars;

test('rows: centres from the axis down, a gap above another team', () => {
  assert.deepEqual(laneRows([{}, {}, { divider: true }], { row: 20, head: 10, divider: 5 }), { ys: [20, 40, 65], height: 79 });
  assert.equal(x(END), 600); assert.equal(x(END - 30 * M), 300);
});

test('fit: whole, cut with …, or nothing under 4 characters', () => {
  assert.equal(fitText('Lead: spec', 60, 6), 'Lead: spec');
  assert.equal(fitText('Lead: spec', 42, 6), 'Lead: …');
  assert.equal(fitText('Lead: spec', 18, 6), '');
});

test('fit: a wide (Hangul) character counts 1.6 of a Latin one', () => {
  assert.equal(textW('ab', 6), 12); assert.equal(textW('리뷰', 5), 16);
  assert.equal(fitText('부하 기준 다시 변경: 20', 60, 6.4), '부하 기준…');
  assert.equal(fitText('리뷰 #156', 200, 6.4), '리뷰 #156');
});

test('R1: a closed box is as wide as its words (" · 3m" while it fits, 170 px at most); only an open bar runs to now', () => {
  const bars = lay([q('a', 'Dev', 50, 10, { tail: ' · 40m' }), q('b', 'QA', 45, 44), q('o', 'Lead', 30, null), q('w', 'Planner', 40, 39, { label: 'x'.repeat(60) })], { ...o, maxW: 170 });
  const by = Object.fromEntries(bars.map((b) => [b.id, b]));
  assert.deepEqual([by.a.x0, by.a.x1, by.a.text, by.a.tail], [100, 100 + 18 + 6 * 'Lead: task a · 40m'.length, 'Lead: task a', ' · 40m'], 'took 40 min, drawn as wide as its words');
  assert.deepEqual([by.b.x1 - by.b.x0, by.b.tail], [18 + 6 * 12, '']);
  assert.deepEqual([by.o.x0, by.o.x1, by.o.open], [300, 600, true]);
  assert.deepEqual([by.w.x1 - by.w.x0, by.w.text.endsWith('…'), by.w.tail], [170, true, ''], 'past 170 px: cut with …');
  const [near] = lay([q('n', 'Dev', 0.5, 0.2, { tail: '' })]); // sent 5 px before now: never past it, moved left to 40 px
  assert.deepEqual([near.x0, near.x1], [560, 600]);
  const [prev, last] = lay([q('p', 'Dev', 10, 9.9), q('l', 'Dev', 0.3, 0.2, { label: '' })]); // its lane's box ends at 590
  assert.deepEqual([prev.text, last.lane !== prev.lane || last.x0 >= prev.x1, last.x1], ['Lead: task p', true, 600], 'never back over the box before it on its lane (here: the free lane): both keep their words');
  const [, , , atNow] = lay([q('a', 'QA', 30, 29), q('b', 'QA', 29, 28), q('c', 'QA', 10, 9), q('n', 'QA', 0.6, 0.5)]); // lane 1 ends at 590, lane 2 at 400; sent at 594
  assert.deepEqual([atNow.lane, atNow.x0, atNow.x1, atNow.text], [1, 510, 600, 'Lead: task n'], 'a box at now whose lane is too full moves to the lane that frees first, at its full width');
  const both = lay([q('a', 'QA', 12, 11), q('b', 'QA', 11.5, 11), q('c', 'QA', 2.5, 2), q('d', 'QA', 2.4, 2), q('n', 'QA', 0.1, 0.05)]); // both lanes run to now
  const newest = both.at(-1); const older = both.find((b) => b.lane === newest.lane && b !== newest && b.x1 > 500);
  assert.deepEqual([newest.x0, newest.x1, newest.text, older.x1 <= newest.x0 - 3, older.text], [552, 600, 'Lead…', true, 'Lead…'], 'both lanes full at now, three boxes in the last minute: each keeps a few characters, cut with …');
  // a "+N" at 493–523 on lane 1, then both lanes full to now: the box at now goes back to 526, not over the "+N"
  const crowded = barLayout([q('a', 'QA', 20, 19), q('b', 'QA', 20, 19), q('c', 'QA', 20, 19), q('d', 'QA', 20, 19), q('e', 'QA', 4, 3.9), q('f', 'QA', 3.9, 3.8), q('n', 'QA', 0.5, 0.4)], { ...o, drift: 5 });
  const plus = crowded.more[0]; const at = crowded.bars.at(-1);
  assert.ok(plus && (at.lane !== plus.lane || at.x0 >= plus.x1), 'a box at now never goes back over a "+N"');
  const [kept, tight] = lay([q('k', 'Dev', 12, 11), q('t', 'Dev', 2.5, null)]); // a box at 480–570, an open bar at 575: its words left of it leave the box a few characters
  assert.deepEqual([kept.text, kept.x1 <= tight.x0 - 5 - 6 * tight.text.length - 3, tight.place, tight.text], ['Lead…', true, 'left', 'Lead:…'], 'both cut with …, the box never under the open words');
  const [box, open] = lay([q('p', 'Dev', 20, 19), q('o', 'Dev', 6, null)]); // the box ends at 490, the open bar starts at 540
  assert.deepEqual([open.place, open.text, box.x1, box.text], ['left', 'Lead: task o', 460, 'Lead: …'], 'open work wins: its words go left of it over the box, which ends before them, cut');
  const [, , crowd] = lay([q('a', 'QA', 30, 29), q('b', 'QA', 30, 29), q('c', 'QA', 30, 29), q('n', 'QA', 0.2, null)]); // 2 s before now, 2 px wide
  assert.deepEqual([crowd.place, crowd.text], ['left', 'Lead: task n'], 'an open bar at now still says its words');
  const [under, , top] = lay([q('w', 'Dev', 12, 11), q('u', 'Dev', 11.5, 11), q('t', 'Dev', 10.5, null)]); // both lanes taken: the open bar lands at 495 over w (480–570)
  assert.deepEqual([top.x0, top.text, under.lane, under.x1, under.text], [495, 'Lead: task t', top.lane, 492, ''], 'the closed box under it ends before it: a stub with its dot, never one label over another');
});

test('R2: the send time on a free lane, lane 2 when it overlaps, pushed right up to 60 px, then "+N" (a later one close by joins it)', () => {
  const d = (id, at) => q(id, 'Dev', at, at - 0.1, { label: 'seven c' }); // 60 px boxes, sent 6 px (36 s) apart
  const { bars, more } = barLayout([d('a', 30), d('b', 29.4), d('c', 28.8), d('e', 28.2), d('f', 27.6), d('g', 27), d('h', 26.4), d('z', 10)], o);
  const at = Object.fromEntries(bars.map((b) => [b.id, [b.lane, b.x0]]));
  assert.deepEqual(at.a, [0, 300]); assert.deepEqual(at.b, [1, 306], 'overlaps a: lane 2 at its send time');
  assert.deepEqual(at.c, [0, 363], 'both taken: pushed 51 px right, to where lane 1 frees');
  assert.deepEqual(at.e, [1, 369]);
  assert.deepEqual(more.map((m) => [m.lane, m.x0, m.ids]), [[0, 426, ['f', 'g', 'h']]], 'f would be pushed 102 px: "+3" where lane 1 frees, g and h join it');
  assert.deepEqual(at.z, [0, 500], 'far later: its own send time again');
  assert.equal(bars.length + more[0].ids.length, 8, 'every request is a box or in "+N"');
});

test('R2: an open bar is never folded: it takes the lane that frees first', () => {
  const { bars, more } = barLayout([q('a', 'Dev', 30, 1), q('b', 'Dev', 29.5, 1), q('o', 'Dev', 29, null)], o);
  assert.deepEqual(more, []);
  assert.equal(bars.find((b) => b.id === 'o').x1, 600);
});

test('labels: inside; an open bar too short has it at its left; no room at all leaves the dot; no "↩ Sender"', () => {
  const [open] = lay([q('o', 'Dev', 2, null)]); // 20 px wide, 580 px to its left
  assert.deepEqual([open.place, open.text, open.x1], ['left', 'Lead: task o', 600]);
  const [edge] = lay([q('e', 'Dev', 2, null)], { ...o, left: 575 }); // no room left of it either
  assert.deepEqual([edge.place, edge.text], ['dot', '']);
  const [shut] = lay([q('s', 'Dev', 10, 9)], { ...o, maxW: 20 }); // closed with room for its dot only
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
for (const [size, G] of [['web', { row: 60, bar: 15, gap: 4, cw: 6.4, text: 14 }], ['plugin 320', { row: 30, bar: 12, gap: 4, cw: 4.5, text: 13 }]]) {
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

test('connectors: a parent pushed right of where the next step starts is left from its left end, back across, then down', () => {
  const bar = (id, step, from, to, x0, x1, y) => ({ id, step, from, to, x0, x1, y, y0: y - 7, y1: y + 7 });
  const [p] = chainPaths([bar('a', 1, 'Lead', 'Dev', 150, 240, 20), bar('b', 2, 'Dev', 'QA', 100, 190, 80)]);
  assert.deepEqual(p, { id: 'b', d: 'M150 20H103V73' });
});

test('connectors over folded time and pushed boxes: every line starts on its parent\'s edge and ends on its bar\'s edge', () => {
  // a work across a 30-minute idle stretch: ① Lead → Dev, ② Dev → Reviewer and QA at once (a broadcast), a crowd on QA
  const times = [50, 49.6, 49.5, 49.4, 49.3, 49.2, 15, 14.5, 14.4, 2];
  const fx = foldX(times.map((t) => END - t * M), { from: END - 60 * M, to: END, left: 0, right: 600 });
  const reqs = [q('a', 'Dev', 50, 14.5), q('b', 'Reviewer', 15, 2, { from: 'Dev' }), q('c', 'QA', 14.9, 14.4, { from: 'Dev' }),
    ...[49.6, 49.5, 49.4, 49.3, 49.2].map((t, i) => q(`n${i}`, 'QA', t, t - 0.05, { from: 'Planner' }))];
  const { bars, more } = barLayout(reqs, { x: fx.x, left: 0, right: 600, cw: 6.4 });
  assert.ok(more.length >= 1, 'the crowd on QA folds');
  const row = { Dev: 60, Reviewer: 120, QA: 180 }; const step = { a: 1, b: 2, c: 2 };
  const mine = bars.filter((b) => step[b.id]).map((b) => { const y0 = row[b.row] - 17 + b.lane * 19; return { ...b, step: step[b.id], from: reqs.find((r) => r.id === b.id).from, to: b.row, y0, y1: y0 + 15, y: y0 + 7.5 }; });
  const paths = chainPaths(mine);
  assert.equal(paths.length, 2);
  for (const pth of paths) {
    const b = mine.find((x) => x.id === pth.id); const par = mine.find((x) => x.id === 'a'); const ss = segs(pth.d);
    const [sx, sy] = ss[0]; const [, , ex, ey] = ss.at(-1);
    assert.ok((ey === b.y0 || ey === b.y1) && ex > b.x0 && ex < b.x1, `${pth.id} ends on its bar's edge: ${pth.d}`);
    assert.ok((sx === par.x1 && sy === par.y) || (sx === par.x0 && sy === par.y) || ((sy === par.y0 || sy === par.y1) && sx >= par.x0 && sx <= par.x1), `${pth.id} starts on a's edge: ${pth.d}`);
    for (const sg of ss) assert.ok(!inside(sg, par) && !inside(sg, b), `${pth.id} never runs inside its bars: ${pth.d}`);
  }
});

test('names beside a row: short in its own team, whole from another', () => {
  const rows = [{ name: 'demo Lead', label: 'Lead', team: 'demo' }, { name: 'demo Dev', label: 'Dev', team: 'demo' }, { name: 'arena Lead', label: 'Lead', team: 'arena' }];
  assert.equal(nameBeside(rows, 'demo Lead', 'demo Dev'), 'Dev');
  assert.equal(nameBeside(rows, 'demo Lead', 'arena Lead'), 'arena Lead');
  assert.equal(nameBeside(rows, 'nobody', 'demo Dev'), 'Dev');
  assert.equal(nameBeside(rows, 'demo Lead', 'ghost'), 'ghost');
});

test('a closed box\'s label an open bar over it still crosses goes whole, never cut; open labels stay', () => {
  const d = (id, at, end, from = 'Designer') => q(id, 'Dev', at, end, { from, label: `${from}: task ${id}` });
  const over = lay([d('x', 40, 39), d('y', 39.5, 39, 'QA'), d('z', 39, null, 'Lead')]);
  assert.deepEqual(over.map((x2) => [x2.id, x2.lane, x2.text, x2.place]), [['x', 0, 'Designer: task x', 'in'], ['y', 1, '', 'dot'], ['z', 1, 'Lead: task z', 'in']]);
});

test('sender dots closer than 6 px on one lane merge: the later one is not drawn; another lane or row keeps its own', () => {
  const d = (id, to, at, end) => q(id, to, at, end, { label: '' }); // 18 px boxes: dots only
  const bars = lay([d('a', 'Dev', 30, 29.5), d('b', 'Dev', 29.9, 20), d('c', 'Dev', 28.4, 28), d('e', 'QA', 30, 20), d('f', 'Dev', 20, 10)], { ...o, minW: 0 });
  assert.deepEqual(bars.map((b) => [b.id, b.lane, b.x0, b.dot]), [['a', 0, 300, true], ['e', 0, 300, true], ['b', 1, 301, true], ['c', 0, 321, true], ['f', 0, 400, true]]);
  const near = lay([d('a', 'Dev', 30, 29.5), d('b', 'Dev', 29.9, 20), d('c', 'Dev', 29.9, 28)], { ...o, minW: 0, drift: 0 });
  assert.deepEqual(near.map((b) => [b.id, b.dot]), [['a', true], ['b', true]], 'c folded: nothing to merge');
});

test('a bar sent before the window starts at its left edge', () => {
  const [b] = lay([q('old', 'Dev', 90, 20)]);
  assert.deepEqual([b.x0, b.x1], [0, 18 + 6 * 'Lead: task old'.length]);
});

test('R5 titles: no leading "Re:" or "[project]", owner/repo#N as #N', () => {
  assert.equal(cleanTitle('리뷰: th-yong/agent-run-inspector#156'), '리뷰 #156');
  assert.equal(cleanTitle('Re: [agent-run-inspector] Re: 리뷰: o/r#156 재확인'), '리뷰 #156 재확인');
  assert.equal(cleanTitle('[ari] #157 B안 구현'), '#157 B안 구현');
  assert.equal(cleanTitle('Re: Re: Fix the build'), 'Fix the build');
  assert.equal(cleanTitle('see a/b#3 and c/d#4'), 'see #3 and #4');
  assert.equal(cleanTitle('[ari]'), '[ari]', 'a subject that is only a tag stays');
  assert.equal(cleanTitle('Time: 14:31'), 'Time: 14:31');
});

test('R3 folds: 6 minutes or more with no message become 28 px, a minute kept beside each message; the rest shares the width', () => {
  const f = foldX([END - 50 * M, END - 49 * M, END - 30 * M, END - 2 * M], { from: END - 60 * M, to: END, left: 0, right: 600 });
  assert.deepEqual(f.folds.map((g) => [(END - g.a) / M, (END - g.b) / M, g.idle / M, g.x1 - g.x0]), [[60, 51, 10, 28], [48, 31, 19, 28], [29, 3, 28, 28]]);
  assert.equal(f.x(END - 60 * M), 0); assert.equal(f.x(END), 600);
  const k = (600 - 3 * 28) / (8 * M); // 8 active minutes share 516 px
  assert.equal(f.x(END - 50 * M), 28 + k * M);
  assert.deepEqual(f.starts.map((st) => [(END - st.t) / M, st.x]), [[51, 28], [31, 28 + 3 * k * M + 28], [3, 28 + 5 * k * M + 56]]);
  for (let t = END - 60 * M; t < END; t += 7e3) assert.ok(f.x(t + 7e3) > f.x(t), 'monotonic: a connector between two times never turns back');
});

test('R3 folds at the window\'s ends; exactly 6 minutes folds, under it does not; nothing to show folds nothing', () => {
  const opt = { from: END - 60 * M, to: END, left: 0, right: 600 };
  const tail = foldX([END - 20 * M], opt); // live: the last message 20 min ago, folded up to now
  assert.deepEqual(tail.folds.map((g) => [(END - g.a) / M, (END - g.b) / M]), [[60, 21], [19, 0]]);
  assert.equal(tail.x(END), 600);
  assert.equal(foldX([END - 30 * M, END - 24 * M], opt).folds.length, 3, 'exactly 6 min apart: folded');
  assert.equal(foldX(Array.from({ length: 12 }, (_, i) => END - (59 - 5 * i) * M), opt).folds.length, 0, 'every gap under 6 min');
  const none = foldX([], opt);
  assert.deepEqual([none.folds, none.x(END - 30 * M)], [[], 300]);
  assert.equal(foldX([END - 90 * M], opt).folds.length, 0, 'a message before the window is not in it');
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

test('axis: "now" always wins, a time 40 px after the last one, a fold\'s "⋯8m" only where nothing else is', () => {
  const t = (kind, x0, w = 30) => ({ kind, x0, x1: x0 + w });
  // 420 px: three folds and two times crowd a 120 px axis
  assert.deepEqual(axisKeep([t('end', 100, 20), t('time', 0), t('time', 30), t('time', 60), t('fold', 25, 20), t('fold', 40, 20), t('fold', 95, 20)]),
    [true, true, false, true, false, false, false], 'times 40 px apart and clear of now; folds crossing any of them stay bands');
  assert.deepEqual(axisKeep([t('end', 300, 20), t('time', 0), t('time', 100), t('fold', 60, 20)]), [true, true, true, true], 'room for all');
});

test('focus after a pick from "+N": its bar, else the "+N" box it is in', () => {
  const kept = new Map([['b:a', 'bar a'], ['m:Dev:x', 'crowd']]); const mores = new Map([['m:Dev:x', ['x', 'y']]]);
  assert.deepEqual([homeOf('a', mores, kept), homeOf('y', mores, kept), homeOf('z', mores, kept)], ['bar a', 'crowd', undefined]);
});

// ---- keep (the web's Team view): no closed box left a dot, open work keeps its words, the picked box wins room ----
// The Designer and Dev rows of the Team view's 420 px fixture (?real=1), as x already: a 171 px time area
const at = (xs) => (t) => xs.get(t);
const narrow = { left: 4, right: 161, cw: 6.4, maxW: 96, drift: 30, minW: 44, keep: true };
const k = (id, to, px, open, label, tail = '') => ({ id, from: 'Lead', to, kind: 'handoff', at: px, end: open ? null : px, label, tail });
const row420 = [k('a', 'Designer', 11, false, '리뷰 #156'), k('b', 'Designer', 12.2, false, '부하 기준 변경: 10 → 12'), k('c', 'Designer', 14.4, false, '부하 기준 다시 변경: 20'),
  k('d', 'Designer', 54.8, false, '? 업데이트 창 버전 표시', ' · 1m'), k('e', 'Designer', 89, false, '#157 B안 구현', ' · 6m'), k('f', 'Designer', 135.8, false, '#157 B안 구현', ' · 3m'),
  k('o', 'Designer', 147.7, true, 'B안 실데이터 개선 · 7m'),
  k('g', 'Dev', 6.2, false, '#156 후속 2건'), k('h', 'Dev', 12.3, false, '부하 기준 변경: 10 → 12'), k('i', 'Dev', 14.5, false, '부하 기준 다시 변경: 20'),
  ...[15.7, 15.9, 16.1, 16.3].map((px, n) => k(`j${n}`, 'Dev', px, false, '#156 후속 2건')), k('l', 'Dev', 101.2, false, '#157 B안 구현'), k('p', 'Dev', 150.1, true, 'Team view B 후속 · 5m')];
const x420 = at(new Map(row420.map((q) => [q.at, q.at])));
const hits = (all) => all.filter((a) => all.some((b) => b !== a && a.row === b.row && a.lane === b.lane && a.x0 < b.x1 - 0.01 && b.x0 < a.x1 - 0.01));

test('keep, 420 px: every closed box keeps a few characters or goes into "+N"; an open bar after a "+N" keeps words', () => {
  const before = barLayout(row420, { ...narrow, x: x420, minW: 30, keep: false });
  assert.ok(before.bars.some((b) => !b.open && !b.text), 'without keep: a closed box with only its dot');
  assert.ok(before.bars.some((b) => b.open && !b.text), 'without keep: an open bar with no words');
  const { bars, more } = barLayout(row420, { ...narrow, x: x420 });
  for (const b of bars) assert.ok(b.text.length >= 3, `${b.id} says something: "${b.text}"`);
  assert.deepEqual(hits([...bars, ...more]), [], 'no box over a box');
  const all = new Set([...bars.map((b) => b.id), ...more.flatMap((m) => m.ids)]);
  assert.equal(all.size, row420.length, 'every request is a box or in a "+N"');
  const p = bars.find((b) => b.id === 'p');
  assert.equal(p.place, 'left'); assert.match(p.text, /^Team/);
  const stop = Math.max(...more.filter((m) => m.row === 'Dev' && m.lane === p.lane).map((m) => m.x1));
  assert.ok(p.x0 - 5 - textW(p.text, 6.4) >= stop, 'its words start after the "+N", which moved left for them');
  const g = bars.find((b) => b.id === 'g');
  assert.ok(g.text.endsWith('…') && g.text.length >= 3, 'the box before that "+N" is cut, a few characters kept');
});

test('keep: a box near now with both lanes full goes into "+N" instead of covering the older box', () => {
  const xs = timeX(END, 0, 200, 60 * M);
  const reqs = [q('a', 'Dev', 40, 39, { label: 'Older one' }), q('b', 'Dev', 30, 29, { label: 'x'.repeat(20) }), q('c', 'Dev', 3, 2, { label: 'Newest' }), q('d', 'Dev', 2, 1, { label: 'Fresh' })];
  const off = barLayout(reqs, { x: xs, left: 0, right: 200, cw: 6, keep: false });
  assert.ok(off.bars.some((b) => !b.text), 'without keep: a box under the newest is a dot');
  const on = barLayout(reqs, { x: xs, left: 0, right: 200, cw: 6, minW: 42, keep: true });
  assert.ok(on.bars.every((b) => b.text), 'every box shows words');
  assert.deepEqual(hits([...on.bars, ...on.more]), []);
  assert.equal(on.bars.length + on.more.reduce((n, m) => n + m.ids.length, 0), 4);
});

test('keep: the picked box (mark) is never folded or shrunk and wins over the closed boxes beside it; its "+N" mark widens the box', () => {
  const xs = timeX(END, 0, 600, 60 * M);
  const reqs = [q('a', 'Dev', 30, 29, { label: 'A'.repeat(20) }), q('b', 'Dev', 29.5, 29, { label: 'B'.repeat(20) }), q('c', 'Dev', 29, 28, { label: 'Picked one', mark: '③' })];
  const off = barLayout(reqs, { ...o, x: xs, keep: false });
  assert.equal(off.bars.find((b) => b.id === 'c'), undefined, 'without keep it folds into "+N"');
  const on = barLayout(reqs, { ...o, x: xs, keep: true });
  const c = on.bars.find((b) => b.id === 'c');
  assert.equal(c.text, 'Picked one', 'its words whole');
  assert.ok(on.bars.filter((b) => b.id !== 'c' && b.lane === c.lane).every((b) => b.x1 <= c.x0), 'the box beside it ends before it');
  assert.ok(on.bars.every((b) => b.text), 'and keeps a few characters');
  const crowd = [q('a', 'Dev', 30, 29), q('b', 'Dev', 29.9, 29), q('c', 'Dev', 29.8, 29, { mark: '③' }), q('d', 'Dev', 29.7, 29, { mark: '④' }), q('e', 'Dev', 29.6, 29, { mark: '③' })];
  const [m] = barLayout(crowd, { ...o, x: xs }).more;
  const [m0] = barLayout(crowd.map(({ mark, ...r }) => r), { ...o, x: xs }).more;
  assert.equal(m.ids.length, 3); assert.ok(m.x1 - m.x0 >= textW('+3 ③④', 6) + 12, '"+3 ③④" fits'); assert.equal(m0.x1 - m0.x0, textW('+3', 6) + 12, 'no marks: as before');
});

test('keep, 420 px with a work picked: no box over a box, the pick keeps words, no box pushed back over a "+N"', () => {
  const picked = row420.map((r) => (r.id === 'c' ? { ...r, label: `① ${r.label}`, mark: '①' } : r));
  const { bars, more } = barLayout(picked, { ...narrow, x: x420 });
  assert.deepEqual(hits([...bars, ...more]), []);
  assert.ok(bars.find((b) => b.id === 'c').text.startsWith('① 부하'));
  for (const b of bars) assert.ok(b.text.length >= 3, `${b.id}: "${b.text}"`);
});

test('keep, 420 px with another work picked: an open bar after a "+N" keeps its label, cut with …, the picked box before it keeping a few characters', () => {
  for (const id of ['a', 'g']) { // Designer's 리뷰 #156 (open bar o after its "+N"), Dev's #156 후속 2건 (open bar p)
    const picked = row420.map((r) => (r.id === id ? { ...r, label: `① ${r.label}`, mark: '①' } : r));
    const { bars, more } = barLayout(picked, { ...narrow, x: x420 });
    for (const o of bars.filter((b) => b.open)) assert.ok(o.text.length >= 3 && o.place === 'left', `${o.id}: "${o.text}" with ${id} picked`);
    assert.ok(bars.find((b) => b.id === id).text.startsWith('① '), 'the pick keeps its number and a few characters');
    assert.deepEqual(hits([...bars, ...more]), []);
  }
});
