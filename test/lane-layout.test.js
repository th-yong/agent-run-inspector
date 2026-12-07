// The bar layout the Team view and the plugin share (web/lane-layout.js), with made-up requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barLayout, fitText, laneRows, timeX, waitLayout } from '../web/lane-layout.js';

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
  assert.deepEqual(bars.find((b) => b.id === 'a'), { id: 'a', row: 'Dev', lane: 0, x0: 100, x1: 300, open: false, place: 'in', text: 'Lead: task a', back: '↩ Lead' });
});

test('labels: inside; an open bar too short has it at its left; no room at all leaves the dot; closed gets ↩ when it fits', () => {
  const [open] = barLayout([q('o', 'Dev', 2, null)], o); // 20 px wide, 580 px to its left
  assert.deepEqual([open.place, open.text, open.x1, open.back], ['left', 'Lead: task o', 600, '']);
  const [edge] = barLayout([q('e', 'Dev', 2, null)], { ...o, left: 575 }); // no room left of it either
  assert.deepEqual([edge.place, edge.text], ['dot', '']);
  const [shut] = barLayout([q('s', 'Dev', 10, 9)], o); // closed and short: its label never moves out
  assert.deepEqual([shut.place, shut.text, shut.back], ['dot', '', '↩ Lead']);
  const [late] = barLayout([q('l', 'Dev', 3, 0.5)], o);
  assert.equal(late.back, '', '↩ Lead would run past the right edge');
  const [gone] = barLayout([q('g', 'Dev', 30, 10, { expired: true })], o);
  assert.equal(gone.back, '', 'an expired request was never sent back');
});

test('a closed bar\'s "↩ Sender" is never covered: the next bar takes the other lane, or the label goes whole', () => {
  const d = (id, at, end, from = 'Designer') => q(id, 'Dev', at, end, { from, label: `${from}: task ${id}` });
  // the Dev row: "↩ Designer" (60 px) after a short bar, the next request 2 minutes (20 px) later
  const [a, b] = barLayout([d('a', 14, 13), d('b', 11, 10, 'Reviewer')], o);
  assert.deepEqual([a.lane, a.back, b.lane], [0, '↩ Designer', 1], 'b moves to lane 2 instead of covering a\'s label');
  // both lanes still busy: the third bar lands on lane 2 over "↩ QA", which is dropped whole, never cut
  const bars = barLayout([d('a', 14, 13), d('w', 13.8, 13.2, 'QA'), d('c', 11, 10, 'Reviewer')], o);
  assert.deepEqual(bars.map((x2) => [x2.id, x2.lane, x2.back]), [['a', 0, '↩ Designer'], ['w', 1, ''], ['c', 1, '↩ Reviewer']]);
  // y's own label under the open bar z on its lane goes (its sheet says it); x, on the other lane, keeps its; z keeps its
  const over = barLayout([d('x', 40, 10), d('y', 38, 15, 'QA'), d('z', 35, null, 'Lead')], o);
  assert.deepEqual(over.map((x2) => [x2.id, x2.lane, x2.text]), [['x', 0, 'Designer: task x'], ['y', 1, ''], ['z', 1, 'Lead: task z']]);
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
