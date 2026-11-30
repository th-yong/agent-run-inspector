// Adding a remote computer, shared by `ari hosts add` and the app's "Show its logs" button.
import { loadHosts, saveHosts } from './store.js';
import { orcaTargets, parseDest, sshCommand, targetText } from './target.js';
import { privateDir, probe } from './remote.js';
import { socketDirFor } from './index.js';

/** Orca SSH targets with projects that are neither added nor dismissed: what the app offers. */
export function candidates(env = process.env) {
  const doc = loadHosts(env);
  const added = new Set(doc.hosts.map((h) => h.via.orca).filter(Boolean));
  const dismissed = new Set(doc.dismissed);
  return orcaTargets(env).filter((t) => t.projects > 0 && !added.has(t.id) && !dismissed.has(`orca:${t.id}`))
    .map((t) => ({ id: t.id, name: t.label, where: targetText(t), projects: t.projects }));
}

export function dismiss(id, env = process.env) {
  const doc = loadHosts(env);
  if (!doc.dismissed.includes(`orca:${id}`)) doc.dismissed.push(`orca:${id}`);
  saveHosts(doc, env);
}

/**
 * `name`: an Orca target's label or id, a ~/.ssh/config alias or user@host[:port].
 * `orcaOnly`: accept Orca targets only (the app sends ids it was offered, never a destination).
 * @returns {Promise<{ ok: true, name: string, logs: string[], where: string } |
 *   { ok: false, kind: string, where?: string, name?: string, err?: string, same?: string }>}
 */
export async function addHost(name, { env = process.env, orcaOnly = false, onConnect = () => {} } = {}) {
  const n = String(name).toLowerCase();
  const orca = orcaTargets(env).find((t) => t.id === name || (!orcaOnly && t.label.toLowerCase() === n));
  const target = orca ? { dest: orca.dest, ...(orca.user ? { user: orca.user } : {}), ...(orca.port ? { port: orca.port } : {}) } : orcaOnly ? null : parseDest(name);
  if (!target) return { ok: false, kind: 'unknown' };
  const where = targetText(target);
  onConnect(where);
  const p = await probe(target, { env, socketDir: privateDir(socketDirFor(env)) });
  if (!p.ok) return { ok: false, kind: p.kind, where, cmd: sshCommand(target), err: p.err };
  const shown = orca?.label ?? p.name;
  const doc = loadHosts(env); // read again: the probe took a while
  const same = doc.hosts.find((h) => h.key === p.key);
  if (same) return { ok: false, kind: 'same', where, same: same.name };
  if (!p.roots.claude && !p.roots.codex) return { ok: false, kind: 'no-logs', where, name: shown };
  if (!p.rsync) return { ok: false, kind: 'no-rsync', where, name: shown };
  doc.hosts.push({ key: p.key, name: shown, via: orca ? { orca: orca.id } : { ssh: String(name) }, roots: p.roots, platform: p.platform, addedAt: new Date().toISOString() });
  doc.dismissed = doc.dismissed.filter((d) => d !== (orca ? `orca:${orca.id}` : String(name)));
  saveHosts(doc, env);
  return { ok: true, name: shown, where, logs: [p.roots.claude && 'Claude Code', p.roots.codex && 'Codex'].filter(Boolean) };
}
