import test from 'node:test';
import assert from 'node:assert/strict';
import { workerBlocks } from '../src/team-workers.js';
import { teamSummary, teamLanes } from '../src/server/team.js';
import { createRedactor } from '../src/model/redact.js';
import { mergeParts, workerBoxes, workerRows, workerSuffix } from '../web/team-strip.js';

const coordinator = '11111111-1111-1111-1111-111111111111';
const session = '22222222-2222-2222-2222-222222222222';
const brief = `You are working inside Orca, a multi-agent IDE. You are a dispatched worker.
Your coordinator's Orca session ID is: orca_session_id:${coordinator}
Your task ID is: task_a
Your Orca session ID is: orca_session_id:${session}
--dispatch-id ctx_a`;
const record = { session, brief, provider: 'codex', workspace: 'repo::/private/example', start: 100, end: 200, state: 'completed' };
const bots = [{ id: 'bot', folder: 'dev', chatSessionId: coordinator }];
const dispatch = { session, coordinator, task: 'task_a', dispatch: 'ctx_a' };
const owner = { workspace: record.workspace, bot: 'bot', task: 'task_a' };
const now = 600000;
const running = { ...record, start: 500000, end: null, state: 'running', open: 1 };
const blocks = (records, dispatches = [], owners = [], roster = bots) => workerBlocks({ records, dispatches, owners, bots: roster }, 0, now, true);

test('anchored first prompt, matching dispatch and unambiguous ownership only', () => {
  assert.equal(blocks([record], [dispatch]).length, 1);
  assert.equal(blocks([record], [dispatch], [{ ...owner, name: 'Example workspace' }])[0].workspace, 'Example workspace');
  assert.equal(blocks([{ ...record, provider: 'claude' }])[0].agent, 'Claude');
  assert.deepEqual(blocks([{ ...record, brief: `quote: ${brief}` }]), []);
  assert.deepEqual(blocks([record], [{ ...dispatch, coordinator: session }]), []);
  assert.deepEqual(blocks([record], [], [{ ...owner, bot: 'someone' }]), []);
  const retired = [{ ...bots[0], chatSessionId: 'new' }];
  assert.equal(blocks([record], [], [owner], retired).length, 1);
  assert.deepEqual(blocks([record], [], [{ ...owner, task: 'task_b' }], retired), []);
  assert.deepEqual(blocks([record], [], [], retired), []);
});

test('follow-ups merge across short gaps; settled and historical turns never pulse', () => {
  const workers = blocks([running, record, { ...record, start: 300, end: 400 }, running]);
  assert.deepEqual(workers.map(({ at, end, active }) => [at, end, active]), [[100, 400, false], [500000, now, true]]);
  assert.equal(blocks([{ ...running, open: 0 }]).some(worker => worker.active), false);
  assert.doesNotMatch(JSON.stringify(workers), /private|ctx_a|task_a|22222222/);
  const home = { id: 'home', bot: 'dev', botName: 'Dev', workerBlocks: workers, items: [] };
  const body = { sessions: [], bots: [home] };
  const team = teamSummary(body, { now });
  assert.equal(team.bots[0].sid, 'home');
  assert.equal(team.bots[0].lineKind, 'running');
  assert.equal(team.bots[0].workerCount, 1);
  assert.equal(team.counts.working, 0);
  assert.deepEqual(team.lanes.requests, []);
  const history = teamLanes([home], now, { from: 10, to: 550000 });
  assert.equal(history.workers.some(worker => worker.active), false);
  assert.doesNotMatch(JSON.stringify(teamSummary(createRedactor({ mode: 'strict' }).apply('live', body), { now })), /example/);
  const merged = mergeParts([history, team.lanes], team.lanes.window, now);
  assert.equal(merged.workers.length, 2);
  assert.equal(merged.workers.at(-1).active, true);
});

test('worker rows keep follow-ups together and expose overflow once per worker', () => {
  const workers = ['a', 'b', 'c'].map(id => ({ id, at: 10, end: 40 }));
  const rows = workerRows([...workers, { id: 'a', at: 60, end: 70 }]);
  assert.deepEqual(rows.blocks.map(block => block.row), [0, 1, 0]);
  assert.equal(rows.extra, 1);
  assert.equal(rows.height, 20);
});

test('narrow lanes keep the blocks while labels and counts yield', () => {
  assert.deepEqual([320, 239, 209].map(width => workerSuffix(2, width)), [' · 2 workers', ' · 2', '']);
  assert.equal(workerSuffix(1, 240), ' · 1 worker');
  const model = { window: { from: 0, to: now, live: true }, workers: blocks([running]) };
  const [box] = workerBoxes(model, new Map([['dev', 20]]), time => time / 10000, 30, true);
  assert.deepEqual([box.height, box.width, box.active, box.text], [8, 10, true, '']);
  assert.deepEqual(workerBoxes({ window: model.window }, new Map([['dev', 20]]), time => time, 30, true), []);
});
