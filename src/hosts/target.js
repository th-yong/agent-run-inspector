// Turning a host into an ssh command line. Every value that reaches ssh is checked here, whether
// it came from the command line, Orca's data file or the remote itself; ssh always runs from an
// argument array (no shell on this side) and the destination always follows "--".
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const NAME = /^[A-Za-z0-9._%\[\]:-]+$/; // host names, IPs (v6 too) and ssh config aliases
const USER = /^[A-Za-z0-9._-]+$/;

const okName = (s) => typeof s === 'string' && s.length <= 255 && NAME.test(s) && !s.startsWith('-');
const okUser = (s) => typeof s === 'string' && s.length <= 64 && USER.test(s) && !s.startsWith('-');
const okPort = (p) => Number.isInteger(p) && p >= 1 && p <= 65535;

/**
 * `alias`, `host`, `user@host` or `user@host:port` -> { dest, user?, port? }, or null.
 * The alias form is what ~/.ssh/config knows; ssh resolves it.
 */
export function parseDest(s) {
  const m = /^(?:([^@\s]+)@)?([^@\s:]+|\[[0-9A-Fa-f:.]+\])(?::(\d{1,5}))?$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const [, user, host, port] = m;
  if (!okName(host) || (user !== undefined && !okUser(user))) return null;
  const p = port === undefined ? undefined : Number(port);
  if (p !== undefined && !okPort(p)) return null;
  return { dest: host.replace(/^\[|\]$/g, ''), ...(user ? { user } : {}), ...(p ? { port: p } : {}) };
}

export const orcaDir = (env = process.env) => env.ARI_ORCA_DIR || join(env.HOME || homedir(), 'Library', 'Application Support', 'orca');

/**
 * Orca's SSH targets, read-only from profiles/<p>/orca-data.json (not a public format: anything
 * unexpected gives an empty list). `projects` = how many Orca projects use the target.
 * @returns {{ id: string, label: string, dest: string, user?: string, port?: number, projects: number }[]}
 */
const orcaCache = new Map(); // file -> { sig, data } (the app asks every 10 s)
function readOrca(file) {
  const st = statSync(file);
  const sig = `${st.mtimeMs}:${st.size}`;
  const hit = orcaCache.get(file);
  if (hit?.sig === sig) return hit.data;
  const data = JSON.parse(readFileSync(file, 'utf8'));
  orcaCache.set(file, { sig, data });
  return data;
}

export function orcaTargets(env = process.env) {
  const out = new Map();
  let profiles = [];
  try {
    profiles = readdirSync(join(orcaDir(env), 'profiles'));
  } catch {
    return [];
  }
  for (const p of profiles) {
    let data;
    try {
      data = readOrca(join(orcaDir(env), 'profiles', p, 'orca-data.json'));
    } catch {
      continue;
    }
    const uses = new Map();
    for (const r of [...(Array.isArray(data?.projectHostSetups) ? data.projectHostSetups : []), ...(Array.isArray(data?.repos) ? data.repos : [])]) {
      if (typeof r?.connectionId === 'string' && typeof r.path === 'string') {
        if (!uses.has(r.connectionId)) uses.set(r.connectionId, new Set());
        uses.get(r.connectionId).add(r.path);
      }
    }
    for (const t of Array.isArray(data?.sshTargets) ? data.sshTargets : []) {
      if (typeof t?.id !== 'string' || out.has(t.id)) continue;
      // a target from ~/.ssh/config is reached by its alias, so the user's config (keys, jumps) applies
      const viaAlias = t.source !== 'manual' && okName(t.configHost);
      const dest = viaAlias ? t.configHost : t.host;
      if (!okName(dest)) continue;
      const user = !viaAlias && okUser(t.username) ? t.username : undefined;
      const port = !viaAlias && okPort(t.port) && t.port !== 22 ? t.port : undefined;
      const label = typeof t.label === 'string' && t.label.trim() ? t.label.trim().slice(0, 60) : dest;
      out.set(t.id, { id: t.id, label, dest, ...(user ? { user } : {}), ...(port ? { port } : {}), projects: uses.get(t.id)?.size ?? 0 });
    }
  }
  return [...out.values()];
}

/** Host aliases from ~/.ssh/config (no wildcards, no Include): suggestions for the app's add field. */
export function sshAliases(env = process.env) {
  let text = '';
  try { text = readFileSync(join(env.HOME || homedir(), '.ssh', 'config'), 'utf8'); } catch { return []; }
  const out = new Set();
  for (const line of text.split('\n')) {
    const m = /^\s*Host\s+(.+)$/i.exec(line);
    if (m) for (const h of m[1].trim().split(/\s+/)) if (okName(h) && !/[*?!]/.test(h)) out.add(h);
  }
  return [...out].slice(0, 100);
}

/** The ssh destination of a stored host now, or null (Orca target gone, bad value). */
export function resolveTarget(host, env = process.env) {
  if (host.via.ssh) return parseDest(host.via.ssh);
  const t = orcaTargets(env).find((x) => x.id === host.via.orca);
  return t ? { dest: t.dest, ...(t.user ? { user: t.user } : {}), ...(t.port ? { port: t.port } : {}) } : null;
}

/** The command a person types to connect once (to confirm a fingerprint): `ssh -p 2222 user@host`. */
export const sshCommand = (t) => `ssh ${t.port ? `-p ${t.port} ` : ''}${t.user ? `${t.user}@` : ''}${t.dest}`;

/** `user@host:port` for tooltips and `ari hosts`. */
export const targetText = (t) => `${t.user ? `${t.user}@` : ''}${t.dest}${t.port ? `:${t.port}` : ''}`;

/**
 * Shared connection socket. A short fixed path (macOS limits socket paths to 104 bytes; %C alone
 * is 40), under the 0700 config folder rather than world-writable /tmp.
 */
export function controlPath(dir, target) {
  return join(dir, createHash('sha256').update(targetText(target)).digest('hex').slice(0, 8));
}

/**
 * ssh's arguments before the remote command. BatchMode: never ask (no password, no host-key
 * prompt), fail instead. ARI_SSH_CONFIG passes `-F` (tests and the lab only).
 */
export function sshArgs(target, { socketDir, env = process.env } = {}) {
  return [
    ...(env.ARI_SSH_CONFIG ? ['-F', env.ARI_SSH_CONFIG] : []),
    '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15',
    ...(socketDir ? ['-o', 'ControlMaster=auto', '-o', `ControlPath=${controlPath(socketDir, target)}`, '-o', 'ControlPersist=60'] : []),
    ...(target.port ? ['-p', String(target.port)] : []),
    ...(target.user ? ['-l', target.user] : []),
  ];
}
