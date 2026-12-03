// "ari service update" (src/update.js) with every outside effect faked: npm, ari, pgrep/pkill/open, the clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relaunchApp, runUpdate, safePath, serviceVersion, waitForVersion } from '../src/update.js';
import { startServer } from '../src/server/http.js';

const APP = '/Users/x/Applications/Agent Run Inspector.app';

// A fake machine: npm installs (or, for versions in `bad`, fails / installs `stale` instead), the service reports
// whatever was last installed with `ari service install` (unless `deaf`), and the app runs after `open`.
function machine({ start = '1.0.0', bad = [], stale = null, deaf = [], noBoot = [], appUp = true } = {}) {
  const m = { installed: start, serving: start, app: true, calls: [], relaunch: null, clock: 0 };
  m.run = async (file, args) => {
    m.calls.push([file, ...args].join(' '));
    if (file === 'npm' && args[0] === 'i') {
      const v = args[2].split('@')[1];
      if (bad.includes(v)) throw Object.assign(new Error('npm error 404'), { stderr: 'npm error 404' });
      m.installed = stale ?? v;
      return '';
    }
    if (file === 'npm' && args[0] === 'ls') return JSON.stringify({ dependencies: { 'agent-run-inspector': { version: m.installed } } });
    if (file === 'ari' && noBoot.includes(m.installed)) throw new Error('Error: launchctl failed: Bootstrap failed: 5: Input/output error');
    if (file === 'ari') { if (!deaf.includes(m.installed)) m.serving = m.installed; return ''; }
    if (file === 'pkill') { m.pkillSawRelaunch = Boolean(m.relaunch); m.app = false; return ''; }
    if (file === 'open') m.openSawRelaunch = Boolean(m.relaunch);
    if (file === 'pgrep') { if (m.app) return '123'; throw new Error('exit 1'); }
    if (file === 'open') { m.app = appUp; return ''; }
    throw new Error(`unexpected ${file}`);
  };
  m.deps = {
    app: APP, run: m.run, fetchVersion: async () => m.serving, writeRelaunch: (d) => { m.relaunch = d; },
    sleep: async (ms) => { m.clock += ms; }, now: () => m.clock, log: () => {}, retryMs: 1,
  };
  return m;
}

test('update: exact version with fresh registry data, service restarted on it, app reopened on the same screen', async () => {
  const m = machine();
  const r = await runUpdate({ ...m.deps, version: '1.1.0', from: '1.0.0', url: '/?s=abc&t=SECRET#x' });
  assert.deepEqual(r, { ok: true, version: '1.1.0', wanted: '1.1.0' });
  assert.ok(m.calls.includes('npm i -g agent-run-inspector@1.1.0 --prefer-online'));
  assert.ok(m.calls.includes('ari service install --no-open'));
  assert.equal(m.relaunch.url, '/?s=abc#x', 'the token never goes into relaunch.json');
  assert.equal(m.relaunch.ok, true);
  assert.ok(m.calls.indexOf(`pkill -a -f ${APP}/Contents/MacOS/applet`) < m.calls.indexOf(`open ${APP}`), 'closed (even as an ancestor) before reopening');
  assert.equal(m.app, true);
  // written after the old app is gone: a copy the login item starts meanwhile cannot take it and be closed
  assert.equal(m.pkillSawRelaunch, false);
  assert.equal(m.openSawRelaunch, true);
});

test('update: npm installing another version than asked is a failure, and the old one comes back', async () => {
  const m = machine({ stale: '1.0.0' }); // a cached registry answer: exit 0, old package
  const r = await runUpdate({ ...m.deps, version: '1.1.0', from: '1.0.0' });
  assert.equal(r.ok, false);
  assert.equal(r.version, '1.0.0');
  assert.equal(r.wanted, '1.1.0');
  assert.ok(!m.calls.slice(0, m.calls.indexOf('npm i -g agent-run-inspector@1.0.0 --prefer-online')).includes('ari service install --no-open'), 'the wrong version never restarts the service');
  assert.equal(m.relaunch.ok, false);
});

test('update: a version npm cannot install is retried, then rolled back', async () => {
  const m = machine({ bad: ['9.9.9'] });
  const r = await runUpdate({ ...m.deps, version: '9.9.9', from: '1.0.0', tries: 3 });
  assert.equal(m.calls.filter((c) => c === 'npm i -g agent-run-inspector@9.9.9 --prefer-online').length, 3);
  assert.deepEqual(r, { ok: false, version: '1.0.0', wanted: '9.9.9' });
  assert.equal(m.serving, '1.0.0');
});

test('update: a service that never answers as the new version rolls back to the old one', async () => {
  const m = machine({ deaf: ['1.1.0'] });
  const r = await runUpdate({ ...m.deps, version: '1.1.0', from: '1.0.0' });
  assert.equal(r.ok, false);
  assert.equal(m.installed, '1.0.0');
  assert.equal(m.serving, '1.0.0');
  assert.ok(m.clock >= 30000, 'waited the full 30 s for the new version');
});

test('update: a service launchctl will not start (bootstrap "5: Input/output error" after its retries) rolls back', async () => {
  const m = machine({ noBoot: ['1.1.0'] });
  const r = await runUpdate({ ...m.deps, version: '1.1.0', from: '1.0.0' });
  assert.deepEqual(r, { ok: false, version: '1.0.0', wanted: '1.1.0' });
  assert.equal(m.serving, '1.0.0');
  assert.equal(m.relaunch.ok, false);
  assert.equal(m.app, true, 'the app reopens either way');
});

test('update: bad versions are refused before anything runs', async () => {
  const m = machine();
  await assert.rejects(runUpdate({ ...m.deps, version: '1.1.0; rm -rf ~', from: '1.0.0' }));
  await assert.rejects(runUpdate({ ...m.deps, version: '1.1.0', from: 'latest' }));
  assert.deepEqual(m.calls, []);
});

test('waitForVersion: true once the service answers with it, false after the timeout', async () => {
  let clock = 0;
  const answers = [null, '1.0.0', '1.1.0'];
  const deps = { sleep: async (ms) => { clock += ms; }, now: () => clock };
  assert.equal(await waitForVersion({ ...deps, want: '1.1.0', fetchVersion: async () => answers.shift() }), true);
  assert.equal(clock, 2000);
  clock = 0;
  assert.equal(await waitForVersion({ ...deps, want: '1.1.0', fetchVersion: async () => { throw new Error('down'); } }), false);
  assert.ok(clock >= 30000 && clock <= 31000);
});

test('relaunch: tries again when the app does not start, and says so', async () => {
  const m = machine({ appUp: false });
  assert.equal(await relaunchApp({ app: APP, run: m.run, sleep: m.deps.sleep, log: () => {}, tries: 2 }), false);
  assert.equal(m.calls.filter((c) => c === `open ${APP}`).length, 2);
});

test('safePath keeps a path of this app only, without the token', () => {
  assert.equal(safePath('/?s=a&t=tok&tab=graph#top'), '/?s=a&tab=graph#top');
  assert.equal(safePath('/'), '/');
  for (const bad of ['//evil.example/x', 'http://evil.example/', 'javascript:alert(1)', '', null, 42]) assert.equal(safePath(bad), null);
});

test('serviceVersion signs in with the service token and reads /api/meta, like the real server wants', async () => {
  const token = 'tok-123';
  const srv = await startServer({ token, handler: async (req, res) => {
    if (new URL(req.url, 'http://x').pathname !== '/api/meta') return false;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ version: '1.2.3', latest: null }));
    return true;
  } });
  try {
    assert.equal(await serviceVersion({ port: srv.port, token }), '1.2.3');
    assert.equal(await serviceVersion({ port: srv.port, token: 'wrong' }), null);
  } finally { await srv.close(); }
});
