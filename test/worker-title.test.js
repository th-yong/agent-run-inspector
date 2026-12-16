import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIndex } from '../src/index/index.js';
import { createRedactor } from '../src/model/redact.js';

const first = 'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.';
const preamble = `${first}\nYour task ID is: task_abc\n--dispatch-id ctx_123`;
const brief = `${preamble}\n\n=== TASK ===\n\nShow original work name\nDetails`;
const cwd = '/workspaces/demo/escolar';
const id = '00000000-0000-4000-8000-00000000c0de';
const timestamp = '2026-03-01T00:00:00.000Z';

function fixture(context, source, prompt) {
  const root = mkdtempSync(join(tmpdir(), 'ari-worker-'));
  const previous = process.env.ARI_ORCA_DIR;
  process.env.ARI_ORCA_DIR = root;
  context.after(() => {
    if (previous === undefined) delete process.env.ARI_ORCA_DIR;
    else process.env.ARI_ORCA_DIR = previous;
    rmSync(root, { recursive: true, force: true });
  });
  const codex = source === 'codex';
  const dir = codex ? join(root, 'sessions', '2026', '03', '01') : join(root, 'sessions', '-demo');
  mkdirSync(dir, { recursive: true });
  const rows = codex ? [
    { timestamp, type: 'session_meta', payload: { id, timestamp, cwd } },
    { timestamp, type: 'event_msg', payload: { type: 'user_message', message: prompt } },
  ] : [
    { timestamp, sessionId: id, cwd, type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }] } },
    { type: 'ai-title', sessionId: id, aiTitle: 'Generated name' },
  ];
  const filename = codex ? `rollout-2026-03-01T00-00-00-${id}.jsonl` : `${id}.jsonl`;
  writeFileSync(join(dir, filename), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
  return createIndex({ roots: { [source]: [{ path: join(root, 'sessions') }] }, source });
}

function check(index, title) {
  const [listed] = index.list();
  for (const summary of [listed, index.open(listed.id).summary]) {
    assert.equal(summary.title, title);
    const hidden = createRedactor({ mode: 'basic' }).apply('sessions', { sessions: [summary] });
    assert.equal(hidden.sessions[0].title, undefined);
  }
}

for (const source of ['claude', 'codex']) {
  test(`${source} worker: active profile display name beats the brief for an exact cwd`, async (context) => {
    const index = fixture(context, source, brief);
    const root = process.env.ARI_ORCA_DIR;
    const dir = join(root, 'profiles', 'example');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(root, 'orca-profile-index.json'), JSON.stringify({ activeProfileId: 'example' }));
    const { DatabaseSync } = await import('node:sqlite');
    const database = new DatabaseSync(join(dir, 'profile-state.db'));
    database.exec('CREATE TABLE profile_state_document_parts (domain TEXT, part_key TEXT, payload TEXT)');
    const insert = database.prepare('INSERT INTO profile_state_document_parts VALUES (?, ?, ?)');
    insert.run('worktreeMeta', JSON.stringify([`repo::${cwd}`]), JSON.stringify({ displayName: 'Add openai gemini logos' }));
    insert.run('worktreeMeta', JSON.stringify(['repo::/other/escolar']), JSON.stringify({ displayName: 'Wrong repo' }));
    database.close();
    const refresh = index.refreshWorkspaceNames();
    assert.ok(refresh instanceof Promise);
    assert.equal(index.refreshWorkspaceNames(), refresh);
    await refresh;
    check(index, 'Add openai gemini logos');
  });

  test(`${source} worker: no profile falls back to task`, (context) => {
    check(fixture(context, source, brief), 'Show original work name');
  });

  test(`${source} worker: missing task falls back to original first line`, (context) => {
    check(fixture(context, source, preamble), first);
  });

  test(`${source}: quoted dispatch keeps normal title`, (context) => {
    const index = fixture(context, source, `Explain this\n${brief}`);
    assert.equal(index.list()[0].title, source === 'codex' ? 'Explain this' : 'Generated name');
  });
}
