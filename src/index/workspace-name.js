import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { orcaDir } from '../hosts/target.js';

let cache;

function readNames(root) {
  const names = new Map();
  try {
    const { activeProfileId } = JSON.parse(readFileSync(join(root, 'orca-profile-index.json'), 'utf8'));
    if (typeof activeProfileId !== 'string' || !/^[\w-]+$/.test(activeProfileId)) return names;
    const file = join(root, 'profiles', activeProfileId, 'profile-state.db');
    const sql = `SELECT json_extract(part_key, '$[0]') AS key, json_extract(payload, '$.displayName') AS name
      FROM profile_state_document_parts WHERE domain = 'worktreeMeta'`;
    const rows = execFileSync(process.env.ARI_SQLITE_BIN || 'sqlite3', ['-readonly', '-json', `${pathToFileURL(file)}?mode=ro`, sql],
      { encoding: 'utf8', timeout: 500, stdio: ['ignore', 'pipe', 'ignore'] });
    for (const { key, name } of JSON.parse(rows || '[]')) {
      const split = typeof key === 'string' ? key.indexOf('::') : -1;
      if (split > 0 && typeof name === 'string' && name.trim()) names.set(key.slice(split + 2), name.trim());
    }
  } catch {
    return names;
  }
  return names;
}

export function workspaceName(cwd) {
  if (!cwd || typeof cwd !== 'string') return undefined;
  const root = orcaDir();
  const now = Date.now();
  if (cache?.root !== root || now >= cache.until) cache = { root, until: now + 10_000, names: readNames(root) };
  return cache.names.get(cwd);
}
