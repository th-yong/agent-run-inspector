import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server/http.js';
import { createApiHandler } from '../src/server/api.js';
import { createRedactor } from '../src/model/redact.js';

const base = mkdtempSync(join(tmpdir(), 'ari-apihosts-'));
const fakeSsh = join(base, 'ssh');
writeFileSync(fakeSsh, "#!/bin/sh\ncat >/dev/null\necho 'dev@h: Permission denied (publickey).' >&2\nexit 255\n");
chmodSync(fakeSsh, 0o755);
const env = { XDG_CONFIG_HOME: join(base, 'c'), XDG_CACHE_HOME: join(base, 'k'), ARI_ORCA_DIR: join(base, 'orca'), ARI_SSH_BIN: fakeSsh };
mkdirSync(join(base, 'orca', 'profiles', 'p'), { recursive: true });
writeFileSync(join(base, 'orca', 'profiles', 'p', 'orca-data.json'), JSON.stringify({
  sshTargets: [{ id: 'ssh-1', label: 'GPU', host: '10.0.0.9', username: 'me', source: 'manual' }, { id: 'ssh-2', label: 'git', configHost: 'github.com', source: 'ssh-config' }],
  projectHostSetups: [{ connectionId: 'ssh-1', path: '/w' }],
}));
const hosts = { list: () => [{ key: 'k1', name: 'Lab', platform: 'linux', where: 'dev@lab', state: { status: 'error', kind: 'auth', err: 'Permission denied for dev@lab' } }], refresh() {} };
const index = { list: () => [], open: () => { throw Object.assign(new Error(), { code: 'ARI_UNKNOWN_SESSION' }); } };
let srv; let strict;
before(async () => {
  srv = await startServer({ webDir: base, handler: createApiHandler({ index, hosts, env }) });
  strict = await startServer({ webDir: base, handler: createApiHandler({ index, hosts, env, redactor: createRedactor({ mode: 'strict' }) }) });
});
after(async () => { await srv.close(); await strict.close(); });

function call(s, path, { method = 'GET', body, origin = true } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { host: `127.0.0.1:${s.port}`, cookie: `ari_${s.port}=${s.token}`, 'content-type': 'application/json' };
    if (origin) headers.origin = `http://127.0.0.1:${s.port}`;
    const r = http.request({ host: '127.0.0.1', port: s.port, path, method, headers }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => resolve({ status: res.statusCode, body: b ? JSON.parse(b) : null }));
    });
    r.on('error', reject);
    r.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

test('GET /api/hosts: hosts with their state, and Orca targets with projects as candidates', async () => {
  const r = await call(srv, '/api/hosts');
  assert.equal(r.status, 200);
  assert.equal(r.body.hosts[0].name, 'Lab');
  assert.deepEqual(r.body.candidates, [{ id: 'ssh-1', name: 'GPU', where: 'me@10.0.0.9', projects: 1 }]);
});

test('POST /api/hosts: Origin required, only an offered id, ssh failures come back as a kind', async () => {
  assert.equal((await call(srv, '/api/hosts', { method: 'POST', body: { candidate: 'ssh-1' }, origin: false })).status, 403);
  for (const candidate of ['ssh-2', 'me@10.0.0.9', '-oProxyCommand=x', 42]) {
    assert.equal((await call(srv, '/api/hosts', { method: 'POST', body: { candidate } })).status, 400, String(candidate));
  }
  const r = await call(srv, '/api/hosts', { method: 'POST', body: { candidate: 'ssh-1' } });
  assert.deepEqual(r.body, { ok: false, kind: 'auth', where: 'me@10.0.0.9', cmd: 'ssh me@10.0.0.9' });
  assert.equal((await call(srv, '/api/hosts', { method: 'DELETE' })).status, 405);
});

test('strict: names, addresses and ssh error text are not sent', async () => {
  const r = await call(strict, '/api/hosts');
  assert.deepEqual(r.body.hosts[0], { key: 'k1', name: 'Remote', platform: 'linux', state: { status: 'error', kind: 'auth' } });
  assert.deepEqual(r.body.candidates[0], { id: 'ssh-1', name: 'Remote', projects: 1 });
  const add = await call(strict, '/api/hosts', { method: 'POST', body: { candidate: 'ssh-1' } });
  assert.deepEqual(add.body, { ok: false, kind: 'auth' });
});

test('POST /api/hosts/dismiss: the candidate is not offered again', async () => {
  assert.equal((await call(srv, '/api/hosts/dismiss', { method: 'POST', body: { candidate: 'ssh-1' } })).status, 200);
  assert.deepEqual((await call(srv, '/api/hosts')).body.candidates, []);
});

test('POST /api/hosts { dest }: typed in the app, checked like the CLI; GET suggests aliases and Orca names', async () => {
  for (const dest of ['-oProxyCommand=x', 'a b', '', 'x'.repeat(301), 'h;rm']) {
    assert.equal((await call(srv, '/api/hosts', { method: 'POST', body: { dest } })).status, 400, dest);
  }
  assert.equal((await call(srv, '/api/hosts', { method: 'POST', body: { dest: 'me@10.0.0.9' }, origin: false })).status, 403);
  const r = await call(srv, '/api/hosts', { method: 'POST', body: { dest: 'dev@10.0.0.7:2222' } });
  assert.deepEqual(r.body, { ok: false, kind: 'auth', where: 'dev@10.0.0.7:2222', cmd: 'ssh -p 2222 dev@10.0.0.7' });
  assert.ok((await call(srv, '/api/hosts')).body.suggest.includes('GPU'));
  assert.deepEqual((await call(strict, '/api/hosts')).body.suggest, []);
});
