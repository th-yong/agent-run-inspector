// Codex's own thread names (`session_index.jsonl` next to the sessions folder): short titles the
// Codex app makes or the user sets. Rare; a session without one keeps its first-prompt title.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const cache = new Map(); // file -> { sig, names }

/** thread id -> name, from the index file beside one Codex sessions root (missing file: empty). */
export function threadNames(root) {
  const file = join(dirname(root), 'session_index.jsonl');
  let st;
  try {
    // a fixed name beside the root; only a regular file that really lives there
    if (dirname(realpathSync(file)) !== realpathSync(dirname(root))) return new Map();
    st = statSync(file);
    if (!st.isFile()) return new Map();
  } catch {
    return new Map();
  }
  const sig = `${st.mtimeMs}:${st.size}`;
  const hit = cache.get(file);
  if (hit?.sig === sig) return hit.names;
  const names = new Map();
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    try {
      const r = JSON.parse(l);
      if (typeof r?.id === 'string' && typeof r.thread_name === 'string' && r.thread_name.trim()) names.set(r.id, r.thread_name.trim()); // later lines win (renames)
    } catch { /* blank or cut line */ }
  }
  cache.set(file, { sig, names });
  return names;
}
