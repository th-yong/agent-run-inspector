// Talking to a remote computer: one probe when it is added, then a sync loop that mirrors its
// Claude Code and Codex logs into <cache>/<key>/fs/<remote path> with rsync over one shared ssh
// connection. The remote runs only the fixed scripts below (fed on stdin to `sh -s`); remote
// paths reach them as single-quoted words. Nothing is ever written on the remote.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { sshArgs } from './target.js';

const DEFAULT_SSH = 'ssh';
const DEFAULT_RSYNC = 'rsync';
const TICK_MS = 2000;
const BACKOFF_MS = [30_000, 60_000, 300_000];
const RECENT_MIN = 24 * 60; // after the first pass, only files written in the last day (see spec §6)
const MARK = '@@ARI@@';
const LOCK_RETRY_MS = 10_000;
const PRUNE_MS = 60 * 60_000; // copies of files the remote deleted (Claude Code drops old logs) go this often

/** Single-quoted shell word. Remote paths come from the remote's own probe; still quoted. */
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

function run(cmd, args, { input, timeoutMs = 60_000, onChild = () => {} } = {}) {
  return new Promise((done) => {
    let out = ''; let err = ''; let truncated = false;
    let child;
    try {
      child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
      onChild(child);
    } catch (e) {
      done({ code: -1, out, err: String(e.message) });
      return;
    }
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.stdout.on('data', (d) => { if (out.length < 32 << 20) out += d; else truncated = true; });
    child.stderr.on('data', (d) => { if (err.length < 64 << 10) err += d; });
    child.on('error', (e) => { clearTimeout(timer); done({ code: -1, out, err: `${err}${e.code === 'ENOENT' ? `${cmd}: not found` : e.message}` }); });
    child.on('close', (code) => { clearTimeout(timer); onChild(null); done({ code: code ?? -1, out, err, truncated }); });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

/** What went wrong, from ssh/rsync's exit code and stderr: one of the kinds the UI explains. */
export function errorKind({ code, err }) {
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED/.test(err)) return 'host-key-changed';
  if (/Host key verification failed/.test(err)) return 'host-key-unknown';
  if (/Permission denied/.test(err)) return 'auth';
  if (/ControlPath too long/.test(err)) return 'control-path';
  if (/rsync: (command )?not found|rsync: No such file/.test(err) || (code === 127 && /rsync/.test(err))) return 'no-rsync';
  if (/ssh: not found|rsync: not found/.test(err) && code === -1) return 'no-local-tool';
  if (/timed out|Could not resolve|No route to host|Connection refused|Network is unreachable|Connection closed/.test(err)) return 'unreachable';
  return 'failed';
}

const PROBE = `
id=$(cat /etc/machine-id 2>/dev/null || cat /var/lib/dbus/machine-id 2>/dev/null)
[ -n "$id" ] || id=$(ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | sed -n 's/.*"IOPlatformUUID" = "\\(.*\\)".*/\\1/p')
[ -n "$id" ] || id=$(cat /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub 2>/dev/null | head -n 1 | cut -d ' ' -f 2)
name=$(scutil --get ComputerName 2>/dev/null || hostname 2>/dev/null)
command -v rsync >/dev/null 2>&1 && rs=yes || rs=no
printf '${MARK}os=%s\\n${MARK}id=%s\\n${MARK}name=%s\\n${MARK}rsync=%s\\n' "$(uname -s)" "$id" "$name" "$rs"
"\${SHELL:-/bin/sh}" -lc 'printf "${MARK}claude=%s\\n${MARK}codex=%s\\n" "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}" "\${CODEX_HOME:-$HOME/.codex}"' </dev/null 2>/dev/null | grep '^${MARK}'
`;

/** Lines `@@ARI@@k=v` -> { k: v } (login-shell and MOTD noise around them is ignored). */
export function parseMarks(out) {
  const o = {};
  for (const l of out.split('\n')) if (l.startsWith(MARK) && l.includes('=')) {
    const [k, ...v] = l.slice(MARK.length).split('=');
    if (!(k in o)) o[k] = v.join('=').trim();
  }
  return o;
}

const absPath = (p) => (typeof p === 'string' && p.startsWith('/') && !p.includes('\n') && !p.split('/').includes('..') ? p.replace(/\/+$/, '') : undefined);

/**
 * One connection test + facts about the remote. ok: false gives { kind, err }.
 * @returns {Promise<{ ok: true, key: string, name: string, platform: string, rsync: boolean, roots: {claude?: string, codex?: string} } | { ok: false, kind: string, err: string }>}
 */
export async function probe(target, { env = process.env, socketDir, ssh = env.ARI_SSH_BIN || DEFAULT_SSH } = {}) {
  const r = await run(ssh, [...sshArgs(target, { socketDir, env }), '--', target.dest, 'sh -s'], { input: PROBE, timeoutMs: 30_000 });
  if (r.code !== 0) return { ok: false, kind: errorKind(r), err: r.err.trim().split('\n').slice(-3).join('\n') };
  const m = parseMarks(r.out);
  if (!m.id) return { ok: false, kind: 'failed', err: 'no machine id' };
  const dirs = {};
  for (const k of ['claude', 'codex']) { const p = absPath(m[k]); if (p) dirs[k] = p; }
  // which log folders really exist there
  // which log folders really exist there, by their physical path (a symlinked ~/.claude would otherwise
  // reach the mirror as a link)
  const check = Object.entries(dirs).map(([k, p]) => `(cd ${q(`${p}/${k === 'claude' ? 'projects' : 'sessions'}`)} 2>/dev/null && cd .. && printf '${MARK}${k}=%s\\n' "$(pwd -P)")`).join('\n');
  const roots = {};
  if (check) {
    const c = await run(ssh, [...sshArgs(target, { socketDir, env }), '--', target.dest, 'sh -s'], { input: `${check}\ntrue\n`, timeoutMs: 30_000 });
    const has = parseMarks(c.out);
    for (const k of Object.keys(dirs)) { const p = absPath(has[k]); if (p) roots[k] = p; }
  }
  return {
    ok: true,
    key: createHash('sha256').update(m.id).digest('hex').slice(0, 16), // the machine id itself stays on the remote
    name: (m.name || target.dest).slice(0, 60),
    platform: /darwin/i.test(m.os) ? 'darwin' : /linux/i.test(m.os) ? 'linux' : (m.os || 'unknown').toLowerCase(),
    rsync: m.rsync === 'yes',
    roots,
  };
}

/** The remote `find` for one pass: log files under each root changed in the last `minutes` (null: all), as absolute paths. */
export function listScript(roots, minutes) {
  const age = minutes ? ` -mmin -${minutes}` : '';
  const parts = [];
  // a folder that cannot be listed prints fail=1; `end` comes last, so a cut or failed listing is never
  // mistaken for "these files are gone" (prune)
  if (roots.claude) parts.push(`(cd ${q(`${roots.claude}/projects`)} && find "$PWD" -type f \\( -name '*.jsonl' -o -name '*.meta.json' \\)${age}) || echo ${MARK}fail=1`);
  if (roots.codex) {
    parts.push(`(cd ${q(`${roots.codex}/sessions`)} && find "$PWD" -type f -name '*.jsonl'${age}) || echo ${MARK}fail=1`);
    parts.push(`[ -f ${q(`${roots.codex}/session_index.jsonl`)} ] && echo ${q(`${roots.codex}/session_index.jsonl`)}`);
  }
  return `${parts.join('\n')}\necho ${MARK}end=1\n${LOAD_SCRIPT}true\n`;
}

// The remote's load average, cores and memory in use, read in the same pass (Linux /proc, macOS sysctl).
const LOAD_SCRIPT = `if [ -r /proc/loadavg ]; then
  printf '${MARK}load=%s\\n${MARK}cores=%s\\n' "$(cut -d ' ' -f 1-3 /proc/loadavg)" "$(nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo)"
  awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END{if(t) printf "${MARK}mem=%.3f\\n", 1-a/t}' /proc/meminfo
else
  printf '${MARK}load=%s\\n${MARK}cores=%s\\n' "$(sysctl -n vm.loadavg 2>/dev/null | tr -d '{}')" "$(sysctl -n hw.ncpu 2>/dev/null)"
fi
`;

/** { load: [1, 5, 15], cores, mem? } from a pass's output, or null. */
export function parseLoad(out) {
  const m = parseMarks(out);
  const load = String(m.load ?? '').trim().split(/\s+/).map(Number);
  const cores = Number(m.cores);
  if (load.length < 3 || !load.every(Number.isFinite) || !(cores > 0)) return null;
  const mem = Number(m.mem);
  return { load: load.slice(0, 3), cores, ...(Number.isFinite(mem) && mem >= 0 && mem <= 1 ? { mem } : {}) };
}

/** Minutes a pass looks back: a day, or since the last good pass plus 10 minutes, at most `sinceMin`. */
export const lookBack = (sinceMin, lastOk, now = Date.now()) => Math.min(sinceMin, Math.max(RECENT_MIN, Math.ceil((now - lastOk) / 60_000) + 10));

/** rsync's -e is split on spaces by rsync itself, so no argument may hold one. */
function rshCommand(ssh, args) {
  const all = [ssh, ...args];
  if (all.some((a) => /[\s'"\\]/.test(a))) return null;
  return all.join(' ');
}

// One process syncs a host; another (the service and an ad hoc `ari`) only reads the mirror.
function takeLock(dir) {
  const file = join(dir, 'sync.pid');
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(file, 'wx', 0o600);
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => { try { if (readFileSync(file, 'utf8') === String(process.pid)) rmSync(file); } catch { /* gone */ } };
    } catch (e) {
      if (e.code !== 'EEXIST') return null;
      let pid = NaN;
      try { pid = Number(readFileSync(file, 'utf8')); } catch { continue; } // removed meanwhile: try again
      let alive = false;
      try { process.kill(pid, 0); alive = pid !== process.pid; } catch (k) { alive = k.code === 'EPERM'; }
      if (alive) return null;
      try { rmSync(file); } catch { /* raced */ }
    }
  }
  return null;
}

/** Deletes mirrored log files whose remote file is gone. `keep`: the remote's absolute paths. Returns the count. */
export function prune(fsDir, keep) {
  let n = 0;
  const walk = (d) => {
    let list = [];
    try { list = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && /\.(jsonl|meta\.json)$/.test(e.name) && !keep.has(`/${relative(fsDir, p).split(sep).join('/')}`)) {
        try { rmSync(p); n++; } catch { /* gone */ }
      }
    }
  };
  walk(fsDir);
  return n;
}

/** A 0700 folder that is ours (sockets go here). */
export function privateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = statSync(dir);
  if (st.uid !== process.getuid?.()) throw new Error(`not owned by this user: ${dir}`);
  if ((st.mode & 0o077) !== 0) chmodSync(dir, 0o700);
  return dir;
}

/**
 * Keeps one host's mirror fresh until stop(). The next pass starts when the last one ended.
 * @param {{ host: object, target: object, cache: string, socketDir: string, sinceMin: number,
 *   env?: object, onState?: (s: object) => void }} o
 */
export function startSync({ host, target, cache, socketDir, sinceMin, env = process.env, onState = () => {} }) {
  const ssh = env.ARI_SSH_BIN || DEFAULT_SSH;
  const rsync = env.ARI_RSYNC_BIN || DEFAULT_RSYNC;
  const dir = join(cache, host.key);
  mkdirSync(join(dir, 'fs'), { recursive: true, mode: 0o700 });
  const args = sshArgs(target, { socketDir, env });
  const rsh = rshCommand(ssh, args);
  let state = { status: 'starting' };
  const set = (s) => { state = { ...s, at: Date.now() }; onState(state); };
  let timer = null; let stopped = false; let fails = 0; let first = true; let prunedAt = 0; let load = null; let lastOk = 0;
  let child = null;
  const track = (c) => { child = c; };
  let release = null;
  if (!rsh) {
    set({ status: 'error', kind: 'failed', err: 'ssh arguments hold a space' });
    return { stop: async () => {}, state: () => state };
  }

  // Another inspector process (the service, an ad hoc `ari`) may keep this mirror: read it, and
  // take over when that process ends.
  function claim() {
    timer = null;
    if (stopped) return;
    release = takeLock(dir);
    if (release) { pass(); return; }
    set({ status: 'reader' });
    timer = setTimeout(claim, LOCK_RETRY_MS);
    timer.unref?.();
  }

  async function pass() {
    timer = null;
    if (stopped) return;
    if (Date.now() - prunedAt > PRUNE_MS) {
      const all = await run(ssh, [...args, '--', target.dest, 'sh -s'], { input: listScript(host.roots, null), onChild: track });
      if (stopped) return;
      const m = parseMarks(all.out);
      if (all.code === 0 && !all.truncated && m.end === '1' && !m.fail) { prune(join(dir, 'fs'), new Set(all.out.split('\n').filter((l) => l.startsWith('/')))); prunedAt = Date.now(); }
    }
    // after a gap (asleep over a weekend, offline), look back to the last good pass, not just a day
    const minutes = first ? sinceMin : lookBack(sinceMin, lastOk);
    const list = await run(ssh, [...args, '--', target.dest, 'sh -s'], { input: listScript(host.roots, minutes), onChild: track });
    let r = list;
    if (list.code === 0) {
      load = parseLoad(list.out) ?? load;
      const files = list.out.split('\n').filter((l) => l.startsWith('/') && !l.split('/').includes('..'));
      r = files.length
        // -rt: files and times only, never links (a link in the listing would point at this computer)
        ? await run(rsync, ['-rt', '--files-from=-', '-e', rsh, `${target.dest.includes(':') ? `[${target.dest}]` : target.dest}:/`, `${join(dir, 'fs')}/`], { input: `${files.join('\n')}\n`, timeoutMs: 30 * 60_000, onChild: track })
        : { code: 0, out: '', err: '' };
    }
    if (stopped) return;
    // rsync 23/24: some files could not be read or vanished meanwhile; the rest is copied, carry on
    if (r.code === 0 || (r !== list && (r.code === 23 || r.code === 24))) {
      first = false; fails = 0; lastOk = Date.now();
      set({ status: 'ok', lastSync: Date.now(), ...(load ? { load } : {}) });
      timer = setTimeout(pass, TICK_MS);
    } else {
      const kind = errorKind(r);
      set({ status: 'error', kind, err: r.err.trim().split('\n').slice(-2).join('\n'), lastSync: state.lastSync });
      timer = setTimeout(pass, BACKOFF_MS[Math.min(fails++, BACKOFF_MS.length - 1)]);
    }
    timer.unref?.();
  }
  timer = setTimeout(claim, 0);
  timer.unref?.();

  return {
    state: () => state,
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      child?.kill('SIGTERM'); // an rsync must not write after `ari hosts remove` deleted the folder
      if (!release) return;
      release();
      await run(ssh, [...args, '-O', 'exit', '--', target.dest], { timeoutMs: 5000 });
    },
  };
}
