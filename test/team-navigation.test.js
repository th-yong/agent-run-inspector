import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as team from '../web/team-view.js';

test('node panel offers Work only for listed sessions, otherwise a timeline link, and no action without a session', t => {
  // The leaf renderer only needs element creation and click handlers; no browser/server is started.
  const original = globalThis.document;
  globalThis.document = { createElement(tag) {
    const listeners = new Map();
    return { tagName: tag.toUpperCase(), dataset: {}, addEventListener(type, fn) { listeners.set(type, fn); },
      click(extra = {}) { listeners.get('click')?.({ button: 0, preventDefault() {}, ...extra }); } };
  } };
  t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  const work = [], timelines = [];
  const opts = { canOpenWork: id => id === 'listed', onWork: s => work.push(s.id), onOpen: id => timelines.push(id) };
  assert.equal(typeof team.createTeamNavigation, 'function');
  const outside = team.createTeamNavigation({ id: 'idle:session&1' }, opts);
  assert.equal(outside.tagName, 'A');
  assert.equal(outside.textContent, 'Open timeline →');
  const url = new URL(outside.href, 'http://localhost');
  assert.equal(url.searchParams.get('s'), 'idle:session&1');
  assert.equal(url.searchParams.get('tab'), 'timeline');
  outside.click({metaKey: true});
  outside.click({ctrlKey: true});
  outside.click({button: 1});
  assert.deepEqual(timelines, []);
  outside.click();
  assert.deepEqual(timelines, ['idle:session&1']);
  assert.deepEqual(work, []);
  const inside = team.createTeamNavigation({ id: 'listed' }, opts);
  assert.equal(inside.tagName, 'BUTTON');
  assert.equal(inside.textContent, 'Open in Work view →');
  inside.click();
  assert.deepEqual(work, ['listed']);
  assert.equal(team.createTeamNavigation({}, opts), null);
  assert.equal(team.createTeamNavigation(null, opts), null);
});
