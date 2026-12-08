// The Orca plugin has no build step: its lane geometry is ARI's web/lane-layout.js copied byte for byte
// (npm run plugin:copy). This fails when the two drift apart. Also what the sidebar leaves out of the Team view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('plugin/src/lane-layout.js is web/lane-layout.js (run: npm run plugin:copy)', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.equal(read('plugin/src/lane-layout.js'), read('web/lane-layout.js'));
});

test('the plugin sidebar draws no faint message dots: at its 36 px rows they fell in the lower bar lane', () => {
  const panel = readFileSync(new URL('../plugin/src/panel.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(panel, /m\.dots\)|for \(const d of m\.dots/);
});

test('the plugin panel draws a closed box with the words the layout gave it: never blanked to a dot after (#163 QA)', () => {
  const panel = readFileSync(new URL('../plugin/src/panel.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(panel, /for \(const b of laid\.bars\)[^\n]*b\.text =/);
  assert.doesNotMatch(panel, /wordCut/);
});
