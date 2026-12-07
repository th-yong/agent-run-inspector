// The Orca plugin has no build step: its lane geometry is ARI's web/lane-layout.js copied byte for byte
// (npm run plugin:copy). This fails when the two drift apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('plugin/src/lane-layout.js is web/lane-layout.js (run: npm run plugin:copy)', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.equal(read('plugin/src/lane-layout.js'), read('web/lane-layout.js'));
});
