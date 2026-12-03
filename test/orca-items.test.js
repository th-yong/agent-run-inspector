import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { itemsForDispatches } from '../src/orca-items.js';
import { runActivity, itemsForHome } from '../src/server/api.js';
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

// Orca's real columns for items (the brief Home list reads owner, activity and closed times)
function boardHome() {
  const base = mkdtempSync(join(tmpdir(), 'ari-board-'));
  const orca = join(base, 'orca');
  mkdirSync(orca, { recursive: true });
  for (const [dir, id] of [['shop', 'b-1'], ['desk', 'b-2']]) {
    mkdirSync(join(base, '.orca', 'bots', dir), { recursive: true });
    writeFileSync(join(base, '.orca', 'bots', dir, 'bot.json'), JSON.stringify({ id, name: dir }));
  }
  const H = 3600e3; const now = 100 * H;
  execFileSync('sqlite3', [join(orca, 'bot-items.sqlite'), `
    create table items (uid text primary key, number int, owner_bot_id text, title text, status text, last_activity_at int, created_at int, closed_at int);
    create table item_links (item_uid text, kind text, ref text);
    insert into items values
      ('u1', 1, 'b-1', 'Old release QA', 'done', ${now - 90 * H}, 0, ${now - 90 * H}),
      ('u2', 2, 'b-1', 'Worker job', 'working', ${now - H}, 0, null),
      ('u3', 3, 'b-1', 'Plan it', 'planned', ${now - 2 * H}, 0, null),
      ('u4', 4, 'b-1', 'Ask the owner', 'needs_you', ${now - 3 * H}, 0, null),
      ('u5', 5, 'b-1', 'Done today', 'done', ${now - 3 * H}, 0, ${now - 3 * H}),
      ('u6', 6, 'b-1', 'Canceled long ago', 'canceled', ${now - 30 * H}, 0, ${now - 30 * H}),
      ('u7', 7, 'b-2', 'Another bot', 'working', ${now - H}, 0, null);
    insert into item_links values ('u1', 'dispatch', 'ctx_abc'), ('u1', 'pr', 'o/r#12'), ('u2', 'dispatch', 'ctx_zzz');
  `]);
  return { env: { HOME: base, ARI_ORCA_DIR: orca }, now };
}

test('itemsForHome: a bot\'s own items (open, or finished within a day) plus its workers\' items, once each', { skip: !hasSqlite }, async () => {
  const { env, now } = boardHome();
  const w = { id: 'ext:task_1', kind: 'agent', name: 'qa-worker', orcaIds: ['task_1', 'ctx_abc'] };
  const runs = [
    { s: { id: 'new', bot: 'shop', lastWrite: 9 }, spans: [w] },
    { s: { id: 'old', bot: 'shop', lastWrite: 1 }, spans: [] }, // the bot's older run: its items are on the newest
    { s: { id: 'cli', lastWrite: 5 }, spans: [] },
    { s: { id: 'far', bot: 'shop', host: 'mini', lastWrite: 20 }, spans: [] }, // another computer's bot
  ];
  const [mine, older, cli, far] = await itemsForHome(runs, env, now);
  assert.deepEqual(mine.map((i) => [i.number, i.status, i.agents]).sort(), [
    [1, 'done', ['ext:task_1']], // a worker's item: any age, as before
    [2, 'working', []], [3, 'planned', []], [4, 'needs_you', []], [5, 'done', []], // in chat (its worker is not in this run)
  ]);
  assert.equal(mine.find((i) => i.number === 1).prs, 1);
  assert.equal(mine.find((i) => i.number === 5).closedAt, now - 3 * 3600e3);
  assert.deepEqual([older, cli, far], [[], [], []]);
  assert.deepEqual(await itemsForHome([{ s: { id: 'cli' }, spans: [] }], env, now), [[]]);
});

test('itemsForHome: one sqlite3 call per Home refresh for every bot, reused for 5 s', { skip: !hasSqlite }, async () => {
  const { env, now } = boardHome();
  const log = join(env.HOME, 'calls');
  const bin = join(env.HOME, 'sqlite3-count');
  writeFileSync(bin, `#!/bin/sh\necho x >> '${log}'\nexec sqlite3 "$@"\n`, { mode: 0o755 });
  const e = { ...env, ARI_SQLITE_BIN: bin };
  const calls = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).length;
  const runs = [
    { s: { id: 'a', bot: 'shop', lastWrite: 1 }, spans: [{ id: 'w', kind: 'agent', orcaIds: ['ctx_abc'] }] },
    { s: { id: 'b', bot: 'desk', lastWrite: 1 }, spans: [{ id: 'v', kind: 'agent', orcaIds: ['ctx_zzz'] }] },
  ];
  const [a, b] = await itemsForHome(runs, e, now);
  assert.equal(calls(), 1);
  assert.deepEqual(b.map((i) => i.number).sort(), [2, 7]);
  assert.ok(a.some((i) => i.number === 1));
  await itemsForHome(runs, e, now + 4000);
  assert.equal(calls(), 1, 'within 5 s: the last answer');
  await itemsForHome(runs, e, now + 6000);
  assert.equal(calls(), 2);
});

test('itemsForHome: sees changes still in Orca\'s WAL (not yet checkpointed)', { skip: !hasSqlite }, async () => {
  const { env, now } = boardHome();
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(env.ARI_ORCA_DIR, 'bot-items.sqlite')); // Orca's writer: stays open, so no checkpoint
  try {
    db.exec('pragma journal_mode = wal; pragma wal_autocheckpoint = 0;');
    db.exec(`insert into items values ('u8', 8, 'b-1', 'Fresh in the WAL', 'planned', ${now}, 0, null)`);
    const [mine] = await itemsForHome([{ s: { id: 'wal', bot: 'shop', lastWrite: 1 }, spans: [] }], env, now + 120e3);
    assert.ok(mine.some((i) => i.number === 8), 'an item only in the WAL shows');
  } finally { db.close(); }
});

test('itemsForHome: when the read-only WAL read fails, the file on disk is read; when nothing reads, the last answer stays', { skip: !hasSqlite }, async (t) => {
  const { env, now } = boardHome();
  const flaky = join(env.HOME, 'sqlite3-locked'); // Orca closing the file: its -wal/-shm are gone, a read-only open fails
  writeFileSync(flaky, `#!/bin/sh\ncase "$*" in *mode=ro*) echo 'Error: unable to open database \"file:/x/orca.db?mode=ro\": unable to open database file' >&2; exit 1;; esac\nexec sqlite3 "$@"\n`, { mode: 0o755 });
  const dead = join(env.HOME, 'sqlite3-dead');
  writeFileSync(dead, `#!/bin/sh\necho 'Error: database is locked' >&2\nexit 1\n`, { mode: 0o755 });
  const logged = [];
  const write = process.stderr.write;
  process.stderr.write = (s) => { logged.push(String(s)); return true; };
  t.after(() => { process.stderr.write = write; });
  const runs = [{ s: { id: 'a', bot: 'shop', lastWrite: 1 }, spans: [{ id: 'w', kind: 'agent', orcaIds: ['ctx_abc'] }] }];
  const [a] = await itemsForHome(runs, { ...env, ARI_SQLITE_BIN: flaky }, now);
  assert.deepEqual(a.map((i) => i.number).sort(), [1, 2, 3, 4, 5], 'a worker\'s item and the bot\'s own, from the file on disk');
  assert.ok(logged.some((l) => l.includes('DB busy or closed, read the file on disk without its WAL (sqlite: unable to open database file)')));
  const [b] = await itemsForHome(runs, { ...env, ARI_SQLITE_BIN: dead }, now + 6000);
  assert.deepEqual(b.map((i) => i.number).sort(), [1, 2, 3, 4, 5], 'unreadable: not an empty card');
  assert.ok(logged.some((l) => l.includes('DB unreadable, kept the last answer (sqlite: database is locked; on disk: database is locked)')));
  const mute = join(env.HOME, 'sqlite3-mute'); // fails with nothing on stderr: the log must not fall back to the command line
  writeFileSync(mute, '#!/bin/sh\nexit 3\n', { mode: 0o755 });
  logged.length = 0;
  await itemsForHome(runs, { ...env, ARI_SQLITE_BIN: mute }, now + 12000);
  assert.ok(logged.some((l) => l.includes('DB unreadable, kept the last answer (sqlite: exit 3; on disk: exit 3)')), logged.join(''));
  assert.ok(!logged.join('').includes(env.HOME) && !/select/i.test(logged.join('')), 'no path or SQL in the log');
  // a new worker's dispatch and the next minute change what is asked: the last rows still stand in, refiltered
  const more = [{ s: runs[0].s, spans: [...runs[0].spans, { id: 'v', kind: 'agent', orcaIds: ['ctx_new'] }] }];
  const [c] = await itemsForHome(more, { ...env, ARI_SQLITE_BIN: dead }, now + 59e3);
  assert.deepEqual(c.map((i) => i.number).sort(), [1, 2, 3, 4, 5], 'not one empty poll');
  const [d] = await itemsForHome(more, { ...env, ARI_SQLITE_BIN: dead }, now + 61e3);
  assert.deepEqual(d, [], 'a minute after the last good read: no stale items');
});

test('Home items: strict live hides titles, basic keeps them', () => {
  const items = [{ uid: 'u1', number: 7, title: 'QA before release', status: 'done', prs: 1, agents: ['ext:task_1'] }];
  const live = { sessions: [{ id: 's', title: 't', items, agents: [{ id: 'a', name: 'w', task: 'secret task' }] }] };
  assert.ok(!JSON.stringify(createRedactor({ mode: 'basic' }).apply('live', live)).includes('secret task'), 'a task is a message body');
  assert.equal(createRedactor({ mode: 'basic' }).apply('live', live).sessions[0].items[0].title, 'QA before release');
  assert.notEqual(createRedactor({ mode: 'strict' }).apply('live', live).sessions[0].items[0].title, 'QA before release');
});
