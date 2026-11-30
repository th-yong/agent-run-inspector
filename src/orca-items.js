// Orca's work items (the bot's to-do board: "added this item", "moved this to In progress", a bot's
// message with attachments, "marked this done"), for the runs whose workers did them. Read-only from
// Orca's bot-items.sqlite through the sqlite3 CLI (immutable: never locks or writes Orca's file).
// Not a public format: anything unexpected gives no items.
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { orcaDir } from './hosts/target.js';

const DISPATCH = /^ctx_[0-9a-z]{1,64}$/;
const MAX_TEXT = 4000;
const ATTACHED = /@"([^"\n]{1,1000})"/g;

function query(file, sql, env) {
  return new Promise((done) => {
    execFile(env.ARI_SQLITE_BIN || 'sqlite3', ['-json', `file:${file}?immutable=1`, sql], { maxBuffer: 16 << 20, timeout: 10_000 }, (err, out) => {
      if (err) return done(null);
      try { done(out.trim() ? JSON.parse(out) : []); } catch { done(null); }
    });
  });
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
