import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { orcaDir } from '../hosts/target.js';

const sqlite = promisify(execFile);
let cache;

async function readNames(root) {
  const names = new Map();
  try {
    const { activeProfileId } = JSON.parse(await readFile(join(root, 'orca-profile-index.json'), 'utf8'));
    if (typeof activeProfileId !== 'string' || !/^[\w-]+$/.test(activeProfileId)) return names;
    const file = join(root, 'profiles', activeProfileId, 'profile-state.db');
    const sql = `SELECT json_extract(part_key, '$[0]') AS key, json_extract(payload, '$.displayName') AS name
      FROM profile_state_document_parts WHERE domain = 'worktreeMeta'`;
    const { stdout: rows } = await sqlite(process.env.ARI_SQLITE_BIN || 'sqlite3', ['-readonly', '-json', `${pathToFileURL(file)}?mode=ro`, sql],
      { encoding: 'utf8', timeout: 500 });
    for (const { key, name } of JSON.parse(rows || '[]')) {
      const split = typeof key === 'string' ? key.indexOf('::') : -1;
      if (split > 0 && typeof name === 'string' && name.trim()) names.set(key.slice(split + 2), name.trim());
    }
  } catch {
    return names;
  }
  return names;
}

export function refreshWorkspaceNames() {
  const root = orcaDir();
  const now = Date.now();
  if (cache?.root === root && now < cache.until) return cache.ready;
  const entry = { root, until: now + 10_000, names: cache?.root === root ? cache.names : new Map() };
  entry.ready = readNames(root).then((names) => { entry.names = names; });
  cache = entry;
  return entry.ready;
}

export function workspaceName(cwd) {
  if (!cwd || typeof cwd !== 'string') return undefined;
  refreshWorkspaceNames();
  return cache.names.get(cwd);
}
