// The running set of remote computers: starts a sync per host in hosts.json, adds its mirror
// folders to the index roots, and follows changes to hosts.json (ari hosts add/remove/rename)
// while the inspector runs.
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { cacheRoot, hostRoots, hostsPath, loadHosts } from './store.js';
import { resolveTarget, targetText } from './target.js';
import { privateDir, startSync } from './remote.js';

const CHECK_MS = 5000;
const DEFAULT_SINCE_MIN = 30 * 24 * 60;

export const socketDirFor = (env) => join(dirname(hostsPath(env)), 'ssh');

function sinceMinutes(since) {
  const m = /^(\d+)([hd])$/.exec(since ?? '');
  return m ? Number(m[1]) * (m[2] === 'd' ? 24 * 60 : 60) : DEFAULT_SINCE_MIN;
}

/**
 * @param {{ env?: object, roots: { claude: object[], codex: object[] }, since?: string }} o
 *   `roots` is the index's own object: host roots are added to and removed from its arrays.
 */
export function createHosts({ env = process.env, roots, since }) {
  const cache = cacheRoot(env);
  mkdirSync(cache, { recursive: true, mode: 0o700 }); // before the file store resolves its roots
  const running = new Map(); // key -> { host, target, sync }
  let doc = { hosts: [], dismissed: [] };
  let stamp = null;

  function setRoots() {
    const want = hostRoots(doc, env);
    for (const k of ['claude', 'codex']) {
      for (let i = roots[k].length - 1; i >= 0; i--) if (roots[k][i].host) roots[k].splice(i, 1);
      roots[k].push(...want[k]);
    }
  }

  function apply() {
    doc = loadHosts(env);
    const keys = new Set(doc.hosts.map((h) => h.key));
    for (const [key, r] of running) {
      if (!keys.has(key)) { r.sync?.stop(); running.delete(key); }
    }
    let socketDir = null;
    for (const host of doc.hosts) {
      const had = running.get(host.key);
      if (had) { had.host = host; continue; } // a rename: same sync
      const target = resolveTarget(host, env);
      if (!target) { running.set(host.key, { host, target: null, sync: null }); continue; }
      socketDir ??= privateDir(socketDirFor(env));
      const sync = startSync({ host, target, cache, socketDir, sinceMin: sinceMinutes(since), env });
      running.set(host.key, { host, target, sync });
    }
    setRoots();
    // a mirror whose host was removed (by `ari hosts remove` while this ran, or long ago) goes too;
    // mirrors are copies, so this never loses a log
    let dirs = [];
    try { dirs = readdirSync(cache); } catch { /* none */ }
    for (const d of dirs) if (/^[a-z0-9-]{1,64}$/.test(d) && !keys.has(d)) rmSync(join(cache, d), { recursive: true, force: true });
  }

  function check() {
    let s = null;
    try { const st = statSync(hostsPath(env)); s = `${st.mtimeMs}:${st.size}`; } catch { /* no file */ }
    if (s === stamp) return;
    stamp = s;
    apply();
  }
  check();
  const timer = setInterval(check, CHECK_MS);
  timer.unref?.();

  return {
    cache,
    nameOf: (key) => doc.hosts.find((h) => h.key === key)?.name,
    /** Reads hosts.json now (after the app added one) instead of within CHECK_MS. */
    refresh: check,
    /** For /api/hosts and the list: name, where, and how the sync is doing. */
    list() {
      return doc.hosts.map((h) => {
        const r = running.get(h.key);
        const st = r?.sync?.state() ?? { status: r?.target ? 'starting' : 'error', kind: r?.target ? undefined : 'gone' };
        return { key: h.key, name: h.name, platform: h.platform ?? 'unknown', ...(r?.target ? { where: targetText(r.target) } : {}), state: st };
      });
    },
    async close() {
      clearInterval(timer);
      await Promise.all([...running.values()].map((r) => r.sync?.stop()));
      running.clear();
    },
  };
}
