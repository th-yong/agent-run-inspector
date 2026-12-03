// Session index: scan the roots, keep cheap summaries, parse a session fully only when it is opened.
import { createFileStore } from '../files.js';
import { scanRoots, readEnds } from './scan.js';
import { loadPrices, applyCosts, reportedUsdOf } from '../cost.js';
import { computeTotals } from '../model/totals.js';
import { applyRoles } from '../model/roles.js';
import { botNameFor, openEntry, quickSummary, RUNNING_MS } from './summary.js';
import { threadNames } from '../adapters/codex/names.js';

// Home opens running sessions, up to 8 from earlier today and requester sessions for reply lookups.
// Team may add at most 8 more, only within the remaining budget (reserving 2 slots for detail views).
// api.js shares this limit: Team must not push a fitting Work set past the LRU capacity on every poll.
export const MAX_OPEN = 32;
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
const signature = (e) => [e.main.mtimeMs, e.main.size, ...(e.subs ?? e.children).map((c) => `${c.fileId}:${c.mtimeMs}:${c.size}`)].join('|');

/**
 * @param {{ roots: { claude?: {path:string}[], codex?: {path:string}[] }, source?: string,
 *   since?: string|number, watcherNamePatterns?: string[], now?: () => number }} opts
 */
export function createIndex({ roots, extraRoots = [], hostName = () => undefined, source = 'all', since, watcherNamePatterns = [], now = Date.now, pricer = loadPrices(), reparseMs = REPARSE_MS }) {
  // extraRoots: folders whose sub-roots come and go (the host mirror cache); files under them are readable
  const store = createFileStore([...(roots.claude ?? []), ...(roots.codex ?? [])].filter((r) => !r.host).map((r) => r.path).concat(extraRoots));
  const headCache = new Map();
  const quick = new Map(); // session id -> { sig, summary }
  const opened = new Map(); // session id -> { sig, value } in use order
  let entries = new Map();

  // Codex's own thread name beats the first-prompt title; it is a title, not a message body.
  // one look at each Codex index file per list(), not one per session
  const codexNames = () => (roots.codex ?? []).map((r) => threadNames(r.path));
  function named(summary, names = summary.source === 'codex' ? codexNames() : []) {
    if (summary.host) summary = { ...summary, hostName: hostName(summary.host) ?? summary.host }; // renames apply at once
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
    if (hit && (hit.sig === sig || now() - hit.at < hit.wait) && sameBotName(entry, hit.value.summary)) {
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
    opened.set(id, { sig, value, at: now(), wait: reparseWait(reparseMs, Date.now() - t0) });
    while (opened.size > MAX_OPEN) opened.delete(opened.keys().next().value);
    return withName(value);
  }

  /** ms until open(id) parses the session's newer files (0: what open() returns is current). */
  function pending(id) {
    const entry = entries.get(id);
    const hit = opened.get(id);
    if (!entry || !hit || hit.sig === signature(entry)) return 0;
    return Math.max(1, hit.at + hit.wait - now());
  }

  return { list, open, pending, store };
}
