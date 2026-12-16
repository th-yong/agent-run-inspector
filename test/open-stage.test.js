// An open request's stage (made-up data): the receiver's turn as its log tells it, the item it made or touched (one
// it owns, only one), and the order the rules are read in: a reply, the chain, the item, the turn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BotMail } from '../src/adapters/claude-code/orca.js';
import { sentVia, teamSummary, withItems, withVia } from '../src/server/team.js';
import { createRedactor } from '../src/model/redact.js';
import { LIKELY_DONE_MS, laneModel, stageOf } from '../web/team-model.js';

const now = 500_000_000; const M = 60e3;

// ---- the receiver's log: each request's turn ----
const RULE = '────────────────────────────────────────';
const mail = (id, from, kind, subject, payload = { botRequest: { from } }) =>
  `──── From: ORCA_SESSION_ID:X (orca_session_id:x) (${kind}) ────\nSubject: ${subject}\nBody.\n[Payload: ${JSON.stringify(payload)}]\n[Reply: orca orchestration reply --id ${id} --body "..."]\n${RULE}`;
const user = (text) => ({ type: 'user', message: { content: text } });
const bash = (id, command) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
const result = (id, text) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
function feed(recs) {
  const b = new BotMail();
  recs.forEach((r, i) => { const ts = 1000 * (i + 1); if (r.type === 'assistant') b.onAssistant(r, ts); else if (r.type === 'attachment') b.onAttachment(r, ts); else b.onUser(r, ts); });
  return b.mailOut();
}

test('turn facts: start, last work, end, and the item numbers its `bot item` calls printed', () => {
  const out = feed([
    user(mail('msg_a', 'Lead', 'handoff', 'Build it')),
    bash('t1', 'O=orca; $O bot item add --title "Build it" --done-means x'), result('t1', 'item 12 · Planned · Build it · Home'),
    bash('t2', 'orca bot item list'), result('t2', 'item 13 · Done · old · Home\nitem 14 · Planned · other · Home'), // a list touches nothing
    user(mail('msg_b', 'Planner', 'handoff', 'Next job')),
  ]);
  assert.deepEqual(out.map(({ id, start, worked, ended, items }) => ({ id, start, worked, ended, items })), [
    { id: 'msg_a', start: 1000, worked: 4000, ended: 6000, items: [12] },
    { id: 'msg_b', start: 6000, worked: undefined, ended: undefined, items: undefined },
  ]);
});

test('turn facts: mail queued mid-turn starts no turn of its own and ends the one running', () => {
  const out = feed([
    user(mail('msg_a', 'Lead', 'handoff', 'Build it')),
    bash('t1', 'orca bot item set 12 --status working'), result('t1', 'item 12 · In progress · Build it · Home'),
    { type: 'attachment', attachment: { type: 'queued_command', prompt: mail('msg_b', 'Lead', 'handoff', 'Other job') } },
    bash('t2', 'orca bot item add --title "Other"'), result('t2', 'item 20 · Planned · Other · Home'),
  ]);
  assert.deepEqual(out.map((m) => [m.id, m.ended, m.items]), [['msg_a', 4000, [12]], ['msg_b', undefined, undefined]], 'item 20 is tied to neither');
});

// ---- the item a turn printed: the receiver's own, exactly one ----
const item = (number, owner, status = 'working', extra = {}) => [number, { number, title: `Item ${number}`, status, owner, activityAt: now - 5 * M, closedAt: null, ...extra }];
test('withItems: one item the receiver owns links; two of its own, or only another bot\'s, link none', () => {
  const byNumber = new Map([item(1, 'acme-dev'), item(2, 'acme-dev'), item(3, 'acme-qa')]);
  const s = { id: 'd', bot: 'acme-dev', botName: 'Dev', mail: [
    { id: 'a', type: 'handoff', items: [1, 3] }, { id: 'b', type: 'handoff', items: [1, 2] }, { id: 'c', type: 'handoff', items: [3] }, { id: 'd', type: 'handoff', items: [1, 1] }] };
  const [out] = withItems([s], byNumber);
  assert.deepEqual(out.mail.map((m) => m.item?.number ?? null), [1, null, null, 1]);
  assert.ok(out.mail.every((m) => !('items' in m)), 'the printed numbers never leave');
  assert.equal(withItems([{ ...s, host: 'box' }], byNumber)[0].mail[0].item, undefined, "a remote host's bot: not this Mac's board");
});

test('withItems: finishing old work cannot close a new request; check ambiguity before age', () => {
  const byNumber = new Map([
    item(1, 'dev', 'done', { createdAt: 999, closedAt: 2000 }),
    item(2, 'dev', 'done', { createdAt: 1000, closedAt: 2000 }),
    item(3, 'dev', 'working', { createdAt: 900 }),
  ]);
  const requests = [[1], [2], [1, 2], [3]].map((items) => ({ type: 'handoff', start: 1000, items }));
  const [out] = withItems([{ bot: 'dev', mail: requests }], byNumber);
  assert.deepEqual(out.mail.map((request) => request.item?.number), [undefined, 2, undefined, undefined]);
  assert.ok(!('createdAt' in out.mail[1].item));
});

test('redaction hides an item title and its Waiting note with the subject', () => {
  const body = createRedactor({ mode: 'basic' }).apply('live', { sessions: [{ id: 's', mail: [{ type: 'handoff', subject: 's', item: { number: 1, title: 'secret', status: 'waiting', wait: 'secret too' } }] }] });
  const i = body.sessions[0].mail[0].item;
  assert.notEqual(i.title, 'secret'); assert.equal(i.wait, undefined); assert.equal(i.status, 'waiting');
});

// ---- the stage: which rule holds ----
const ask = (id, from, to, at, extra = {}) => ({ id, from, to, type: 'handoff', subject: `Job ${id}`, at, ...extra });
const ctx = (mail, roster = {}) => ({ mail, now, roster: new Map(Object.entries(roster)) });
const idle = { status: 'ok', lastWrite: now - 40 * M };
const running = { status: 'running', lastWrite: now };

test('priority: a reply beats the chain, the chain beats the item, the item beats the turn', () => {
  const kid = ask('k', 'Dev', 'Reviewer', now - 20 * M, { via: 'h', item: { number: 9, title: 'Review', status: 'waiting', wait: 'merge  of #65', activityAt: now - 10 * M } });
  const h = ask('h', 'Lead', 'Dev', now - 30 * M, { item: { number: 8, title: 'Build', status: 'working', activityAt: now - 25 * M }, start: now - 30 * M, worked: now - 21 * M, ended: now - 21 * M });
  const r = { Dev: idle, Reviewer: running };
  assert.deepEqual(stageOf({ ...h, answer: { at: now - M } }, ctx([h, kid], r)), { kind: 'done', bot: 'Dev', label: 'done', since: now - M, source: 'reply' });
  assert.deepEqual(stageOf(h, ctx([h, kid], r)), { kind: 'waiting-bot', bot: 'Reviewer', label: 'waiting: merge of #65', since: now - 10 * M, source: 'chain', via: 'Dev', basis: 'item',
    item: { number: 9, title: 'Review', status: 'waiting' } });
  const closedKid = { ...kid, answer: { at: now - 2 * M } };
  assert.deepEqual(stageOf(h, ctx([h, closedKid], r)).source, 'item', 'every handoff down the chain closed: the item');
  assert.equal(stageOf({ ...h, item: undefined }, ctx([h, closedKid], r)).kind, 'working', 'no item, quiet 21 min: not yet likely done');
});

test('chain: followed to its newest open handoff, two hops down; the one who passed it last is `via`', () => {
  const a = ask('a', 'Lead', 'Planner', now - 50 * M);
  const b = ask('b', 'Planner', 'Dev', now - 40 * M, { via: 'a' });
  const c = ask('c', 'Dev', 'Reviewer', now - 30 * M, { via: 'b', start: now - 30 * M });
  const other = ask('x', 'QA', 'Reviewer', now - 35 * M, { via: 'a' }); // not sent by a's receiver
  const s = stageOf(a, ctx([a, b, c, other], { Reviewer: idle }));
  assert.deepEqual([s.bot, s.kind, s.source, s.via, s.basis], ['Reviewer', 'unread', 'chain', 'Dev', 'session']);
});

test('item: In progress and Planned working, Waiting on a bot with its note, Needs you on you; Done and Canceled close it', () => {
  const at = (status, extra) => stageOf(ask('h', 'Lead', 'Dev', now - 10 * M, { item: { number: 1, title: 'T', status, activityAt: now - M, closedAt: null, ...extra } }), ctx([], { Dev: idle }));
  assert.deepEqual(['working', 'planned', 'waiting', 'needs_you'].map((s) => [at(s).kind, at(s).label]),
    [['working', 'working'], ['working', 'working'], ['waiting-bot', 'waiting'], ['waiting-owner', 'waiting on you']]);
  assert.equal(at('waiting', { wait: 'the owner to approve the release notes and the store page copy' }).label, 'waiting: the owner to approve the release notes…', 'a long note is cut at 40 with …')
  for (const st of ['done', 'canceled']) assert.deepEqual([at(st, { closedAt: now - M }).kind, at(st, { closedAt: now - M }).source], ['done', 'item']);
});

test('turn: unread, working while its turn runs, quiet; likely done from 30 minutes', () => {
  const h = (extra) => ask('h', 'Lead', 'Dev', now - 60 * M, extra);
  const st = (m, r) => { const s = stageOf(m, ctx([m], { Dev: r })); return [s.kind, s.label]; };
  assert.deepEqual(st(h({ start: now - 60 * M }), running), ['unread', 'unread'], 'arrived, the agent has not answered yet');
  assert.deepEqual(st(h({ start: now - 60 * M, worked: now - M }), running), ['working', 'working']);
  assert.deepEqual(st(h({ start: now - 60 * M, worked: now - LIKELY_DONE_MS + 1000, ended: now - M }), running), ['working', 'quiet 29m'], 'its turn ended 29m59s ago');
  assert.deepEqual(st(h({ start: now - 60 * M, worked: now - LIKELY_DONE_MS, ended: now - M }), running), ['likely-done', 'quiet 30m, no reply']);
  assert.deepEqual(st(h({ start: now - 60 * M, worked: now - 31 * M }), idle), ['likely-done', 'quiet 31m, no reply'], 'its turn never ended but the run stopped');
  assert.deepEqual(st(h({}), running), ['working', 'working'], 'queued mid-turn (no turn of its own): the run');
  assert.deepEqual(st(h({}), idle), ['likely-done', 'quiet 40m, no reply'], 'queued, the run quiet since');
});

// ---- the chain's fallback match never ties a handoff it should not ----
test('no false chain: another subject, or a send outside ±2 min, leaves the stage to the receiver itself', () => {
  const lead = { id: 'L', bot: 'acme-lead', botName: 'Lead', lastWrite: now, status: 'ok', mail: [] };
  const dev = (got) => ({ id: 'D', bot: 'acme-dev', botName: 'Dev', lastWrite: now - 40 * M, status: 'ok', mail: [ask('h', 'Lead', 'Dev', now - 50 * M, { start: now - 50 * M, worked: now - 45 * M, ended: now - 45 * M })], sent: [{ at: now - 45 * M, in: 'h', sends: [{ to: 'Reviewer', subject: 'Review #65' }] }] });
  const rev = (subject, at) => ({ id: 'R', bot: 'acme-rev', botName: 'Reviewer', lastWrite: now, status: 'running', mail: [{ id: 'k', from: 'Dev', type: 'handoff', subject, at, start: at, worked: now }] });
  const stage = (subject, at) => {
    const runs = [lead, dev(), rev(subject, at)];
    const via = sentVia(runs.map((r) => ({ name: r.botName, mail: r.mail, sent: r.sent })));
    return laneModel(withVia(runs, via), now, {}).requests.find((q) => q.id === 'h').stage;
  };
  assert.deepEqual([stage('Review #65', now - 45 * M + 119e3).source, stage('Review #65', now - 45 * M + 119e3).bot], ['chain', 'Reviewer'], 'same subject within 2 min');
  assert.deepEqual([stage('Review #66', now - 45 * M).source, stage('Review #66', now - 45 * M).kind], ['session', 'likely-done'], 'another subject');
  assert.equal(stage('Review #65', now - 45 * M + 121e3).source, 'session', 'sent 2m01s apart');
  assert.equal(stage('Review #65', now - 45 * M - 121e3).source, 'session', 'logged 2m01s before the send');
});

test('laneModel: an item marked Done closes its request (closeBy item, out of the open list); a past window has no stage', () => {
  const dev = { id: 'D', bot: 'acme-dev', botName: 'Dev', lastWrite: now, status: 'ok', mail: [
    ask('h', 'Lead', 'Dev', now - 50 * M, { item: { number: 1, title: 'T', status: 'done', closedAt: now - 10 * M, activityAt: now - 10 * M } }),
    ask('g', 'Lead', 'Dev', now - 40 * M, { start: now - 40 * M })] };
  const lead = { id: 'L', bot: 'acme-lead', botName: 'Lead', lastWrite: now, status: 'ok', mail: [] };
  const m = laneModel([lead, dev], now);
  const h = m.requests.find((q) => q.id === 'h');
  assert.deepEqual([h.end, h.closeBy, h.expired, h.stage.kind, h.stage.source], [now - 10 * M, 'item', undefined, 'done', 'item']);
  assert.equal(m.requests.find((q) => q.id === 'g').stage.kind, 'unread');
  assert.equal(laneModel([lead, dev], now, { from: now - 2 * 60 * M, to: now - M }).requests.find((q) => q.id === 'g').stage, undefined);
  const team = teamSummary({ sessions: [], today: [], bots: [lead, dev] }, { now });
  assert.deepEqual(team.lanes.requests.map((q) => [q.id, q.end == null, q.stage.kind]), [['h', false, 'done'], ['g', true, 'unread']], '/api/team carries it');
});

test('chain: a handoff sent in the turn an answer to its own question started still counts; so does working on after it', () => {
  const h = ask('h', 'Lead', 'Planner', now - 60 * M, { start: now - 60 * M, worked: now - 55 * M, ended: now - 55 * M });
  const q = { ...ask('q', 'Planner', 'Designer', now - 56 * M, { via: 'h' }), type: 'question', answer: { at: now - 40 * M } };
  const back = { id: 'r', from: 'Designer', to: 'Planner', type: 'reply', requestId: 'q', at: now - 40 * M, start: now - 40 * M, worked: now - M };
  const d = ask('d', 'Planner', 'Dev', now - 38 * M, { via: 'q', start: now - 38 * M, worked: now - 2 * M });
  const s = stageOf(h, ctx([h, q, back, d], { Planner: running, Dev: running }));
  assert.deepEqual([s.bot, s.kind, s.source, s.via], ['Dev', 'working', 'chain', 'Planner']);
  const alone = stageOf(h, ctx([h, q, back], { Planner: running }));
  assert.deepEqual([alone.bot, alone.kind, alone.since], ['Planner', 'working', now - 40 * M], "no handoff: Planner works on in the answer's turn, not quiet since 55m");
});

test('a Done item closes its request only once nothing down its chain is open (the chain comes first)', () => {
  const done = { number: 1, title: 'T', status: 'done', closedAt: now - 5 * M, activityAt: now - 5 * M };
  const h = ask('h', 'Lead', 'Dev', now - 30 * M, { item: done });
  const k = ask('k', 'Dev', 'Reviewer', now - 20 * M, { via: 'h', start: now - 20 * M, worked: now - M });
  assert.deepEqual([stageOf(h, ctx([h, k], { Reviewer: running })).source, stageOf(h, ctx([h, k], { Reviewer: running })).bot], ['chain', 'Reviewer']);
  const bots = ['Lead', 'Dev', 'Reviewer'].map((name) => ({ id: name, bot: name, lastWrite: now, mail: [h, k].filter((request) => request.to === name) }));
  const team = teamSummary({ sessions: [], bots }, { now });
  assert.equal(team.lanes.requests.filter((request) => request.end == null).length, 2);
  assert.equal(team.counts.pending, 2);
  const kDone = { ...k, answer: { at: now - 10 * M } };
  assert.deepEqual(stageOf(h, ctx([h, kDone], {})), { kind: 'done', bot: 'Dev', label: 'done', since: now - 5 * M, source: 'item', item: { number: 1, title: 'T', status: 'done' } });
});

test('turn facts: more items than the cap print, none link (a cut list could hide a second item of its own)', () => {
  const many = Array.from({ length: 21 }, (_, i) => `item ${i + 1} · Planned · t · Home`).join('\n');
  const out = feed([user(mail('msg_a', 'Lead', 'handoff', 'Build it')), bash('t1', 'orca bot item set 1 --status working'), result('t1', many)]);
  assert.equal(out[0].items, undefined);
});

test("cards: a request its item closed reads Done, not 'no reply yet'", async () => {
  const { cardOf } = await import('../web/team-model.js');
  const c = cardOf({ ...ask('h', 'Lead', 'Dev', now - 30 * M), end: now - 5 * M, closeBy: 'item' }, { from: now - 60 * M, to: now, live: true }, now, true);
  assert.deepEqual([c.state, c.expired, c.age], ['done', false, null]);
});
