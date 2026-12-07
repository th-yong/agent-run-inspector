// The Team view's detail card: where it goes in a narrow window, and Tab while it is pinned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeCard, cardTab, openBar, focusOpens } from '../web/team-view.js';

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

test('card: as wide as the view less 16 px, not the time area; inside the view', () => {
  const root = rect(0, 0, 420, 900); const lanes = rect(120, 40, 53, 800); // 420 px window: the lanes are 53 px wide
  const p = placeCard({ bar: rect(150, 400, 20, 15), root, lanes, h: 160, vh: 900 });
  assert.equal(p.w, 320, '404 px of room: the full 320');
  assert.ok(p.left >= 8 && p.left + p.w <= 412, `left ${p.left}`);
  const narrow = placeCard({ bar: rect(300, 400, 20, 15), root: rect(0, 0, 200, 900), lanes, h: 160, vh: 900 });
  assert.deepEqual([narrow.w, narrow.left], [184, 8]);
  assert.equal(placeCard({ bar: rect(500, 400, 20, 15), root: rect(0, 0, 560, 900), lanes: rect(160, 40, 400, 800), h: 160, vh: 900 }).left, 232, 'pushed left off the right edge');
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
  const root = rect(-600, 0, 900, 900); // scrolled 600 px right: its on-screen part is 0..300
  const p = placeCard({ bar: rect(-200, 400, 20, 15), root, lanes: rect(-380, 40, 680, 800), h: 160, vh: 900, vw: 360 });
  const onScreen = root.left + p.left;
  assert.ok(onScreen >= 8 && onScreen + p.w <= 300 - 8, `on screen at ${onScreen}, ${p.w} wide`);
  assert.equal(placeCard({ bar: rect(20, 400, 20, 15), root: rect(0, 0, 900, 900), lanes: rect(220, 40, 680, 800), h: 160, vh: 900, vw: 360 }).w, 320, 'room for 320 within 360');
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
