// The Team view's continuous strip (web/team-strip.js): hours chained from one seam, at most 3 kept, merged by id,
// one axis across them; and the shared bar layout over that axis (no break at an hour's seam).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addLive, addSlot, CAP, trim, liveFrom, liveOnly, mergeParts, openNow, range, rangeText, roundTimes, stripAxis, tickStep, timeAt, trimLive, wantEarlier, wantLater } from '../web/team-strip.js';
import { barLayout, FOLD, textW } from '../web/lane-layout.js';
import { openAge } from '../web/team-view.js';

const M = 60e3; const H = 60 * M; const T = new Date(2026, 11, 8, 15, 0, 0).getTime();
const slot = (s) => ({ ...s, model: { requests: [], dots: [], works: {}, rows: [] } });
const WEB = { cw: 6.4, maxW: 170, drift: 60, minW: Math.ceil(18 + 4 * 6.4), keep: true };

test('the first earlier hour sets the seam; the live part starts there however long it stays live, no gap', () => {
  let s = liveOnly();
  assert.equal(liveFrom(s, T), T - H, 'only the live hour: the last hour, sliding');
  const want = wantEarlier(s, T);
  assert.deepEqual(want, { from: T - 2 * H, to: T - H });
  s = addSlot(s, slot(want), T + 5e3); // it lands 5 s later
  assert.equal(s.seam, T - H);
  for (const now of [T + 10 * M, T + 50 * M]) {
    assert.equal(liveFrom(s, now), s.past.at(-1).to, `${(now - T) / M} min on: the live part starts where the hour before ends`);
    assert.deepEqual(range(s, now), { from: T - 2 * H, to: now });
  }
  assert.deepEqual(wantEarlier(s, T + 50 * M), { from: T - 3 * H, to: T - 2 * H }, 'the next one back is chained to it');
});

test('at most 3 parts: the far end out of view goes (the live part, then the newest hour); scrolling forward brings them back, then live', () => {
  let s = liveOnly();
  const keep = (n, a, b) => trim(n, a, b, T);
  for (let i = 0; i < 3; i++) s = keep(addSlot(s, slot(wantEarlier(s, T)), T), T - 9 * H, range(s, T).from + 30 * M); // looking at the oldest hour
  assert.equal(s.past.length + (s.live ? 1 : 0), CAP);
  assert.equal(s.live, false, 'three earlier hours: the live part went');
  assert.deepEqual(range(s, T), { from: T - 4 * H, to: T - H });
  s = keep(addSlot(s, slot(wantEarlier(s, T)), T), T - 9 * H, T - 4 * H + 30 * M);
  assert.deepEqual(s.past.map((p) => p.from), [T - 5 * H, T - 4 * H, T - 3 * H], 'the far (newest) hour went');
  assert.equal(addSlot(s, slot({ from: T - 9 * H, to: T - 8 * H }), T), null, 'an hour no longer next to the range is dropped');
  const wide = addSlot(s, slot(wantEarlier(s, T)), T);
  assert.equal(keep(wide, T - 9 * H, T), wide, 'every part in view (sparse hours fold narrow): none goes, even past 3');
  assert.deepEqual(wantLater(s, T), { from: T - 2 * H, to: T - H });
  s = keep(addSlot(s, slot(wantLater(s, T)), T), T - 3 * H + 30 * M, T);
  assert.deepEqual(s.past.map((p) => p.from), [T - 4 * H, T - 3 * H, T - 2 * H], 'scrolling forward: the oldest goes');
  assert.equal(wantLater(s, T), 'live', 'at the seam: the live part, not a fetch');
  s = keep(addLive(s), T - 2 * H + 30 * M, T);
  assert.deepEqual(s.past.map((p) => p.from), [T - 3 * H, T - 2 * H]);
  assert.equal(s.live, true);
});

test('left live for hours: 2 hours past the seam only the live hour is kept, sliding again', () => {
  let s = addSlot(liveOnly(), slot(wantEarlier(liveOnly(), T)), T);
  s = addSlot(s, slot(wantEarlier(s, T)), T);
  assert.equal(trimLive(s, T + 30 * M), s, 'three parts, 3.5 hours: kept (an edge of a few ms past 3 hours drops nothing)');
  s = trimLive(s, T + H + 1);
  assert.equal(s.past.length, 0); assert.equal(s.seam, null);
  assert.equal(liveFrom(s, T + 2 * H), T + H);
});

test('the start of history: nothing more is asked for', () => {
  const s = { ...addSlot(liveOnly(), slot({ from: T - 2 * H, to: T - H }), T), first: T - 2 * H + 5 * M };
  assert.equal(wantEarlier(s, T), null);
});

test('merging hours: a request in two hours is one, the newest hour\'s; one answered since is closed at its reply', () => {
  const a = { requests: [{ id: 'q', at: T - 70 * M, end: null }, { id: 'old', at: T - 90 * M, end: null, reply: { at: T - 20 * M } }], dots: [{ id: 'd', at: T - 80 * M }, { id: 'q', at: T - 70 * M }], works: { w: { id: 'w', end: null } }, rows: [] };
  const b = { requests: [{ id: 'q', at: T - 70 * M, end: T - 50 * M }], dots: [], works: { w: { id: 'w', end: T - 50 * M } }, rows: [{ name: 'Dev' }] };
  const m = mergeParts([a, b], { from: T - 2 * H, to: T, live: true }, T);
  assert.deepEqual(m.requests.map((q) => [q.id, q.end]), [['old', T - 20 * M], ['q', T - 50 * M]]);
  assert.deepEqual(m.dots.map((d) => d.id), ['d'], 'a request that is a dot in one hour (past MAX_BARS) is not drawn twice');
  assert.equal(m.works.w.end, T - 50 * M); assert.deepEqual(m.rows, [{ name: 'Dev' }]);
  assert.equal(openNow({ at: T - 3 * H, end: null }, T), true);
  assert.equal(openNow({ at: T - 25 * H, end: null }, T), false, 'expired');
});

test('one axis across hours: an idle stretch over the seam is one fold; joining an hour before keeps every later time\'s distance', () => {
  const k = 1100 / H;
  const late = [T - 50 * M, T - 49 * M, T - 30 * M, T - 10 * M, T - 2 * M]; // the live hour
  const early = [T - 100 * M, T - 98 * M, T - 75 * M]; // the hour before: idle from 75 to 50 min ago, over the seam (60)
  const one = stripAxis(late, { from: T - H, to: T, k });
  const two = stripAxis([...early, ...late], { from: T - 2 * H, to: T, k });
  const over = two.folds.filter((f) => f.a < T - H && f.b > T - H);
  assert.equal(over.length, 1, 'one fold across the seam');
  assert.equal(over[0].idle, 25 * M);
  for (const t of late) for (const u of late) assert.ok(Math.abs((one.x(u) - one.x(t)) - (two.x(u) - two.x(t))) < 1e-6, 'a later time keeps its distance');
  assert.ok(Math.abs(two.folds[0].x1 - two.folds[0].x0 - FOLD) < 1e-9);
  assert.ok(Math.abs(timeAt(two.x, T - 2 * H, T, two.x(T - 30 * M)) - (T - 30 * M)) < 1e3, 'x back to time');
});

/** Busy made-up hours, as the view gives barLayout: crowds, an open request at T - 4h. */
function hours(n) {
  const qs = []; let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const bots = ['Lead', 'Dev', 'QA', 'Reviewer'];
  for (let i = 0; i < 30 * n; i++) {
    const at = T - n * H + Math.floor(i / 30) * H + (Math.floor(rnd() * 3) * 20 + rnd() * 5) * M;
    qs.push({ id: `q${i}`, from: 'Lead', to: bots[Math.floor(rnd() * 4)], kind: 'handoff', at, end: at + rnd() * 3 * M, label: `Work ${i % 7}`, tail: '' });
  }
  return qs.sort((a, b) => a.at - b.at);
}
test('bars across a seam: those of the later hour far from it keep their x (shifted by the hour joined), lanes and "+N" carry over', () => {
  const k = 1100 / H; const all = hours(2); const late = all.filter((q) => q.at >= T - H);
  const times = (qs) => qs.flatMap((q) => [q.at, q.end]);
  const a1 = stripAxis(times(late), { from: T - H, to: T, k }); const a2 = stripAxis(times(all), { from: T - 2 * H, to: T, k });
  const l1 = barLayout(late, { x: a1.x, left: 0, right: a1.width, ...WEB }); const l2 = barLayout(all, { x: a2.x, left: 0, right: a2.width, ...WEB });
  const shift = a2.x(T - 30 * M) - a1.x(T - 30 * M);
  const seam = a2.x(T - H);
  let far = 0;
  for (const b of l1.bars) {
    const c = l2.bars.find((x) => x.id === b.id);
    if (b.x0 + shift < seam + 250) continue; // the boxes near the seam may take the other lane
    far += 1; assert.ok(c, `${b.id} still a box`); assert.ok(Math.abs(c.x0 - b.x0 - shift) < 1e-6, `${b.id} keeps its x`); assert.equal(c.lane, b.lane);
  }
  assert.ok(far > 10);
  const ids = [...l2.bars.map((b) => b.id), ...l2.more.flatMap((m) => m.ids)];
  assert.equal(ids.length, new Set(ids).size, 'each request once');
  assert.equal(ids.length, all.length, 'every request a box or in a "+N"');
});

test('an open request is a box as wide as its words (at most 170 px), not a bar to now; its age goes first when cut', () => {
  const k = 1100 / H; const at = T - 4 * H;
  const age = openAge({ at }, T);
  assert.deepEqual(age, { tail: ' · 4h', warn: true });
  assert.equal(openAge({ at: T - 20 * M }, T).warn, false);
  const ax = stripAxis(Array.from({ length: 30 }, (_, i) => at + i * M), { from: at - 10 * M, to: at + 30 * M, k }); // busy after it: room, nothing near the end shrinks it
  const q = { id: 'o', from: 'Dev', to: 'QA', kind: 'handoff', at, end: at, label: '리뷰 #164', tail: age.tail };
  const { bars: [b] } = barLayout([q], { x: ax.x, left: 0, right: ax.width, ...WEB });
  assert.ok(Math.abs(b.x1 - b.x0 - (18 + textW('리뷰 #164 · 4h', 6.4))) < 1e-6, 'its words\' width');
  assert.equal(b.tail, ' · 4h');
  const long = barLayout([{ ...q, label: 'A very long work name that cannot fit in a box' }], { x: ax.x, left: 0, right: ax.width, ...WEB }).bars[0];
  assert.equal(long.x1 - long.x0, 170); assert.equal(long.tail, ''); assert.match(long.text, /…$/);
});

test('clock labels on round times, the step from the scale; midnight marked; the header\'s range words', () => {
  assert.equal(tickStep(1100 / H), 5); assert.equal(tickStep(400 / H), 15);
  const mid = new Date(2026, 11, 9, 0, 0).getTime();
  const r = roundTimes(mid - 17 * M - 20e3, mid + 12 * M, 10);
  assert.deepEqual(r.map((x) => new Date(x.t).getMinutes()), [50, 0, 10]);
  assert.deepEqual(r.map((x) => x.midnight), [false, true, false]);
  const now = new Date(2026, 11, 8, 14, 52).getTime();
  assert.equal(rangeText(now - H, now, true, now), '13:52–now · live');
  assert.equal(rangeText(now - H, now, false, now), '13:52–14:52 · past');
  assert.equal(rangeText(now - 25 * H, now - 24 * H, false, now), 'Dec 7 13:52–14:52 · past');
  assert.equal(rangeText(new Date(2026, 11, 7, 23, 30).getTime(), new Date(2026, 11, 8, 0, 30).getTime(), false, now), 'Dec 7 23:30 – Dec 8 00:30 · past');
});

test('an open box too near now starts earlier at its full width, on the next lane rather than over the box before it (Designer)', async () => {
  const { openStart } = await import('../web/team-view.js');
  const k = 1100 / H; const times = Array.from({ length: 60 }, (_, i) => T - 60 * M + i * M);
  const ax = stripAxis(times, { from: T - H, to: T, k }); const R = ax.width;
  const before = { id: 'c', from: 'Lead', to: 'Dev', kind: 'handoff', at: T - 9 * M, end: T - 8 * M, label: 'Build the export', tail: '' };
  const label = '? Check focus order'; const tail = ' · 6m'; const w = Math.min(170, 18 + textW(label + tail, 6.4));
  const sent = T - 2 * M; const at = openStart(sent, w, { x: ax.x, from: T - H, to: T, right: R });
  assert.ok(at < sent, 'it starts earlier'); assert.ok(Math.abs(ax.x(at) + w - R) < 0.5, 'and ends at now');
  const { bars } = barLayout([before, { id: 'o', from: 'Reviewer', to: 'Dev', kind: 'question', at, end: at, label, tail }], { x: ax.x, left: 0, right: R, ...WEB });
  const [c, o] = ['c', 'o'].map((id) => bars.find((b) => b.id === id));
  assert.ok(Math.abs(o.x1 - o.x0 - w) < 1e-6, 'its full width, not squeezed');
  assert.ok(c.x1 > o.x0, 'the box before reaches where it now starts');
  assert.notEqual(o.lane, c.lane, 'so it takes the next lane, never overlapping');
  assert.equal(openStart(T - 40 * M, w, { x: ax.x, from: T - H, to: T, right: R }), T - 40 * M, 'room before now: its send time');
});
