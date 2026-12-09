// The Orca plugin has no build step: its lane geometry is ARI's web/lane-layout.js copied byte for byte
// and its continuous strip web/team-strip.js likewise (npm run plugin:copy). This fails when the two drift apart. Also what the sidebar leaves out of the Team view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('plugin/src/lane-layout.js and team-strip.js are web\'s (run: npm run plugin:copy)', async () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.equal(read('plugin/src/lane-layout.js'), read('web/lane-layout.js'));
  assert.equal(read('plugin/src/team-strip.js'), read('web/team-strip.js'));
  // team-strip.js keeps its own hour and expiry (no bot-calls.js import, so the copy runs alone): the same as bot-calls'
  const strip = await import('../web/team-strip.js'); const calls = await import('../web/bot-calls.js');
  assert.deepEqual([strip.W_MS, strip.PENDING_MS], [calls.W_MS, calls.PENDING_MS]);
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

test("the plugin's Install ARI pins this release: plugin/src/text.ts ARI_VERSION is package.json's (bump both)", () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const text = readFileSync(new URL('../plugin/src/text.ts', import.meta.url), 'utf8');
  assert.equal(text.match(/export const ARI_VERSION = '([^']+)'/)?.[1], version);
  const readme = readFileSync(new URL('../plugin/README.md', import.meta.url), 'utf8');
  assert.deepEqual([...new Set(readme.match(/agent-run-inspector@[\d.]+/g))], [`agent-run-inspector@${version}`]);
});

test('the plugin panel keeps no state in localStorage: an opaque-origin plugin frame throws on it (#178 review); × goes to the worker', () => {
  const panel = readFileSync(new URL('../plugin/src/panel.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(panel, /localStorage|sessionStorage|indexedDB/);
  assert.match(panel, /request\('update\.dismiss'\)/);
});
