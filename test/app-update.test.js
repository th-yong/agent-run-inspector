// The Mac app's update decision (src/macos/app.js runs in JXA; its <pure> block is plain JS and runs here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/macos/app.js', import.meta.url), 'utf8');
const pure = src.slice(src.indexOf('// <pure>'), src.indexOf('// </pure>'));
const { updatePlan, dialog, menuTitle } = new Function(`${pure}\nreturn { updatePlan, dialog, menuTitle };`)();

test('a newer release than the running service: update, going back to the service version', () => {
  assert.deepEqual(updatePlan('0.25.0', '0.26.0', '0.27.0'), { action: 'update', to: '0.27.0', from: '0.26.0', versions: 'App 0.25.0 · Service 0.26.0' });
  assert.deepEqual(updatePlan('0.26.0', '0.26.0', '0.27.0'), { action: 'update', to: '0.27.0', from: '0.26.0', versions: '0.26.0' });
});

test('the service is already the latest but the shell is older: rebuild, not update', () => {
  assert.deepEqual(updatePlan('0.25.0', '0.27.0', '0.27.0'), { action: 'rebuild', service: '0.27.0', versions: 'App 0.25.0 · Service 0.27.0', known: true });
  assert.equal(updatePlan('0.25.0', '0.27.0', null).action, 'rebuild'); // GitHub not answering
});

test('shell and service match the latest: nothing to offer', () => {
  assert.deepEqual(updatePlan('0.27.0', '0.27.0', '0.27.0'), { action: 'none', service: '0.27.0', versions: '0.27.0', known: true });
  assert.equal(updatePlan('0.27.0', '0.27.0', '0.26.0').action, 'none');
});

test('a shell newer than the service (npm downgraded): rebuild too', () => {
  assert.deepEqual(updatePlan('0.27.0', '0.26.0', '0.27.0'), { action: 'update', to: '0.27.0', from: '0.26.0', versions: 'App 0.27.0 · Service 0.26.0' });
  assert.deepEqual(updatePlan('0.27.0', '0.26.0', '0.26.0'), { action: 'rebuild', service: '0.26.0', versions: 'App 0.27.0 · Service 0.26.0', known: true });
});

test('a service that does not answer: never an update (no version to go back to), the release is only reported', () => {
  assert.deepEqual(updatePlan('0.25.0', null, '0.27.0'), { action: 'no-service', to: '0.27.0', versions: '0.25.0' });
  assert.equal(updatePlan('0.27.0', null, '0.27.0').action, 'none');
  assert.equal(updatePlan('0.25.0', null, null).action, 'none');
});

test('Update passes the plan\'s from (the service version) as --from, never the shell version', () => {
  assert.match(src, /startUpdate\(p\.to, p\.from\)/);
  assert.match(src, /ari service update \$\{v\} --from \$\{sh\(from\)\}/);
  assert.doesNotMatch(src, /--from \$\{sh\(current\(\)\)\}/);
});

test('dialog and menu texts', () => {
  const rebuild = updatePlan('0.25.0', '0.27.0', '0.27.0');
  assert.deepEqual(dialog(rebuild), ['Rebuild the app for Service 0.27.0?', 'App 0.25.0 · Service 0.27.0. The service is already up to date; only the app needs rebuilding. It takes a few seconds; the app reopens.', ['Rebuild App', 'Later']]);
  assert.equal(menuTitle(rebuild), 'Rebuild App for Service 0.27.0…');
  // GitHub did not answer: no claim that the service is the latest
  const offline = dialog(updatePlan('0.25.0', '0.27.0', null));
  assert.equal(offline[0], 'Rebuild the app for Service 0.27.0?');
  assert.doesNotMatch(offline[1], /up to date|latest/);
  assert.match(offline[1], /^App 0\.25\.0 · Service 0\.27\.0\. The app and the service are on different versions/);
  const down = updatePlan('0.25.0', null, '0.27.0');
  assert.deepEqual(dialog(down), ["Can't update right now", "Agent Run Inspector 0.27.0 is out, but the inspector service isn't answering. Start it again, then check for updates. Its log: ~/Library/Logs/agent-run-inspector.log", ['OK']]);
  assert.equal(menuTitle(down), 'Check for Updates…');
  const update = updatePlan('0.25.0', '0.26.0', '0.27.0');
  assert.deepEqual(dialog(update), ['Agent Run Inspector 0.27.0 is available', 'You have App 0.25.0 · Service 0.26.0. Update now? It takes about a minute; the app reopens when it is done.', ['Update', 'Later']]);
  assert.equal(menuTitle(update), 'Update to 0.27.0…');
  assert.equal(dialog(updatePlan('0.27.0', '0.27.0', '0.27.0')), null);
  assert.equal(menuTitle(updatePlan('0.27.0', '0.27.0', '0.27.0')), 'Check for Updates…');
});
