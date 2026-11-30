import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { controlPath, orcaTargets, parseDest, sshArgs } from '../src/hosts/target.js';
import { errorKind, listScript, parseMarks, probe } from '../src/hosts/remote.js';
import { hostRoots, loadHosts, saveHosts } from '../src/hosts/store.js';
import { createIndex } from '../src/index/index.js';

test('parseDest: aliases, user@host:port and IPv6; anything that could become an ssh option is refused', () => {
  assert.deepEqual(parseDest('main-pc'), { dest: 'main-pc' });
  assert.deepEqual(parseDest('dev@10.0.0.2:2222'), { dest: '10.0.0.2', user: 'dev', port: 2222 });
  assert.deepEqual(parseDest('[fe80::1]:22'), { dest: 'fe80::1', port: 22 });
  for (const bad of ['-oProxyCommand=x', 'a b', 'u@-x', '-l@host', 'host:0', 'host:70000', "h';x", '', 'a@b@c']) {
    assert.equal(parseDest(bad), null, bad);
  }
});

test('sshArgs: never prompts, short socket path, port and user as separate arguments', () => {
  const a = sshArgs({ dest: 'h', user: 'u', port: 2222 }, { socketDir: '/s', env: {} });
  assert.ok(a.includes('BatchMode=yes'));
  assert.deepEqual(a.slice(-4), ['-p', '2222', '-l', 'u']);
  const cp = a.find((x) => x.startsWith('ControlPath='));
  assert.match(cp, /^ControlPath=\/s\/[0-9a-f]{8}$/);
  assert.equal(controlPath('/s', { dest: 'h' }), controlPath('/s', { dest: 'h' }));
  assert.deepEqual(sshArgs({ dest: 'h' }, { env: { ARI_SSH_CONFIG: '/lab' } }).slice(0, 2), ['-F', '/lab']);
});

test('errorKind: the ssh failures the UI explains', () => {
  assert.equal(errorKind({ code: 255, err: '@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\nHost key verification failed.' }), 'host-key-changed');
  assert.equal(errorKind({ code: 255, err: 'Host key verification failed.' }), 'host-key-unknown');
  assert.equal(errorKind({ code: 255, err: 'dev@h: Permission denied (publickey,password).' }), 'auth');
  assert.equal(errorKind({ code: 127, err: 'bash: line 1: rsync: command not found\nrsync(1): error: unexpected end of file' }), 'no-rsync');
  assert.equal(errorKind({ code: 255, err: 'ssh: connect to host h port 22: Operation timed out' }), 'unreachable');
  assert.equal(errorKind({ code: 1, err: 'something else' }), 'failed');
});

test('parseMarks: only marked lines count; login-shell noise and repeated keys are ignored', () => {
  const m = parseMarks('Welcome!\n@@ARI@@id=abc\nnoise=1\n@@ARI@@claude=/home/u/.claude\n@@ARI@@id=second\n@@ARI@@x=a=b\n');
  assert.deepEqual(m, { id: 'abc', claude: '/home/u/.claude', x: 'a=b' });
});

test('listScript: remote paths are single-quoted words', () => {
  const s = listScript({ claude: "/home/o'brien/.claude", codex: '/home/u/$(rm -rf ~)' }, 60);
  assert.ok(s.includes(`'/home/o'\\''brien/.claude/projects'`));
  assert.ok(s.includes(`'/home/u/$(rm -rf ~)/sessions'`));
  const unquoted = listScript({ codex: '/home/u/$(rm -rf ~)' }, 60).replace(/'[^']*'/g, '');
  assert.ok(!unquoted.includes('rm -rf'));
});

test('orcaTargets: only well-formed targets, config aliases kept as aliases, project counts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ari-orca-'));
  mkdirSync(join(dir, 'profiles', 'p1'), { recursive: true });
  writeFileSync(join(dir, 'profiles', 'p1', 'orca-data.json'), JSON.stringify({
    sshTargets: [
      { id: 'ssh-1', label: 'GPU', host: '10.0.0.9', port: 2200, username: 'me', source: 'manual' },
      { id: 'ssh-2', label: 'github.com', configHost: 'github.com', host: 'github.com', port: 22, source: 'ssh-config' },
      { id: 'ssh-3', label: 'evil', host: '-oProxyCommand=x', source: 'manual' },
    ],
    projectHostSetups: [{ connectionId: 'ssh-1', path: '/a' }, { connectionId: 'ssh-1', path: '/b' }],
    repos: [{ connectionId: 'ssh-1', path: '/a' }],
  }));
  const t = orcaTargets({ ARI_ORCA_DIR: dir });
  assert.deepEqual(t, [
    { id: 'ssh-1', label: 'GPU', dest: '10.0.0.9', user: 'me', port: 2200, projects: 2 },
    { id: 'ssh-2', label: 'github.com', dest: 'github.com', projects: 0 },
  ]);
  assert.deepEqual(orcaTargets({ ARI_ORCA_DIR: join(dir, 'missing') }), []);
});

test('hosts.json: round trip drops bad entries; mirror roots sit under the cache by remote path', () => {
  const base = mkdtempSync(join(tmpdir(), 'ari-hosts-'));
  const env = { XDG_CONFIG_HOME: join(base, 'c'), XDG_CACHE_HOME: join(base, 'k') };
  saveHosts({ hosts: [
    { key: 'abc123', name: 'Lab', via: { ssh: 'lab' }, roots: { claude: '/home/d/.claude', codex: 'relative' } },
    { key: 'BAD KEY', name: 'x', via: { ssh: 'x' }, roots: {} },
  ] }, env);
  const doc = loadHosts(env);
  assert.equal(doc.hosts.length, 1);
  assert.deepEqual(doc.hosts[0].roots, { claude: '/home/d/.claude' });
  const r = hostRoots(doc, env);
  assert.deepEqual(r.claude, [{ path: join(base, 'k', 'agent-run-inspector', 'hosts', 'abc123', 'fs', 'home/d/.claude', 'projects'), origin: 'host', host: 'abc123' }]);
  assert.deepEqual(r.codex, []);
});

test('index: a host root tags its sessions and does not put folder marks on local ones', () => {
  const base = mkdtempSync(join(tmpdir(), 'ari-hostidx-'));
  const mk = (dir, id) => {
    mkdirSync(join(dir, '-p'), { recursive: true });
    writeFileSync(join(dir, '-p', `${id}.jsonl`), `${JSON.stringify({ type: 'user', sessionId: id, cwd: '/p', timestamp: '2026-01-01T00:00:00.000Z', message: { role: 'user', content: 'go' } })}\n`);
  };
  const local = join(base, 'local'); const mirror = join(base, 'cache', 'k1', 'fs', 'projects');
  mk(local, '00000000-0000-4000-8000-00000000l0c1'); mk(mirror, '00000000-0000-4000-8000-00000000r3m1');
  const roots = { claude: [{ path: local }], codex: [] };
  const idx = createIndex({ roots, extraRoots: [join(base, 'cache')] });
  roots.claude.push({ path: mirror, host: 'k1' }); // added after start, as createHosts does
  const by = Object.fromEntries(idx.list().map((s) => [s.id.slice(-4), s]));
  assert.equal(by.l0c1.host, undefined);
  assert.equal(by.l0c1.origin, undefined);
  assert.equal(by.r3m1.host, 'k1');
});

test('probe: a fake ssh answers the probe script; the machine id is hashed, roots kept only when present', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ari-fakessh-'));
  const fake = join(dir, 'ssh');
  // first call: the probe; second: the folder check (only Claude Code exists)
  writeFileSync(fake, `#!/bin/sh
cat >/dev/null
if [ -f ${dir}/called ]; then echo '@@ARI@@claude=/home/u/.claude'; exit 0; fi
touch ${dir}/called
printf 'motd line\\n@@ARI@@os=Linux\\n@@ARI@@id=m-123\\n@@ARI@@name=gpu-box\\n@@ARI@@rsync=yes\\n@@ARI@@claude=/home/u/.claude\\n@@ARI@@codex=/home/u/.codex\\n'
`);
  chmodSync(fake, 0o755);
  const p = await probe({ dest: 'h' }, { env: {}, ssh: fake });
  assert.equal(p.ok, true);
  assert.match(p.key, /^[0-9a-f]{16}$/);
  assert.notEqual(p.key, 'm-123');
  assert.deepEqual({ name: p.name, platform: p.platform, rsync: p.rsync, roots: p.roots }, { name: 'gpu-box', platform: 'linux', rsync: true, roots: { claude: '/home/u/.claude' } });
  writeFileSync(fake, "#!/bin/sh\ncat >/dev/null\necho 'Host key verification failed.' >&2\nexit 255\n");
  assert.deepEqual(await probe({ dest: 'h' }, { env: {}, ssh: fake }), { ok: false, kind: 'host-key-unknown', err: 'Host key verification failed.' });
});

test('prune: copies of remote files that are gone are deleted; others and non-log files stay', async () => {
  const { prune } = await import('../src/hosts/remote.js');
  const fs = mkdtempSync(join(tmpdir(), 'ari-prune-'));
  mkdirSync(join(fs, 'home', 'u', 'p'), { recursive: true });
  for (const f of ['keep.jsonl', 'gone.jsonl', 'gone.meta.json', 'note.txt']) writeFileSync(join(fs, 'home', 'u', 'p', f), 'x');
  assert.equal(prune(fs, new Set(['/home/u/p/keep.jsonl'])), 2);
  const { readdirSync } = await import('node:fs');
  assert.deepEqual(readdirSync(join(fs, 'home', 'u', 'p')).sort(), ['keep.jsonl', 'note.txt']);
  assert.ok(!listScript({ claude: '/c' }, null).includes('-mmin'));
  const s = listScript({ claude: '/c', codex: '/x' }, 5);
  assert.ok(s.indexOf('end=1') > s.lastIndexOf('find'), 'end comes after every find');
  assert.equal((s.match(/fail=1/g) ?? []).length, 2);
});

test('parseLoad: Linux and macOS forms; junk is null', async () => {
  const { parseLoad } = await import('../src/hosts/remote.js');
  assert.deepEqual(parseLoad('@@ARI@@load=0.63 0.52 0.67\n@@ARI@@cores=14\n@@ARI@@mem=0.226\n'), { load: [0.63, 0.52, 0.67], cores: 14, mem: 0.226 });
  assert.deepEqual(parseLoad('@@ARI@@load= 1.92 2.11 2.03 \n@@ARI@@cores=10\n'), { load: [1.92, 2.11, 2.03], cores: 10 });
  assert.equal(parseLoad('@@ARI@@load=x\n@@ARI@@cores=4\n'), null);
  assert.equal(parseLoad(''), null);
});

test('lookBack: a day normally; after a longer gap, back to the last good pass; never past --since', async () => {
  const { lookBack } = await import('../src/hosts/remote.js');
  const now = 1e12; const H = 3600e3;
  assert.equal(lookBack(43200, now - 2000, now), 1440);
  assert.equal(lookBack(43200, now - 72 * H, now), 72 * 60 + 10);
  assert.equal(lookBack(2880, now - 72 * H, now), 2880);
});
