import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { itemsForDispatches } from '../src/orca-items.js';
import { runActivity, briefItems } from '../src/server/api.js';
import { createRedactor } from '../src/model/redact.js';

let hasSqlite = true;
try { execFileSync('sqlite3', ['-version']); } catch { hasSqlite = false; }

function orcaHome() {
  const base = mkdtempSync(join(tmpdir(), 'ari-items-'));
  const orca = join(base, 'orca');
  mkdirSync(orca, { recursive: true });
  mkdirSync(join(base, '.orca', 'bots', 'shop'), { recursive: true });
  writeFileSync(join(base, '.orca', 'bots', 'shop', 'bot.json'), JSON.stringify({ id: 'b-1', name: 'shop bot' }));
  const j = (o) => JSON.stringify(o).replace(/'/g, "''");
  execFileSync('sqlite3', [join(orca, 'bot-items.sqlite'), `
    create table items (uid text, number int, owner_bot_id text, title text, status text, created_at int, closed_at int);
    create table item_events (id integer primary key, item_uid text, kind text, actor text, data text, created_at int);
    create table item_links (item_uid text, kind text, ref text);
    insert into items values ('u1', 7, 'b-1', 'QA before release', 'done', 1000, 5000), ('u2', 8, 'b-1', 'Someone else', 'working', 1100, null);
    insert into item_links values ('u1', 'dispatch', 'ctx_abc'), ('u1', 'pr', 'o/r#12'), ('u2', 'dispatch', 'ctx_zzz');
    insert into item_events (item_uid, kind, actor, data, created_at) values
      ('u1', 'made', '${j({ kind: 'bot', botId: 'b-1' })}', '${j({ title: 'QA', status: 'planned' })}', 1000),
      ('u1', 'status', '${j({ kind: 'bot', botId: 'b-1' })}', '${j({ from: 'planned', to: 'working' })}', 1001),
      ('u1', 'commented', '${j({ kind: 'bot', botId: 'b-1' })}', '${j({ text: 'QA: one blocker\n\n@"/Users/u/Library/orca/att/report.md"', images: [{ name: 'shot.png', path: '/secret/shot.png', bytes: 3 }] })}', 4000),
      ('u1', 'status', '${j({ kind: 'owner' })}', '${j({ from: 'working', to: 'done' })}', 5000);
  `]);
  return { HOME: base, ARI_ORCA_DIR: orca };
}

test('itemsForDispatches: only items linked to these dispatches; events, PRs, bot names; no attachment paths', { skip: !hasSqlite }, async () => {
  const env = orcaHome();
  const items = await itemsForDispatches(['ctx_abc', "ctx_x' or 1=1 --"], env);
  assert.equal(items.length, 1);
  const [i] = items;
  assert.deepEqual({ number: i.number, title: i.title, status: i.status, prs: i.prs, dispatches: i.dispatches }, { number: 7, title: 'QA before release', status: 'done', prs: ['o/r#12'], dispatches: ['ctx_abc'] });
  assert.deepEqual(i.events.map((e) => e.kind), ['made', 'status', 'commented', 'status']);
  const msg = i.events[2];
  assert.equal(msg.actor.name, 'shop bot');
  assert.equal(msg.text, 'QA: one blocker');
  assert.deepEqual(msg.files, ['shot.png', 'report.md']);
  assert.ok(!JSON.stringify(items).includes('/secret') && !JSON.stringify(items).includes('/Users/u'));
  assert.equal(i.events[3].actor.kind, 'you');
  assert.deepEqual(await itemsForDispatches([], env), []);
  assert.deepEqual(await itemsForDispatches(['ctx_abc'], { ...env, ARI_ORCA_DIR: join(env.HOME, 'none') }), []);
});

test('runActivity: worker start and finish from the run\'s cards join their items; redact hides bodies', { skip: !hasSqlite }, async () => {
  const env = orcaHome();
  const spans = [{ id: 'ext:task_1', kind: 'agent', name: 'qa-worker', task: 'Run QA', status: 'ok', start: 2000, end: 4500, orcaIds: ['task_1', 'ctx_abc'] }];
  const [i] = await runActivity(spans, env);
  assert.deepEqual(i.agents, ['ext:task_1']);
  assert.deepEqual(i.events.map((e) => e.kind), ['made', 'status', 'worker-start', 'commented', 'worker-end', 'status']);
  const basic = createRedactor({ mode: 'basic' }).apply('activity', { items: [i] }).items[0];
  const m = basic.events.find((e) => e.kind === 'commented');
  assert.ok(m.hidden && !m.text.includes('blocker'));
  assert.ok(!('task' in basic.events.find((e) => e.kind === 'worker-start')));
  assert.equal(basic.title, 'QA before release');
  assert.notEqual(createRedactor({ mode: 'strict' }).apply('activity', { items: [i] }).items[0].title, 'QA before release');
});

test('briefItems: Home gets each item without its events; strict live hides titles', { skip: !hasSqlite }, async () => {
  const env = orcaHome();
  const spans = [{ id: 'ext:task_1', kind: 'agent', name: 'qa-worker', status: 'ok', start: 2000, end: 4500, orcaIds: ['ctx_abc'] }];
  const items = await briefItems(spans, env);
  assert.deepEqual(items, [{ uid: 'u1', number: 7, title: 'QA before release', status: 'done', prs: 1, agents: ['ext:task_1'] }]);
  assert.deepEqual(await briefItems([{ id: 'a', kind: 'agent' }], env), [], 'no Orca workers, no lookup');
  const live = { sessions: [{ id: 's', title: 't', items, agents: [{ id: 'a', name: 'w', task: 'secret task' }] }] };
  assert.ok(!JSON.stringify(createRedactor({ mode: 'basic' }).apply('live', live)).includes('secret task'), 'a task is a message body');
  assert.equal(createRedactor({ mode: 'basic' }).apply('live', live).sessions[0].items[0].title, 'QA before release');
  assert.notEqual(createRedactor({ mode: 'strict' }).apply('live', live).sessions[0].items[0].title, 'QA before release');
});
