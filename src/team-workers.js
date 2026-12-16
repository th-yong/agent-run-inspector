import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { orcaDir } from './hosts/target.js';
import { sqlite } from './orca-items.js';

const HEADER = /^You are working inside Orca, a multi-agent IDE\. You are a dispatched worker\.\r?\nYour coordinator's Orca session ID is: orca_session_id:([\da-f-]{36})\r?\nYour task ID is: (task_[a-z0-9]+)\r?\nYour Orca session ID is: orca_session_id:([\da-f-]{36})\r?\n/;
const GAP = 5 * 60_000;

function ownerOf(record, { bots, dispatches, owners }) {
  const header = HEADER.exec(record.brief);
  const dispatch = /--dispatch-id (ctx_[a-z0-9]+)\b/.exec(record.brief)?.[1];
  if (!header || !dispatch || header[3] !== record.session) return;
  const [, coordinator, task] = header;
  const verified = dispatches.find(row => row.dispatch === dispatch);
  if (verified && (verified.task !== task || verified.session !== record.session || verified.coordinator !== coordinator)) return;
  const matches = bots.filter(bot => bot.chatSessionId === coordinator);
  const trees = owners.filter(tree => tree.workspace === record.workspace && tree.bot);
  if (matches.length > 1 || trees.length > 1) return;
  const tree = trees[0];
  if (matches.length) return tree && tree.bot !== matches[0].id ? undefined : matches[0].folder;
  if (tree?.task === task) return bots.find(bot => bot.id === tree.bot)?.folder;
}

export function workerBlocks(data, from, to, live) {
  const sessions = new Map();
  for (const record of data.records) {
    if (!Number.isFinite(record.start) || record.start > to || !['claude', 'codex'].includes(record.provider)) continue;
    if (!sessions.has(record.session)) sessions.set(record.session, []);
    sessions.get(record.session).push(record);
  }
  const blocks = [];
  for (const [session, turns] of sessions) {
    turns.sort((left, right) => left.start - right.start);
    const first = turns[0];
    const bot = ownerOf(first, data);
    if (!bot) continue;
    const id = createHash('sha256').update(session).digest('hex').slice(0, 16);
    const agent = first.provider === 'claude' ? 'Claude' : 'Codex';
    const display = data.owners.find(tree => tree.workspace === first.workspace)?.name;
    const folder = typeof first.workspace === 'string' ? first.workspace.split(/::|[\\/]/).at(-1) : null;
    const workspace = ((typeof display === 'string' && !/[\\/]/.test(display) && display.trim()) || folder || agent).slice(0, 80);
    let block;
    for (const turn of turns) {
      const active = !!(turn.open && turn.state === 'running' && turn.end == null && turn === turns.at(-1));
      const end = Math.min(to, turn.end ?? (active ? to : turn.start));
      if (!block || turn.start - block.end > GAP) {
        block = { id, bot, workspace, agent, at: turn.start, end };
        blocks.push(block);
      }
      block.end = Math.max(block.end, end);
      block.last = turn.start;
      block.active = live && active;
    }
  }
  return blocks.filter(block => block.end >= from).sort((left, right) => left.active - right.active || left.end - right.end).slice(-128);
}

async function readWorkers(env, from, to) {
  const root = orcaDir(env);
  async function read(file, sql) {
    const path = join(root, file);
    if (!existsSync(path)) return [];
    const result = await sqlite(['-json', `${pathToFileURL(path).href}?mode=ro`, sql], env);
    return result.rows ?? [];
  }
  let activeProfileId;
  try { ({ activeProfileId } = JSON.parse(readFileSync(join(root, 'orca-profile-index.json'), 'utf8'))); } catch { return null; }
  if (typeof activeProfileId !== 'string' || !/^[\w-]+$/.test(activeProfileId)) return null;
  const profile = join('profiles', activeProfileId, 'profile-state.db');
  const bots = await read(profile, `SELECT json_extract(bot.value,'$.id') id, json_extract(bot.value,'$.folder') folder,
    json_extract(bot.value,'$.chatSessionId') chatSessionId FROM profile_state_documents, json_each(payload) bot WHERE domain='bots'`);
  if (!bots.length) return null;
  const records = await read('agent-session-domain.db', `WITH candidates AS MATERIALIZED (
    SELECT session_id session, adopted_native_id native, json_extract(record_json,'$.provider') provider,
      json_extract(record_json,'$.location.workspaceId') workspace, json_extract(record_json,'$.lastTurn.state')='open' AS open,
      (SELECT substr(json_extract(payload_json,'$.body.blocks[0].text'),1,4096) FROM journal_items
       WHERE session_id=agent_session_records.session_id AND prompt=1 ORDER BY ordinal LIMIT 1) brief
    FROM agent_session_records WHERE json_extract(record_json,'$.updatedAt') >= ${from}
      AND json_extract(record_json,'$.createdAt') <= ${to} ORDER BY json_extract(record_json,'$.updatedAt') DESC LIMIT 512)
    SELECT candidates.*, json_extract(payload_json,'$.body.startedAt') start, turn_completed_at AS end, lifecycle_state state
    FROM candidates JOIN journal_items ON session_id=session WHERE turn_marker=1 AND brief LIKE 'You are working inside Orca%'
      AND json_extract(payload_json,'$.body.startedAt') <= ${to} ORDER BY start DESC LIMIT 1024`);
  if (!records.length) return null;
  const dispatches = await read('orchestration.db', `SELECT id dispatch, task_id task, creator_orca_session_id coordinator,
    assignee_orca_session_id session FROM dispatch_contexts ORDER BY created_at DESC LIMIT 4096`);
  const owners = await read(profile, `SELECT json_extract(part_key,'$[0]') workspace, json_extract(payload,'$.botOwner.botId') bot,
    json_extract(payload,'$.displayName') name,
    json_extract(payload,'$.orchestrationProvenance.taskId') task FROM profile_state_document_parts
    WHERE domain='worktreeMeta'`);
  return { records, bots, owners, dispatches };
}

export function teamWorkers(index, env) {
  let cache;
  return async (sessions, from, to, live) => {
    if (!index.localIds || !sessions.some(session => session.bot && !session.host && !session.routine)) return sessions;
    const ids = index.localIds();
    const now = Date.now();
    if (!live || !cache || now - cache.at > 15_000) {
      const query = { at: now, data: readWorkers(env, from, to) };
      if (live) cache = query;
      else return attach(await query.data);
    }
    return attach(await cache.data);

    function attach(data) {
      if (!data) return sessions;
      const records = data.records.filter(row => ids.has(row.provider === 'codex' ? `cx:${row.native}` : row.native));
      const blocks = workerBlocks({ ...data, records }, from, to, live);
      return sessions.map(session => {
        if (!session.bot || session.host || session.routine) return session;
        const workerBlocks = blocks.filter(block => block.bot === session.bot);
        return workerBlocks.length ? { ...session, workerBlocks } : session;
      });
    }
  };
}
