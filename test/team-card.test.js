// The Team view's detail card: where it goes in a narrow window, and Tab while it is pinned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeCard, cardTab, openBar, focusOpens, droppedTitle, storyRows, cardHome, crowdText, refocus } from '../web/team-view.js';

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

test('card: as wide as the view less 16 px, not the time area; inside the view', () => {
  const root = rect(0, 0, 420, 900); const lanes = rect(120, 40, 53, 800); // 420 px window: the lanes are 53 px wide
  const p = placeCard({ bar: rect(150, 400, 20, 15), root, lanes, h: 160, vh: 900, vw: 420 });
  assert.equal(p.w, 320, '404 px of room: the full 320');
  assert.ok(p.left >= 8 && p.left + p.w <= 412, `left ${p.left}`);
  const narrow = placeCard({ bar: rect(300, 400, 20, 15), root: rect(0, 0, 200, 900), lanes, h: 160, vh: 900, vw: 200 });
  assert.deepEqual([narrow.w, narrow.left], [184, 8]);
  assert.equal(placeCard({ bar: rect(500, 400, 20, 15), root: rect(0, 0, 560, 900), lanes: rect(160, 40, 400, 800), h: 160, vh: 900, vw: 560 }).left, 232, 'pushed left off the right edge');
});

test('card: above its bar, below when no room above, above again when below runs off the window', () => {
  const root = rect(0, 0, 560, 600); const lanes = rect(160, 40, 400, 900);
  assert.equal(placeCard({ bar: rect(200, 300, 20, 15), root, lanes, h: 160, vh: 600 }).top, 300 - 8 - 160);
  assert.equal(placeCard({ bar: rect(200, 100, 20, 15), root, lanes, h: 160, vh: 600 }).top, 123, 'top row: below');
  assert.equal(placeCard({ bar: rect(200, 500, 20, 15), root, lanes: rect(160, 400, 400, 900), h: 160, vh: 600 }).top, 332, 'below would pass 600: above');
});

test('pinned card: Tab from its bar into the button, Shift+Tab back, Tab on to the next bar', () => {
  assert.equal(cardTab({ at: 'bar', shift: false, pinned: true, hasButton: true }), 'button');
  assert.equal(cardTab({ at: 'bar', shift: false, pinned: false, hasButton: true }), null, 'unpinned: the next bar');
  assert.equal(cardTab({ at: 'bar', shift: false, pinned: true, hasButton: false }), null);
  assert.equal(cardTab({ at: 'bar', shift: true, pinned: true, hasButton: true }), null);
  assert.equal(cardTab({ at: 'button', shift: true, pinned: true, hasNext: true }), 'bar');
  assert.equal(cardTab({ at: 'button', shift: false, pinned: true, hasNext: true }), 'next');
  assert.equal(cardTab({ at: 'button', shift: false, pinned: true, hasNext: false }), null, 'last bar: on past the view');
});

test('card: kept on screen when a narrow window scrolls the team area sideways (360 px)', () => {
  // as measured at 360 px: the view's box is 200 px wide at -403, its lanes overflow it, the page scrolls them
  const p = placeCard({ bar: rect(-40, 400, 379, 15), root: rect(-403, 0, 200, 900), lanes: rect(-181, 40, 0, 800), h: 160, vh: 760, vw: 345 });
  const onScreen = -403 + p.left;
  assert.deepEqual([p.w, onScreen], [320, 8], 'full width, 8 px in from the screen edge');
  const off = placeCard({ bar: rect(-500, 400, 520, 15), root: rect(-700, 0, 200, 900), lanes: rect(-480, 40, 0, 800), h: 160, vh: 760, vw: 345 });
  assert.deepEqual([off.w, -700 + off.left], [320, 8], 'a bar mostly scrolled off the left (20 px showing): the card keeps its width');
  assert.equal(placeCard({ bar: rect(340, 400, 20, 15), root: rect(0, 0, 900, 900), lanes: rect(220, 40, 680, 800), h: 160, vh: 900, vw: 360 }).left, 360 - 8 - 320, 'pushed in from the screen edge, not the view\'s');
});

test('Esc: focus coming back to the bar does not open its card again', () => {
  assert.equal(focusOpens('a', null, true), false, 'Esc returned focus: stays closed');
  assert.equal(focusOpens('a', null, false), true, 'Tab to a bar: opens');
  assert.equal(focusOpens('a', 'a', false), false, 'already its own card');
  assert.equal(focusOpens(null, null, false), false);
});

test('an open bar: "working 14m" and a pulsing tip only when the bot it went to is at work, else "to answer · 14m"', () => {
  const rows = [{ name: 'Dev', line: { kind: 'running', text: 'Bash' } }, { name: 'QA', line: { kind: 'working', text: 'To answer: x' } }];
  assert.deepEqual(openBar({ to: 'Dev' }, rows, true, '14m'), { state: 'working 14m', tip: true });
  assert.deepEqual(openBar({ to: 'QA' }, rows, true, '14m'), { state: 'to answer · 14m', tip: false });
  assert.deepEqual(openBar({ to: 'Gone' }, rows, true, '14m'), { state: 'to answer · 14m', tip: false });
  assert.deepEqual(openBar({ to: 'Dev' }, rows, false, 'open at 15:20'), { state: 'open at 15:20', tip: false }, 'a past hour');
});

test('a bar whose label was dropped has it as its title (and stays a button); a labelled bar has none', () => {
  const q = { id: 'a', label: 'Sidebar spec' };
  assert.equal(droppedTitle({ id: 'a', text: '' }, q, new Set()), 'Sidebar spec', 'no room: dropped by barLayout');
  assert.equal(droppedTitle({ id: 'a', text: 'Sidebar spec' }, q, new Set(['a:text'])), 'Sidebar spec', 'lost to another label');
  assert.equal(droppedTitle({ id: 'a', text: 'Sidebar spec' }, q, new Set()), null);
});

test('a click or Enter docks the card in the story (hover and focus float it); a step\'s row swaps the card and goes bold', () => {
  assert.equal(cardHome(true, true), 'story', 'picked by click or Enter');
  assert.equal(cardHome(false, true), 'float', 'hover or focus, even with a work picked');
  assert.equal(cardHome(true, false), 'float');
  const w = { steps: [{ id: 'a', step: 1, from: 'Lead' }, { id: 'b', step: 2, from: 'Dev', subject: 'Review' }, { id: 'c', step: 2, from: 'Dev', subject: 'Test' }] };
  const reqs = [{ id: 'a' }, { id: 'b' }]; // c's bar is outside the window: a line, not a button
  const rows = (card) => storyRows(w, reqs, card).map((r) => [r.id, r.bar, r.on]);
  assert.deepEqual(rows('a'), [['a', true, true], ['b', true, false], ['c', false, false]]);
  assert.deepEqual(rows('b'), [['a', true, false], ['b', true, true], ['c', false, false]], 'b clicked: its card, its row bold');
});

test('R4 story: a broadcast (one sender, one step, one subject) is one row naming every receiver; open while any is', () => {
  const st = (id, to, end) => ({ id, step: 2, from: 'Lead', to, subject: '부하 기준 다시 변경: 20', at: 1, end });
  const w = { steps: [{ id: 'a', step: 1, from: 'Planner', to: 'Lead', subject: 'x', end: 5 }, st('b', 'Planner', 9), st('c', 'Designer', null), st('d', 'QA', 7)] };
  const [, row] = storyRows(w, [{ id: 'c' }, { id: 'd' }], 'd');
  assert.deepEqual([row.id, row.tos, row.bar, row.on, row.end], ['c', ['Planner', 'Designer', 'QA'], true, true, null], 'its button is the first receiver with a bar');
  assert.equal(storyRows(w, [], null).length, 2);
});

test('a "+N" says every picked step in it, each once, in order', () => {
  assert.equal(crowdText(4, []), '+4');
  assert.equal(crowdText(4, [{ step: 4 }, { step: 3 }, { step: 4 }]), '+4 ③④');
});

test('a focused bar that folds back into "+N" when the pick clears (Esc, Enter, a click) gives focus to that "+N"', () => {
  const plus = { focused: false, focus() { this.focused = true; } };
  const bar = { isConnected: true, dataset: { l: 'q1' }, closest: (s) => (s === '.tl-bar' ? bar : null) };
  const doc = { activeElement: bar };
  refocus(doc, () => { bar.isConnected = false; doc.activeElement = { closest: () => null }; }, (id) => (id === 'q1' ? plus : null));
  assert.ok(plus.focused, 'focus on the "+N"');
  plus.focused = false; bar.isConnected = true; doc.activeElement = bar;
  refocus(doc, () => {}, () => plus);
  assert.ok(!plus.focused, 'the bar is still there: focus stays on it');
});
