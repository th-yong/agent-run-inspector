// Home's and Team's polls (GET /api/live) from a long-lived index answer byte for byte what a fresh index answers,
// with more bot runs than the session LRU holds, after a run grows and after one is deleted (made-up bot runs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIndex, MAX_OPEN } from '../src/index/index.js';
import { RUNNING_MS } from '../src/index/summary.js';
import { createApiHandler } from '../src/server/api.js';

const RULE = '────────────────────────────────────────';
const mailText = (from, id) => `──── From: ${from} (orca_session_id:aaaa) (handoff) ────\nSubject: Task ${id}\nPlease take this.\n[Payload: ${JSON.stringify({ botRequest: { from, kind: 'handoff: the job is yours now' } })}]\n[Reply: orca orchestration reply --id ${id} --body "..."]\n${RULE}`;

function lines(sid, cwd, t0, n, tag) {
  const out = [];
  const at = (i) => new Date(t0 + i * 1000).toISOString();
  for (let i = 0; i < n; i++) {
    const base = { sessionId: sid, cwd, timestamp: at(i) };
    if (i % 3 === 0) { out.push({ ...base, type: 'user', message: { role: 'user', content: [{ type: 'text', text: mailText(`Bot${i % 7}`, `msg_${tag}${i}`) }] } }); continue; }
    const tu = `toolu_${tag}${i}`;
    out.push({ ...base, type: 'assistant', message: { id: `m${tag}${i}`, model: 'claude-opus-5-5', role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: tu, name: 'Bash', input: { command: `ls ${tag}${i}` } }], usage: { input_tokens: 1, output_tokens: 1 } } });
    out.push({ ...base, type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tu, content: 'ok' }] } });
  }
  return `${out.map((l) => JSON.stringify(l)).join('\n')}\n`;
}

test('a cached index answers /api/live like a fresh one: unchanged, a run grown, a run deleted, runs gone quiet; a deleted run leaves the cache', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ari-view-'));
  try {
    const projects = join(home, '.claude', 'projects');
    const files = [];
    const now = Date.now();
    for (let b = 0; b < MAX_OPEN + 8; b++) { // more running bot runs than the LRU holds
      const cwd = join(home, '.orca', 'bots', `bot-${b}`);
      mkdirSync(cwd, { recursive: true });
      writeFileSync(join(cwd, 'bot.json'), JSON.stringify({ name: `Bot${b}` }));
      const dir = join(projects, `bot-${b}`);
      mkdirSync(dir, { recursive: true });
      const sid = `00000000-0000-4000-8000-${String(b).padStart(12, '0')}`;
      const file = join(dir, `${sid}.jsonl`);
      writeFileSync(file, lines(sid, cwd, now - 60e3, 12, `b${b}x`));
      files.push({ file, sid, cwd });
    }
    const roots = { claude: [{ path: projects }], codex: [] };
    const env = { HOME: home };
    const res = () => ({ statusCode: 0, setHeader() {}, end(text) { this.body = text; } });
    const ask = async (handler, url) => { const r = res(); await handler({ url, method: 'GET', headers: {} }, r); return r.body; };
    let clock = Date.now();
    const kept = createIndex({ roots, reparseMs: 0, now: () => clock });
    const cached = createApiHandler({ index: kept, roots, env });
    const both = async () => {
      const fresh = createApiHandler({ index: createIndex({ roots, reparseMs: 0, now: () => clock }), roots, env });
      const out = [];
      for (const url of ['/api/live?today=1&team=1', '/api/live?today=1', '/api/live']) {
        const a = await ask(cached, url);
        assert.equal(a, await ask(fresh, url), url);
        out.push(JSON.parse(a));
      }
      return out[0];
    };
    const mailOf = (body, sid) => [...body.sessions, ...body.today, ...(body.bots ?? [])].find((s) => s.id === sid)?.mail?.length;

    const first = await both();
    assert.equal(first.sessions.length, MAX_OPEN + 8);
    await both(); // unchanged: from the cache
    const viewed = kept.viewCount();
    assert.ok(viewed >= MAX_OPEN + 8);

    const grow = files[3];
    appendFileSync(grow.file, lines(grow.sid, grow.cwd, now - 10e3, 6, 'g'));
    const grown = await both();
    assert.ok(mailOf(grown, grow.sid) > mailOf(first, grow.sid), 'the grown run shows its new mail');

    const gone = files[5];
    rmSync(gone.file);
    const after = await both();
    assert.ok(![...after.sessions, ...after.today, ...(after.bots ?? [])].some((s) => s.id === gone.sid));
    assert.equal(kept.viewCount(), viewed - 1, 'the deleted run left the cache');

    clock += RUNNING_MS + 60e3; // no file changes, but every run has been quiet past the running window
    const quiet = await both();
    assert.equal(quiet.sessions.length, 0);
    assert.ok(![...quiet.today, ...quiet.bots].some((s) => s.status === 'running'), 'a cached parse is not left running');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('views are capped: past maxViews the least recently used is dropped and projected again when asked for', () => {
  const home = mkdtempSync(join(tmpdir(), 'ari-view-'));
  try {
    const projects = join(home, '.claude', 'projects');
    const ids = [0, 1, 2].map((b) => {
      const cwd = join(home, '.orca', 'bots', `bot-${b}`);
      const dir = join(projects, `bot-${b}`);
      mkdirSync(dir, { recursive: true });
      const sid = `00000000-0000-4000-8000-${String(b).padStart(12, '0')}`;
      writeFileSync(join(dir, `${sid}.jsonl`), lines(sid, cwd, Date.now() - 60e3, 4, `c${b}x`));
      return sid;
    });
    const index = createIndex({ roots: { claude: [{ path: projects }], codex: [] }, maxViews: 2 });
    index.list();
    const made = [];
    const project = (o) => { made.push(o.summary.id); return {}; };
    for (const id of ids) index.view(id, project);
    assert.equal(index.viewCount(), 2);
    index.view(ids[2], project); // the newest: kept
    index.view(ids[0], project); // the oldest: dropped, so projected again (and ids[1] goes)
    index.view(ids[2], project);
    assert.deepEqual(made, [ids[0], ids[1], ids[2], ids[0]]);
    assert.equal(index.viewCount(), 2);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
