// Session index: scan the roots, keep cheap summaries, parse a session fully only when it is opened.
import { createFileStore } from '../files.js';
import { scanRoots, readEnds } from './scan.js';
import { loadPrices, applyCosts, reportedUsdOf } from '../cost.js';
import { computeTotals } from '../model/totals.js';
import { applyRoles } from '../model/roles.js';
import { botNameFor, openEntry, quickSummary, RUNNING_MS } from './summary.js';
import { threadNames } from '../adapters/codex/names.js';
import { workspaceName } from './workspace-name.js';

// Home opens running sessions, up to 8 from earlier today and requester sessions for reply lookups.
// Team may add at most 8 more, only within the remaining budget (reserving 2 slots for detail views).
// api.js shares this limit: Team must not push a fitting Work set past the LRU capacity on every poll.
export const MAX_OPEN = 32;
// view()'s projections kept at most (in use order): past it the least recently used is dropped, costing one parse.
export const MAX_VIEWS = 200;
// A running session changes with every line it writes, and a big one (100 MB, dozens of agents) takes
// seconds to parse: it is parsed again no sooner than REPARSE_MS (Home polls every 3 s), or PARSE_SHARE times
// its last parse, so re-parsing one session never takes more than a quarter of the CPU. pending() says when.
export const REPARSE_MS = 3000;
const PARSE_SHARE = 4;
/** How long a running session's last parse is served after its files change (0: never). */
export const reparseWait = (reparseMs, parseMs) => reparseMs && Math.max(reparseMs, PARSE_SHARE * parseMs);

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

// A cached summary also goes stale when its bot is renamed (bot.json changes, the session files do not).
const sameBotName = (e, s) => !s.bot || s.botName === botNameFor(e, s.bot, s.cwd);
// A run's full parse says "running" by the clock too: a parse made before its run went quiet for RUNNING_MS is parsed
// once more after that, with no file change to tell us (once: a bot waiting on its workers stays running).
const outrun = (e, summary, at, t) => summary.status === 'running' && at < e.lastWrite + RUNNING_MS && t >= e.lastWrite + RUNNING_MS;
const signature = (e) => [e.main.mtimeMs, e.main.size, ...(e.subs ?? e.children).map((c) => `${c.fileId}:${c.mtimeMs}:${c.size}`)].join('|');

/**
 * @param {{ roots: { claude?: {path:string}[], codex?: {path:string}[] }, source?: string,
 *   since?: string|number, watcherNamePatterns?: string[], now?: () => number }} opts
 */
export function createIndex({ roots, extraRoots = [], hostName = () => undefined, source = 'all', since, watcherNamePatterns = [], now = Date.now, pricer = loadPrices(), reparseMs = REPARSE_MS, maxViews = MAX_VIEWS }) {
  // extraRoots: folders whose sub-roots come and go (the host mirror cache); files under them are readable
  const store = createFileStore([...(roots.claude ?? []), ...(roots.codex ?? [])].filter((r) => !r.host).map((r) => r.path).concat(extraRoots));
  const headCache = new Map();
  const quick = new Map(); // session id -> { sig, summary }
  const opened = new Map(); // session id -> { sig, value } in use order
  const views = new Map(); // session id -> { sig, at, n, value } in use order: view()'s projection of parse number n, kept outside open()'s LRU (of the spans, only its Orca workers')
  let parses = 0;
  let entries = new Map();

  // Codex's own thread name beats the first-prompt title; it is a title, not a message body.
  // one look at each Codex index file per list(), not one per session
  const codexNames = () => (roots.codex ?? []).map((r) => threadNames(r.path));
  function named(summary, names = summary.source === 'codex' ? codexNames() : []) {
    if (summary.host) summary = { ...summary, hostName: hostName(summary.host) ?? summary.host }; // renames apply at once
    if (summary.worker) {
      const { worker, ...rest } = summary;
      const name = !summary.host && workspaceName(worker.cwd ?? summary.cwd);
      return { ...rest, title: name || worker.title, promptTitle: true };
    }
    if (summary.source !== 'codex') return summary;
    const id = summary.id.slice(3); // cx:<thread>
    for (const m of names) {
      const name = m.get(id);
      if (name) {
        const { promptTitle, ...rest } = summary;
        return { ...rest, title: name };
      }
    }
    return summary;
  }
  const withName = (v) => { const s = named(v.summary); return s === v.summary ? v : { ...v, summary: s }; };

  function list() {
    const found = scanRoots({ roots, source, since, now: now(), store, headCache });
    entries = new Map(found.map((e) => [e.id, e]));
    for (const id of views.keys()) if (!entries.has(id)) views.delete(id); // a session gone from the list: its view too
    const names = codexNames();
    return found.map((e) => {
      const sig = signature(e);
      const hit = quick.get(e.id);
      const t = now();
      // A running summary goes stale by the clock alone, with no file change to tell us.
      if (hit && hit.sig === sig && sameBotName(e, hit.summary) && (hit.summary.status !== 'running' || t - e.lastWrite < RUNNING_MS)) return named(hit.summary, names);
      const summary = quickSummary(e, store, t);
      quick.set(e.id, { sig, summary });
      return named(summary, names);
    });
  }

  /** Full parse, cached until a file of the session changes. */
  function open(id) {
    const entry = entries.get(id);
    if (!entry) throw fail('ARI_UNKNOWN_SESSION', 'Unknown session');
    const sig = signature(entry);
    const hit = opened.get(id);
    if (hit && (hit.sig === sig || now() - hit.at < hit.wait) && sameBotName(entry, hit.value.summary) && !outrun(entry, hit.value.summary, hit.at, now())) {
      opened.delete(id);
      opened.set(id, hit);
      return withName(hit.value);
    }
    const t0 = Date.now(); // the real clock: `now` may be a test's fixed time
    const value = openEntry(entry, store, now());
    applyRoles(value.spans, watcherNamePatterns);
    applyCosts(value.spans, pricer);
    // Claude Code's own cost-state (last one in the file's tail) wins for the session total.
    // ...unless teammates' files are part of the run: the lead's cost-state does not count them.
    value.reportedUsd = entry.source === 'claude-code' && !entry.subs.some((s) => s.mate)
      ? reportedUsdOf(readEnds(store, entry.main.fileId, entry.main.size).tail.findLast((r) => r.type === 'cost-state'))
      : null;
    const { usd, basis, partial } = computeTotals(value.spans, { reportedUsd: value.reportedUsd }).total ?? {};
    Object.assign(value.summary.totals, { usd: usd ?? null, basis: basis ?? 'unknown', partial: partial ?? false });
    opened.delete(id);
    opened.set(id, { sig, value, n: ++parses, at: now(), wait: reparseWait(reparseMs, Date.now() - t0) });
    while (opened.size > MAX_OPEN) opened.delete(opened.keys().next().value);
    return withName(value);
  }

  /**
   * project(open(id)) without opening: kept per session until a file of it changes (the signature of the parse it
   * came from), so a poll that uses more sessions than MAX_OPEN parses only the ones that changed. `project` gets
   * the parse before names are applied and must not read its summary; one `project` per index.
   */
  function view(id, project) {
    const entry = entries.get(id);
    if (!entry) throw fail('ARI_UNKNOWN_SESSION', 'Unknown session');
    let hit = views.get(id);
    if (!hit || hit.sig !== signature(entry) || !sameBotName(entry, hit.value.summary) || outrun(entry, hit.value.summary, hit.at, now())) {
      open(id);
      const o = opened.get(id); // the parse open() returned: maybe older than the files (reparseWait), keyed by its own sig
      const same = hit?.n === o.n ? hit.value : project(o.value);
      hit = { sig: o.sig, at: o.at, n: o.n, value: { ...same, summary: o.value.summary } };
    }
    views.delete(id);
    views.set(id, hit);
    while (views.size > maxViews) views.delete(views.keys().next().value);
    return withName(hit.value);
  }

  /** ms until open(id) parses the session's newer files (0: what open() returns is current). */
  function pending(id) {
    const entry = entries.get(id);
    const hit = opened.get(id);
    if (!entry || !hit || hit.sig === signature(entry)) return 0;
    return Math.max(1, hit.at + hit.wait - now());
  }

  function localIds() {
    const ids = new Set();
    for (const entry of entries.values()) if (!entry.host) {
      ids.add(entry.id);
      for (const sub of entry.subs ?? []) if (sub.workerId) ids.add(sub.workerId);
    }
    return ids;
  }

  return { list, open, view, pending, store, localIds, viewCount: () => views.size };
}
