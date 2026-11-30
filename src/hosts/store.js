// Remote computers the user added (ari hosts add): hosts.json next to config.json, 0600.
// Separate from groups.json: a group is the user's own bundle, a host is where the logs came from.
// Connection details (host, user, port) are not kept: they are resolved each time from Orca or
// ~/.ssh/config, so an IP changed in Orca is followed.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { configPath } from '../config.js';

export const hostsPath = (env = process.env) => join(dirname(configPath(env)), 'hosts.json');

/** Where host mirrors live: ~/.cache/agent-run-inspector/hosts (XDG_CACHE_HOME honoured). */
export const cacheRoot = (env = process.env) => join(env.XDG_CACHE_HOME || join(env.HOME || homedir(), '.cache'), 'agent-run-inspector', 'hosts');

const KEY = /^[a-z0-9-]{1,64}$/;
const MAX_NAME = 60;

function clean(doc) {
  const hosts = [];
  for (const h of Array.isArray(doc?.hosts) ? doc.hosts : []) {
    if (!KEY.test(h?.key ?? '') || hosts.some((x) => x.key === h.key)) continue;
    const name = typeof h.name === 'string' ? h.name.trim().slice(0, MAX_NAME) : '';
    const via = typeof h.via?.orca === 'string' ? { orca: h.via.orca } : typeof h.via?.ssh === 'string' ? { ssh: h.via.ssh } : null;
    if (!name || !via) continue;
    const roots = {};
    for (const k of ['claude', 'codex']) if (typeof h.roots?.[k] === 'string' && h.roots[k].startsWith('/')) roots[k] = h.roots[k];
    hosts.push({ key: h.key, name, ...(h.nameSetByUser ? { nameSetByUser: true } : {}), via, roots, ...(typeof h.platform === 'string' ? { platform: h.platform } : {}), ...(typeof h.addedAt === 'string' ? { addedAt: h.addedAt } : {}) });
  }
  const dismissed = Array.isArray(doc?.dismissed) ? doc.dismissed.filter((d) => typeof d === 'string').slice(0, 200) : [];
  return { hosts, dismissed };
}

export function loadHosts(env = process.env) {
  try {
    return clean(JSON.parse(readFileSync(hostsPath(env), 'utf8')));
  } catch {
    return { hosts: [], dismissed: [] }; // missing or broken: no hosts (the file is rewritten on the next change)
  }
}

export function saveHosts(doc, env = process.env) {
  const file = hostsPath(env);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(clean(doc), null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, file);
}

/** A host by key, shown name (case-insensitive) or the Orca label / ssh destination it was added with. */
export function findHost(doc, name) {
  const n = String(name).toLowerCase();
  return doc.hosts.find((h) => h.key === name) ?? doc.hosts.find((h) => h.name.toLowerCase() === n)
    ?? doc.hosts.find((h) => (h.via.ssh ?? '').toLowerCase() === n);
}

/** Index roots for the mirrors: the remote paths under <cache>/<key>/fs, tagged with the host. */
export function hostRoots(doc, env = process.env) {
  const out = { claude: [], codex: [] };
  for (const h of doc.hosts) {
    const fs = join(cacheRoot(env), h.key, 'fs');
    if (h.roots.claude) out.claude.push({ path: join(fs, h.roots.claude, 'projects'), origin: 'host', host: h.key });
    if (h.roots.codex) out.codex.push({ path: join(fs, h.roots.codex, 'sessions'), origin: 'host', host: h.key });
  }
  return out;
}
