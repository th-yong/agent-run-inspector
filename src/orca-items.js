// Orca's work items (the bot's to-do board: "added this item", "moved this to In progress", a bot's
// message with attachments, "marked this done"), for the runs whose workers did them. Read-only from
// Orca's bot-items.sqlite through the sqlite3 CLI (mode=ro: never writes Orca's file, and reads its WAL so fresh changes show;
// when that fails for a moment, the file as it is on disk).
// Not a public format: anything unexpected gives no items.
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { orcaDir } from './hosts/target.js';
import { DONE_SHOWN_MS } from '../web/bot-work.js'; // one window for server and cards

const DISPATCH = /^ctx_[0-9a-z]{1,64}$/;
const MAX_TEXT = 4000;
const ATTACHED = /@"([^"\n]{1,1000})"/g;

export function sqlite(args, env) {
  return new Promise((done) => {
    execFile(env.ARI_SQLITE_BIN || 'sqlite3', args, { maxBuffer: 16 << 20, timeout: 10_000 }, (err, out, errOut) => {
      // 'Error: unable to open database "file:…": x', 'Error: in prepare, x', 'Parse error in …: x' -> 'x': the cause, no path.
      // Never err.message: it is "Command failed: sqlite3 <the file's path> <the SQL>".
      const said = String(errOut ?? '').trim().split('\n')[0].replace(/^(?:Error: (?:in prepare, |unable to open database "[^"]*": )?|Parse error[^:]*: )/, '');
      if (err) return done({ error: err.killed ? 'timed out' : said.slice(0, 200) || (err.signal ?? `exit ${err.code}`) });
      try { done({ rows: out.trim() ? JSON.parse(out) : [] }); } catch { done({ error: 'not JSON' }); }
    });
  });
}

const told = new Map(); // a failure's text -> when the log last said it (once in 10 minutes)
function tell(text) {
  const now = Date.now();
  if (now - (told.get(text) ?? 0) < 10 * 60e3) return;
  told.set(text, now);
  process.stderr.write(`${new Date(now).toISOString()} Orca work items: ${text}\n`);
}

/** Rows, or null. Read-only with Orca's WAL; for the moments that fails (Orca opening, checkpointing or closing the
 *  file: "database is locked", or "unable to open" while its -wal/-shm are gone), the file as it is on disk. */
async function query(file, sql, env) {
  const live = await sqlite(['-cmd', '.timeout 2000', '-json', `file:${file}?mode=ro`, sql], env);
  if (live.rows) return live.rows;
  const disk = await sqlite(['-json', `file:${file}?immutable=1`, sql], env);
  tell(disk.rows ? `DB busy or closed, read the file on disk without its WAL (sqlite: ${live.error})`
    : `DB unreadable, kept the last answer (sqlite: ${live.error}; on disk: ${disk.error})`);
  return disk.rows ?? null;
}

/** Orca bot id -> name, from ~/.orca/bots/<name>/bot.json. */
function botNames(env) {
  const dir = join(env.HOME || homedir(), '.orca', 'bots');
  const out = new Map();
  let names = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    try {
      const b = JSON.parse(readFileSync(join(dir, n, 'bot.json'), 'utf8'));
      if (typeof b?.id === 'string') out.set(b.id, typeof b.name === 'string' && b.name ? b.name : n);
    } catch { /* not a bot */ }
  }
  return out;
}

const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const str = (v, max = MAX_TEXT) => (typeof v === 'string' ? v.slice(0, max) : undefined);

function actorOf(raw, bots) {
  const a = json(raw);
  if (a?.kind === 'bot') return { kind: 'bot', name: bots.get(a.botId) ?? 'Bot' };
  if (a?.kind === 'owner') return { kind: 'you' };
  return { kind: 'other' };
}

/** One event as the screen shows it; only the fields it needs (no attachment paths). */
function eventOf(e, bots) {
  const d = json(e.data) ?? {};
  const base = { at: Number(e.created_at) || 0, kind: e.kind, actor: actorOf(e.actor, bots) };
  if (e.kind === 'made') return { ...base, status: str(d.status, 40) };
  if (e.kind === 'status') return { ...base, from: str(d.from, 40), to: str(d.to, 40), ...(str(d.cause, 40) ? { cause: d.cause } : {}), ...(str(d.note) ? { note: str(d.note) } : {}) };
  if (e.kind === 'commented') {
    const files = Array.isArray(d.images) ? d.images.map((f) => str(f?.name, 200)).filter(Boolean) : [];
    // Orca puts attached files in the text as @"<path>": keep the file name only, never the path
    const text = typeof d.text === 'string' ? d.text.replace(ATTACHED, (_, p) => { files.push(basename(p)); return ''; }).trim() : '';
    return { ...base, ...(text ? { text: text.slice(0, MAX_TEXT) } : {}), ...(d.ask ? { ask: true } : {}), ...(files.length ? { files: [...new Set(files)].slice(0, 20) } : {}) };
  }
  if (e.kind === 'linked') return { ...base, links: Array.isArray(d.links) ? d.links.filter((l) => typeof l === 'string').slice(0, 20) : [] };
  return { ...base };
}

/**
 * The work items linked to these Orca dispatch ids, oldest first, each with its events.
 * @returns {Promise<{ uid: string, number: number|null, title: string, status: string, createdAt: number,
 *   closedAt: number|null, dispatches: string[], prs: string[], events: object[] }[]>}
 */
export async function itemsForDispatches(ids, env = process.env) {
  const want = [...new Set(ids)].filter((id) => DISPATCH.test(id));
  const file = join(orcaDir(env), 'bot-items.sqlite');
  try { if (!statSync(file).isFile()) return []; } catch { return []; }
  if (!want.length) return [];
  const list = want.map((id) => `'${id}'`).join(','); // checked against DISPATCH above
  const links = await query(file, `select item_uid, kind, ref from item_links where item_uid in (select item_uid from item_links where kind = 'dispatch' and ref in (${list}))`, env);
  if (!links?.length) return [];
  const uids = [...new Set(links.map((l) => String(l.item_uid)))];
  const inUids = uids.map((u) => `'${u.replace(/'/g, "''")}'`).join(',');
  const [items, events] = await Promise.all([
    query(file, `select uid, number, title, status, created_at, closed_at from items where uid in (${inUids})`, env),
    query(file, `select item_uid, kind, actor, data, created_at from item_events where item_uid in (${inUids}) order by created_at, id`, env),
  ]);
  if (!items) return [];
  const bots = botNames(env);
  return items.map((i) => {
    const uid = String(i.uid);
    const mine = links.filter((l) => String(l.item_uid) === uid);
    return {
      uid,
      number: Number.isFinite(Number(i.number)) ? Number(i.number) : null,
      title: str(i.title, 300) ?? '',
      status: str(i.status, 40) ?? '',
      createdAt: Number(i.created_at) || 0,
      closedAt: Number(i.closed_at) || null,
      dispatches: mine.filter((l) => l.kind === 'dispatch').map((l) => String(l.ref)),
      prs: mine.filter((l) => l.kind === 'pr').map((l) => String(l.ref).slice(0, 200)),
      events: (events ?? []).filter((e) => String(e.item_uid) === uid).map((e) => eventOf(e, bots)),
    };
  }).sort((a, b) => a.createdAt - b.createdAt);
}

const BOT_ID = /^[0-9A-Za-z-]{1,64}$/;
export const OPEN_ITEM = ['needs_you', 'working', 'planned'];
const HOME_ITEMS_MS = 5000;
const STALE_OK_MS = 60e3; // an unreadable board: the last rows stand in this long (any bots, refiltered)
let homeCache = { key: '', at: 0, value: null };

/** Orca bot folder name -> bot id, from ~/.orca/bots/<folder>/bot.json. */
function botIdsOf(folders, env) {
  const dir = join(env.HOME || homedir(), '.orca', 'bots');
  const out = new Map();
  for (const f of new Set(folders)) {
    if (!f || f.includes('/') || f.startsWith('.')) continue;
    try {
      const id = JSON.parse(readFileSync(join(dir, f, 'bot.json'), 'utf8'))?.id;
      if (typeof id === 'string' && BOT_ID.test(id)) out.set(f, id);
    } catch { /* not a bot here */ }
  }
  return out;
}

/**
 * Home's work items in one sqlite3 call: each bot's own (open, or finished in the last DONE_SHOWN_MS) and the ones
 * these Orca dispatch ids link to (any age, as before). Brief: no events. Reused for HOME_ITEMS_MS.
 * @param {{ bots: string[], dispatches: string[], now?: number, env?: object }} o bots: bot folder names
 * @returns {Promise<{ owned: Map<string, object[]>, linked: object[] }>} owned: bot folder -> its items; linked: the
 *   dispatch-linked ones. Each item: { uid, number, title, status, activityAt, closedAt, dispatches, prs }.
 */
export async function homeItems({ bots, dispatches, now = Date.now(), env = process.env }) {
  const empty = { owned: new Map(), linked: [] };
  const file = join(orcaDir(env), 'bot-items.sqlite');
  try { if (!statSync(file).isFile()) return empty; } catch { return empty; }
  const ids = botIdsOf(bots, env);
  const want = [...new Set(dispatches)].filter((id) => DISPATCH.test(id)).sort();
  if (!ids.size && !want.length) return empty;
  const owners = [...new Set(ids.values())].sort();
  const cut = Math.floor((now - DONE_SHOWN_MS) / 60e3) * 60e3; // per minute: the cache key holds still
  const key = JSON.stringify([file, owners, want, cut]);
  if (homeCache.key === key && now - homeCache.at < HOME_ITEMS_MS) return shape(homeCache.value, ids, want, cut);
  const q = (list) => list.map((x) => `'${x}'`).join(','); // checked against BOT_ID / DISPATCH above
  const where = [
    ...(owners.length ? [`(i.owner_bot_id in (${q(owners)}) and (i.status in (${q(OPEN_ITEM)}) or i.closed_at >= ${cut}))`] : []),
    ...(want.length ? [`i.uid in (select item_uid from item_links where kind = 'dispatch' and ref in (${q(want)}))`] : []),
  ].join(' or ');
  const rows = await query(file, `select i.uid, i.number, i.title, i.status, i.owner_bot_id as owner, i.last_activity_at as activity, i.closed_at,
    (select json_group_array(json_object('k', l.kind, 'r', l.ref)) from item_links l where l.item_uid = i.uid and l.kind in ('dispatch', 'pr')) as links
    from items i where ${where}`, env);
  // unreadable: the last rows stay, even if a new dispatch or the minute changed the key; shape() keeps only what
  // this page asks for
  if (!rows) return homeCache.value && now - homeCache.at < STALE_OK_MS ? shape(homeCache.value, ids, want, cut) : empty;
  homeCache = { key, at: now, value: rows };
  return shape(rows, ids, want, cut);
}

function shape(rows, ids, want, cut) {
  const wanted = new Set(want);
  const owned = new Map();
  const linked = [];
  const folderOf = new Map([...ids].map(([f, id]) => [id, f]));
  for (const r of rows) {
    const links = (json(r.links) ?? []).filter((l) => l && typeof l.r === 'string');
    const item = {
      uid: String(r.uid),
      number: Number.isFinite(Number(r.number)) ? Number(r.number) : null,
      title: str(r.title, 300) ?? '',
      status: str(r.status, 40) ?? '',
      activityAt: Number(r.activity) || 0,
      closedAt: Number(r.closed_at) || null,
      dispatches: links.filter((l) => l.k === 'dispatch').map((l) => l.r),
      prs: links.filter((l) => l.k === 'pr').length,
    };
    const f = folderOf.get(r.owner);
    if (f && (OPEN_ITEM.includes(item.status) || item.closedAt >= cut)) owned.set(f, [...(owned.get(f) ?? []), item]);
    if (item.dispatches.some((d) => wanted.has(d))) linked.push(item);
  }
  return { owned, linked };
}

const NUMBERS_MAX = 200;
let numbersCache = { key: '', at: 0, value: null };
/**
 * Orca work items by number (an open request's stage: the item its receiver's turn printed), each with its owner's
 * bot folder (`bots`: folder names to look up; another owner's item gives `owner` null) and, while Waiting, the start
 * of the note that says what it waits on. One sqlite3 call, reused for HOME_ITEMS_MS.
 * @returns {Promise<Map<number, { number, title, status, owner: string|null, createdAt, activityAt, closedAt: number|null, wait?: string }>>}
 */
export async function itemsByNumber(numbers, bots, { now = Date.now(), env = process.env } = {}) {
  const want = [...new Set(numbers)].filter((n) => Number.isSafeInteger(n) && n > 0).sort((a, b) => a - b).slice(0, NUMBERS_MAX);
  const file = join(orcaDir(env), 'bot-items.sqlite');
  if (!want.length) return new Map();
  try { if (!statSync(file).isFile()) return new Map(); } catch { return new Map(); }
  const key = JSON.stringify([file, want]);
  let rows = numbersCache.key === key && now - numbersCache.at < HOME_ITEMS_MS ? numbersCache.value : null;
  if (!rows) {
    rows = await query(file, `select i.number, i.title, i.status, i.owner_bot_id as owner, i.created_at, i.last_activity_at as activity, i.closed_at,
      (select json_extract(e.data, '$.note') from item_events e where e.id = i.wait_event) as wait
      from items i where i.number in (${want.join(',')})`, env); // integers, checked above
    if (!rows) return new Map();
    numbersCache = { key, at: now, value: rows };
  }
  const folderOf = new Map([...botIdsOf(bots, env)].map(([f, id]) => [id, f]));
  return new Map(rows.map((r) => [Number(r.number), {
    number: Number(r.number), title: str(r.title, 300) ?? '', status: str(r.status, 40) ?? '', owner: folderOf.get(r.owner) ?? null,
    createdAt: Number(r.created_at) || 0, activityAt: Number(r.activity) || 0, closedAt: Number(r.closed_at) || null,
    ...(r.status === 'waiting' && str(r.wait) ? { wait: str(r.wait, 80) } : {}),
  }]));
}
