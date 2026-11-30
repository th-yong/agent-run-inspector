import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIndex } from '../src/index/index.js';
import { HEAD_BYTES, TAIL_BYTES, TITLE_SCAN_BYTES } from '../src/index/scan.js';

const ID = '00000000-0000-4000-8000-0000000071e1';
const jl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const big = (n, i) => ({ type: 'user', sessionId: ID, timestamp: new Date(1e12 + i).toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${i}`, content: 'x'.repeat(n) }] } });

function listTitle(rows) {
  const root = mkdtempSync(join(tmpdir(), 'ari-title-'));
  mkdirSync(join(root, '-p'));
  writeFileSync(join(root, '-p', `${ID}.jsonl`), jl(rows));
  return createIndex({ roots: { claude: [{ path: root }] }, source: 'claude' }).list()[0].title;
}

test('list title: found when long tool output pushes it out of the head and tail windows', () => {
  const pad = HEAD_BYTES + TAIL_BYTES;
  const rows = [
    { type: 'user', sessionId: ID, cwd: '/p', timestamp: new Date(1e12).toISOString(), message: { role: 'user', content: 'go' } },
    big(pad, 1),
    { type: 'ai-title', aiTitle: 'Old title', sessionId: ID },
    big(pad, 2),
    { type: 'ai-title', aiTitle: 'Git pull 작업', sessionId: ID },
    big(TAIL_BYTES * 2, 3), // the newest title is beyond the tail window
  ];
  assert.equal(listTitle(rows), 'Git pull 작업');
});

test('list title: text that only mentions ai-title is not a title; too far from the end stays untitled', () => {
  const mention = { type: 'user', sessionId: ID, timestamp: new Date(1e12).toISOString(), message: { role: 'user', content: 'the "type":"ai-title" record' } };
  assert.equal(listTitle([mention, big(HEAD_BYTES + TAIL_BYTES, 1), mention, big(TAIL_BYTES * 2, 2)]), undefined);
  assert.equal(listTitle([mention, big(HEAD_BYTES * 2, 1), { type: 'ai-title', aiTitle: 'Far', sessionId: ID }, big(TITLE_SCAN_BYTES + TAIL_BYTES, 2)]), undefined);
});

test('codex title: the first user message, first line, found past the head window; --redact hides it', async () => {
  const { createRedactor } = await import('../src/model/redact.js');
  const root = mkdtempSync(join(tmpdir(), 'ari-cxtitle-'));
  const dir = join(root, '2026', '03', '01');
  mkdirSync(dir, { recursive: true });
  const id = '00000000-0000-4000-8000-00000000c0de';
  const t = '2026-03-01T00:00:00.000Z';
  writeFileSync(join(dir, `rollout-2026-03-01T00-00-00-${id}.jsonl`), jl([
    { timestamp: t, type: 'session_meta', payload: { id, timestamp: t, cwd: '/w/p', base_instructions: { text: 'x'.repeat(HEAD_BYTES * 2) } } },
    { timestamp: t, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'say "type":"user_message" here' }] } },
    { timestamp: t, type: 'event_msg', payload: { type: 'user_message', message: '\n  Fix the login bug  \nmore detail' } },
    { timestamp: t, type: 'event_msg', payload: { type: 'user_message', message: 'second prompt' } },
  ]));
  const s = createIndex({ roots: { codex: [{ path: root }] }, source: 'codex' }).list()[0];
  assert.equal(s.title, 'Fix the login bug');
  assert.equal(createRedactor({ mode: 'basic' }).apply('sessions', { sessions: [s] }).sessions[0].title, undefined);
  assert.equal(createRedactor({ mode: 'off' }).apply('sessions', { sessions: [s] }).sessions[0].title, 'Fix the login bug');
});

test('codex title: the thread name in session_index.jsonl wins, the last line for an id, and --redact keeps it', async () => {
  const { createRedactor } = await import('../src/model/redact.js');
  const home = mkdtempSync(join(tmpdir(), 'ari-cxname-'));
  const dir = join(home, 'sessions', '2026', '03', '01');
  mkdirSync(dir, { recursive: true });
  const t = '2026-03-01T00:00:00.000Z';
  const ids = ['00000000-0000-4000-8000-00000000aaa1', '00000000-0000-4000-8000-00000000aaa2'];
  for (const id of ids) {
    writeFileSync(join(dir, `rollout-2026-03-01T00-00-00-${id}.jsonl`), jl([
      { timestamp: t, type: 'session_meta', payload: { id, timestamp: t, cwd: '/w/p' } },
      { timestamp: t, type: 'event_msg', payload: { type: 'user_message', message: 'raw prompt' } },
    ]));
  }
  writeFileSync(join(home, 'session_index.jsonl'), jl([
    { id: ids[0], thread_name: 'Old name', updated_at: t },
    { id: ids[0], thread_name: 'Login fix', updated_at: t },
  ]) + '{"cut');
  const idx = createIndex({ roots: { codex: [{ path: join(home, 'sessions') }] }, source: 'codex' });
  const byId = Object.fromEntries(idx.list().map((s) => [s.id.slice(3), s]));
  assert.equal(byId[ids[0]].title, 'Login fix');
  assert.equal(byId[ids[0]].promptTitle, undefined);
  assert.equal(byId[ids[1]].title, 'raw prompt');
  assert.equal(idx.open(`cx:${ids[0]}`).summary.title, 'Login fix');
  assert.equal(createRedactor({ mode: 'basic' }).apply('sessions', { sessions: [byId[ids[0]]] }).sessions[0].title, 'Login fix');
});
