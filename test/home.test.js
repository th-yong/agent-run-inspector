// Home screen logic (made-up data): which agents a lane draws, calls per minute, the system sampler's
// history, and a session's recent calls for the event stream.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laneOf, callsPerMin, mergeHistory, sparkPath, newestRuns, botCardId } from '../web/home.js';
import { createSystemSampler, HISTORY_MS, memFromLevel } from '../src/server/system.js';
import { recentCalls, briefAgents } from '../src/server/api.js';

const ag = (id, depth, status, extra = {}) => ({ id, name: id, depth, status, start: 0, end: status === 'running' ? null : 10, calls: 0, parentId: null, ...extra });

test('laneOf: working agents first (capped), then the latest finished ones; a sub-agent hangs from its shown parent', () => {
  const session = { agents: [
    ag('root', 0, 'running'),
    ag('w1', 1, 'running', { parentId: 'root', nowStart: 5 }),
    ag('w2', 1, 'running', { parentId: 'root', nowStart: 9 }),
    ag('sub', 2, 'running', { parentId: 'w1', nowStart: 7 }),
    ag('lost', 2, 'running', { parentId: 'gone', nowStart: 1 }),
    ag('d1', 1, 'ok', { end: 50 }), ag('d2', 1, 'error', { end: 80 }), ag('d3', 1, 'ok', { end: 20 }),
  ] };
  const l = laneOf(session, 3, 2);
  assert.equal(l.root.id, 'root');
  assert.deepEqual(l.nodes.map((n) => [n.id, n.from, n.col]), [['w2', 'root', 1], ['sub', 'w1', 2], ['w1', 'root', 1], ['d2', 'root', 1], ['d1', 'root', 1]]);
  assert.deepEqual([l.more, l.done], [1, 1]);
});

test('laneOf: a worker that did an Orca work item hangs from it; a bot\'s own items list too, in the card\'s order', () => {
  const now = 100 * 3600e3;
  const session = {
    agents: [ag('root', 0, 'running'), ag('w1', 1, 'running', { nowStart: 5 }), ag('w2', 1, 'running', { nowStart: 9 }), ag('w3', 1, 'running', { nowStart: 1 })],
    items: [
      { uid: 'a', title: 'A', status: 'working', prs: 0, agents: ['w1', 'w3'], activityAt: 1 },
      { uid: 'b', title: 'B', status: 'done', prs: 1, agents: ['gone'], closedAt: now },
      { uid: 'c', title: 'C', status: 'needs_you', prs: 0, agents: [], activityAt: 2 },
      { uid: 'd', title: 'D', status: 'planned', prs: 0, agents: [], activityAt: 9 },
      { uid: 'e', title: 'E', status: 'planned', prs: 0, agents: [], activityAt: 8 },
      { uid: 'f', title: 'F', status: 'done', prs: 0, agents: [], closedAt: now - 3600e3 },
      { uid: 'g', title: 'G', status: 'done', prs: 0, agents: [], closedAt: now - 30 * 3600e3 },
    ],
  };
  const l = laneOf(session, undefined, undefined, { now });
  assert.deepEqual(l.nodes.map((n) => [n.id, n.from]), [['w2', 'root'], ['w1', 'item:a'], ['w3', 'item:a']]);
  assert.deepEqual(l.items.map((i) => i.id), ['item:c', 'item:a', 'item:d', 'item:e'], 'needs you, in progress, planned; a worker\'s item none of whose workers show is left out');
  assert.deepEqual(l.itemsRest.map((i) => i.uid), ['f'], 'folded; a day-old done item is gone');
  assert.deepEqual(laneOf(session, undefined, undefined, { now, open: true }).items.map((i) => i.uid), ['c', 'a', 'd', 'e', 'f']);
  assert.deepEqual(laneOf({ agents: session.agents }).items, []);
});

test('callsPerMin counts only calls made since the last look; a newly seen agent brings no past', () => {
  const seen = new Map();
  const s = (calls) => [{ agents: [{ id: 'a', calls }] }];
  assert.equal(callsPerMin(s(500), seen, 3000), 0, 'first look: nothing to compare');
  assert.equal(callsPerMin(s(503), seen, 3000), 60);
  assert.equal(callsPerMin([{ agents: [{ id: 'a', calls: 503 }, { id: 'b', calls: 9000 }] }], seen, 3000), 0, 'a new agent is not a spike');
  assert.equal(callsPerMin(s(400), seen, 3000), 0, 'never negative');
});

test('system sampler: CPU from the change between samples, history for the last 15 minutes after `since`', async () => {
  let busy = 0;
  let t = 1_000_000;
  const cpus = () => [{ times: { user: busy, nice: 0, sys: 0, idle: 1000 - busy + t, irq: 0 } }];
  const sample = createSystemSampler({ cpus, memUsed: async () => 0.4, clock: () => t });
  const a = await sample();
  assert.equal(a.cpu, null, 'no earlier sample yet');
  assert.deepEqual(a.history, []);
  busy = 999; t += 100;
  assert.equal((await sample()).t, a.t, 'asked again within 1.5 s: the same sample');
  busy = 0; t -= 100;
  busy = 300; t += 2000; // 300 busy, 1700 idle
  const b = await sample();
  assert.ok(Math.abs(b.cpu - 0.15) < 1e-9);
  assert.equal(b.mem.used, 0.4);
  t += 2000;
  const c = await sample(b.t);
  assert.deepEqual(c.history.map((h) => h.t), [c.t], 'only what is newer than `since`');
  t += HISTORY_MS + 1;
  const d = await sample();
  assert.deepEqual(d.history.map((h) => h.t), [d.t], 'older than 15 minutes is dropped');
});

test('recentCalls: newest calls first with their agent; briefAgents carries parent and model', () => {
  const spans = [
    { id: 'r', kind: 'agent', name: 'Orchestrator', depth: 0, status: 'running', start: 0 },
    { id: 'w', kind: 'agent', name: 'tests', parentId: 'r', depth: 1, status: 'running', start: 1, model: 'claude-x' },
    { id: 'c1', kind: 'llm', parentId: 'r', name: 'claude-x', model: 'claude-x', status: 'ok', start: 2, end: 3 },
    { id: 'c2', kind: 'tool', parentId: 'w', name: 'Bash', command: 'npm test', toolCategory: 'shell', status: 'running', start: 5 },
    { id: 'x', kind: 'tool', parentId: 'nobody', name: 'Read', status: 'ok', start: 9 },
  ];
  assert.deepEqual(recentCalls(spans).map((c) => [c.id, c.agent, c.end]), [['c2', 'tests', null], ['c1', 'Orchestrator', 3]]);
  assert.equal(recentCalls(spans)[0].command, 'npm test');
  const w = briefAgents(spans).find((a) => a.id === 'w');
  assert.deepEqual([w.parentId, w.model], ['r', 'claude-x']);
});

test('mergeHistory keeps time moving forward when two answers overlap', () => {
  const h = mergeHistory([], [{ t: 1 }, { t: 2 }, { t: 3 }]);
  mergeHistory(h, [{ t: 2 }, { t: 3 }, { t: 4 }]);
  assert.deepEqual(h.map((x) => x.t), [1, 2, 3, 4]);
});

test('sticky bar sparkline: the last 5 minutes only, scaled to 48x14', () => {
  const now = 1e6;
  const d = sparkPath([{ t: now - 6 * 60e3, v: 1 }, { t: now - 5 * 60e3, v: 0 }, { t: now, v: 1 }, { t: now - 60e3, v: null }], now, 1);
  assert.equal(d, 'M0.0 13.0 L48.0 1.0'); // the 6-minute-old sample and the empty one are left out
  assert.equal(sparkPath([], now, 1), '');
});

test('memory level: empty or cut sysctl output is no reading (—), not 100% used', () => {
  assert.equal(memFromLevel('86\n'), 0.14);
  assert.equal(memFromLevel('0'), 1);
  for (const out of ['', ' \n', undefined, 'sysctl: x', '8.5']) assert.equal(memFromLevel(out), null);
});

test('a remote host with no memory reading says "memory —", not "memory 0%"', async () => {
  const { S } = await import('../web/strings.js');
  const at = (mem) => S.home.remoteLoad('box', '1.0', 8, '0.5', '0.4', mem);
  assert.match(at(0.42), / · memory 42%$/);
  assert.match(at(null), / · memory —$/);
  assert.doesNotMatch(at(undefined), /memory/); // an older host that sends no memory
});

test('newestRuns: a bot\'s line goes on its newest card only; older cards keep their own end', () => {
  const runs = [{ id: 'a', bot: 'dev', botName: 'Dev', lastWrite: 5 }, { id: 'b', bot: 'dev', botName: 'Dev', lastWrite: 9 }, { id: 'c', bot: 'qa', lastWrite: 1 }, { id: 'cli', lastWrite: 99 },
    { id: 'r', bot: 'dev', botName: 'Dev', routine: true, lastWrite: 50 }, { id: 'far', bot: 'dev', botName: 'Dev', host: 'mini', lastWrite: 60 }];
  assert.deepEqual([...newestRuns(runs)], [['Dev', 'b'], ['qa', 'c']]);
});

test('botCardId: ?bot= points at the bot\'s newest run; an unknown name points nowhere', () => {
  const runs = [
    { id: 'old', bot: 'b1', botName: 'Scout', lastWrite: 1 },
    { id: 'new', bot: 'b1', botName: 'Scout', lastWrite: 2 },
    { id: 'tidy', bot: 'b1', botName: 'Scout', routine: true, lastWrite: 3 },
    { id: 'chat', lastWrite: 4 },
  ];
  assert.equal(botCardId(runs, 'Scout'), 'new');
  assert.equal(botCardId([runs[2]], 'Scout'), 'tidy'); // only a scheduled run on the page: still its card
  assert.equal(botCardId(runs, 'Nobody'), null);
  assert.equal(botCardId([], 'Scout'), null);
});

test('?bot= scrolls to its card in the poll\'s draw frame, after calls.draw() grows the cards above it', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../web/home.js', import.meta.url), 'utf8');
  const poll = src.slice(src.indexOf('async function pollLive'), src.indexOf('async function pollSystem'));
  const frame = poll.match(/requestAnimationFrame\(\(\) => \{ if \(flowView === 'work'\) \{[^\n]*\n/)?.[0] ?? '';
  assert.ok(frame.indexOf('calls.draw()') >= 0 && frame.indexOf('focusCard(target)') > frame.indexOf('calls.draw()'), frame);
  assert.equal(poll.match(/focusCard\(/g).length, 1); // nowhere earlier in the poll
});
