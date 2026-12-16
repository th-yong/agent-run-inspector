// The Team view's works (made-up data): which requests are one piece of work, their step numbers, and the matcher
// that ties a received request to the message its sender was handling (the sender's own log).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laneModel, workName, worksOf } from '../web/team-model.js';
import { openTitle } from '../web/lane-layout.js';
import { createRedactor } from '../src/model/redact.js';
import { sentVia, withVia } from '../src/server/team.js';
import { BotMail, sendsIn } from '../src/adapters/claude-code/orca.js';

const now = 200_000_000; const M = 60e3;
const bot = (name, mail = []) => ({ id: name, bot: `acme-team-${name.toLowerCase()}`, botName: name, lastWrite: now, status: 'ok', mail });
const msg = (id, from, type, subject, at, extra = {}) => ({ id, from, type, subject, at, ...extra });

// Lead → Planner, Planner asks Designer while on it, Designer's reply wakes Planner, which hands to Dev and QA at once
const chain = () => [
  bot('Lead', []),
  bot('Planner', [msg('h1', 'Lead', 'handoff', '[ari] Sidebar plugin', now - 50 * M), msg('r1', 'Designer', 'reply', 'Re: Look?', now - 30 * M, { requestId: 'q1' })]),
  bot('Designer', [msg('q1', 'Planner', 'question', 'Look?', now - 40 * M, { via: 'h1' })]),
  bot('Dev', [msg('h2', 'Planner', 'handoff', 'Build the sidebar', now - 25 * M, { via: 'q1' })]), // sent in the turn r1 started
  bot('QA', [msg('h3', 'Planner', 'handoff', 'Test plan for the sidebar', now - 24.5 * M, { via: 'q1' })]),
];

test('(1)(2) a request sent while handling a message joins its work, a reply\'s turn too; one sender at once shares a number', () => {
  const m = laneModel(chain(), now);
  assert.deepEqual(m.requests.map((q) => [q.id, q.work, q.step, q.label]), [
    ['h1', 'h1', 1, 'Sidebar plugin'], ['q1', 'h1', 2, '? Sidebar plugin'], ['h2', 'h1', 3, 'Sidebar plugin'], ['h3', 'h1', 3, 'Sidebar plugin']]);
  const w = m.works.h1;
  assert.deepEqual([w.name, w.from, w.end, w.steps.map((s) => [s.step, s.from, s.to, s.end])], ['Sidebar plugin', 'Lead', null, [
    [1, 'Lead', 'Planner', null], [2, 'Planner', 'Designer', now - 30 * M], [3, 'Planner', 'Dev', null], [3, 'Planner', 'QA', null]]]);
  assert.equal(m.requests[0].subject, '[ari] Sidebar plugin', 'the card keeps the whole subject');
});

test('OPEN cleans the linked title and first handoff without changing the message', () => {
  const sessions = chain();
  sessions[1].mail[0].subject = '[agent-run-inspector] Sidebar: th-yong/agent-run-inspector#180';
  sessions[3].mail[0].item = { number: 7, status: 'working', title: '[agent-run-inspector] 리뷰: th-yong/agent-run-inspector#184' };
  const request = laneModel(sessions, now).requests.find((row) => row.id === 'h2');
  assert.equal(openTitle(request), '리뷰 #184');
  assert.equal(request.subject, 'Build the sidebar');
  assert.equal(request.workName, 'Sidebar #180');
  assert.equal(openTitle({ ...request, stage: undefined }), 'Sidebar #180');
  assert.equal(openTitle({ workName: '[ari] Sidebar: team/ari#180' }), 'Sidebar #180');
});

test('OPEN skips hidden or blank titles and falls back to the message for older data', () => {
  const message = { subject: '[news] Already merged: team/news#65' };
  for (const title of ['(hidden)', '  ']) {
    const request = { ...message, stage: { item: { title } } };
    assert.equal(openTitle({ ...request, workName: 'Delivery time' }), 'Delivery time');
    assert.equal(openTitle(request), 'Already merged #65');
  }
  const sessions = chain();
  sessions[3].mail[0].item = { number: 7, status: 'working', title: 'Private title' };
  const hidden = createRedactor({ mode: 'basic' }).apply('live', { sessions });
  const request = laneModel(hidden.sessions, now).requests.find((row) => row.id === 'h2');
  assert.equal(openTitle(request), '(hidden)');
});

test('a work is done when every step is answered; its end is the last answer', () => {
  const s = chain();
  s[0].mail = [msg('r0', 'Planner', 'reply', 'Re: [ari] Sidebar plugin', now - 5 * M, { requestId: 'h1' })];
  s[3].mail[0].via = 'q1';
  s[1].mail.push(msg('r2', 'Dev', 'reply', 'Re: Build', now - 10 * M, { requestId: 'h2' }), msg('r3', 'QA', 'reply', 'Re: Test', now - 8 * M, { requestId: 'h3' }));
  assert.equal(laneModel(s, now).works.h1.end, now - 5 * M);
});

test('(3) the same "[project] #N" after "Re:" is one work; a similar subject without #N is not', () => {
  const s = [bot('Lead'), bot('Dev', [msg('a', 'Lead', 'handoff', '[ari] #12 Retry button', now - 30 * M), msg('b', 'Lead', 'handoff', 'Re: [ari] #12 new head', now - 20 * M),
    msg('c', 'Lead', 'handoff', '[ari] Retry button', now - 15 * M), msg('d', 'Lead', 'handoff', '[ari] Retry button again', now - 10 * M)])];
  const m = laneModel(s, now);
  assert.deepEqual(m.requests.map((q) => [q.id, q.work, q.step]), [['a', 'a', 1], ['b', 'a', 2], ['c', 'c', 1], ['d', 'd', 1]]);
  assert.equal(m.works.a.name, '#12 Retry button');
});

test('a "Re:" request with no turn joins the work it answers: the same subject once "Re:" goes, what its sender got', () => {
  const w = worksOf([
    msg('a', 'Lead', 'handoff', 'Ship the sidebar', 0, { to: 'Dev' }),
    msg('b', 'Dev', 'handoff', 'Re: Ship the sidebar', 10 * M, { to: 'Lead' }), // back to the sender, a later turn: no via
    msg('c', 'Dev', 'question', 'Re: Re: Ship the sidebar', 20 * M, { to: 'QA' }), // Dev got it: joins too
    msg('d', 'QA', 'handoff', 'Re: Ship the sidebar', 30 * M, { to: 'Lead' }), // QA got c ("Re: Re:" aside, the same)
    msg('e', 'Lead', 'handoff', 'Re: Ship the sidebar now', 40 * M, { to: 'Dev' }), // a similar subject: its own
    msg('f', 'Planner', 'handoff', 'Re: Ship the sidebar', 50 * M, { to: 'Lead' }), // Planner never got it: its own
  ]);
  assert.deepEqual([...w.values()].map((x) => [x.work.id, x.step]), [['a', 1], ['a', 2], ['a', 3], ['a', 4], ['e', 1], ['f', 1]]);
  const v = worksOf([msg('a', 'Lead', 'handoff', 'Ship', 0, { to: 'Dev' }), msg('x', 'Lead', 'handoff', 'Other', 1, { to: 'Dev' }),
    msg('b', 'Dev', 'handoff', 'Re: Ship', 10, { to: 'Lead', via: 'x' })]); // a turn to go by: it wins
  assert.equal(v.get([...v.keys()][2]).work.id, 'x');
});

test('sent while handling joins across "#N" only when one side has none: wrapping up #149 and starting #150 in one turn is two works', () => {
  const w = worksOf([
    msg('a', 'Lead', 'handoff', 'Spec the lanes', 0, { to: 'Dev' }),
    msg('b', 'Dev', 'handoff', '[ari] Review: owner/repo#149', 10, { to: 'Reviewer', via: 'a' }), // #149 joins the untagged spec
    msg('c', 'Lead', 'handoff', '[ari] #149 merged, start the card', 20, { to: 'Dev', via: 'b' }),
    msg('d', 'Lead', 'handoff', 'Card next', 30, { to: 'Dev', via: 'c' }), // untagged: still that work
    msg('e', 'Dev', 'handoff', '[ari] Review: owner/repo#150', 40, { to: 'Reviewer', via: 'd' }), // another #N: a new work
    msg('f', 'Reviewer', 'handoff', '[ari] #150 QA', 50, { to: 'QA', via: 'e' }),
  ]);
  assert.deepEqual([...w.values()].map((x) => [x.work.id, x.step]), [['a', 1], ['a', 2], ['a', 3], ['a', 4], ['e', 1], ['e', 2]]);
});

test('(4) a request with nothing to join is a one-step work; a via to a message not here joins nothing', () => {
  const s = [bot('Lead'), bot('Dev', [msg('x', 'Lead', 'handoff', 'Alone', now - 5 * M, { via: 'msg_gone' })])];
  const m = laneModel(s, now);
  assert.deepEqual([m.requests[0].work, m.requests[0].step, Object.keys(m.works)], ['x', 1, ['x']]);
});

test('the same sender twice to one bot within a minute is two steps; another sender at once is another step', () => {
  const w = worksOf([msg('a', 'Lead', 'handoff', 'Job', 0), msg('b', 'Lead', 'handoff', 'Job 2', 10e3, { via: 'a' }), msg('c', 'Lead', 'handoff', 'Job 3', 20e3, { via: 'a' })].map((m, i) => ({ ...m, to: ['Dev', 'Dev', 'QA'][i] })));
  assert.deepEqual([...w.values()].map((x) => x.step), [1, 2, 2]);
  const v = worksOf([msg('a', 'Lead', 'handoff', 'Job', 0, { to: 'Dev' }), msg('b', 'Planner', 'handoff', 'Job', 5e3, { to: 'QA', via: 'a' })]);
  assert.deepEqual([...v.values()].map((x) => x.step), [1, 2]);
});

test('R4 a broadcast is one work: one sender, the same cleaned subject, other bots within 2 minutes of the first; one step', () => {
  const to = (id, r, at, subject = '[ari] 부하 기준 다시 변경: 20', from = 'Lead') => msg(id, from, 'handoff', subject, at, { to: r });
  const w = worksOf([to('a', 'Planner', 0), to('b', 'Designer', 3e3), to('c', 'Reviewer', 61e3, 'Re: 부하 기준 다시 변경: 20'), to('d', 'Dev', 119e3), to('e', 'QA', 121e3),
    to('f', 'QA', 30e3, '부하 기준 다시 변경: 20', 'Planner'), to('g', 'Planner', 60e3, '부하 기준 변경: 10 → 12')]);
  const of = Object.fromEntries([...w].map(([m, x]) => [m.id, [x.work.id, x.step]]));
  assert.deepEqual([of.a, of.b, of.c, of.d], [['a', 1], ['a', 1], ['a', 1], ['a', 1]], 'within 2 min of the first, even past the 1-minute step');
  assert.deepEqual(of.e, ['e', 1], 'past 2 minutes: a work of its own');
  assert.deepEqual(of.f, ['f', 1], 'another sender: its own');
  assert.deepEqual(of.g, ['g', 1], 'another subject: its own');
  const again = worksOf([to('a', 'Dev', 0), to('b', 'Dev', 10e3)]); // the same bot twice: a resend, not a broadcast
  assert.deepEqual([...again.values()].map((x) => x.work.id), ['a', 'b']);
});

test('R4/R5 in the lanes: one chip\'s work says how many bots it went to and its project; names are clean', () => {
  const s = [bot('Lead'), ...['Planner', 'Designer', 'Dev'].map((n, i) => bot(n, [msg(`b${i}`, 'Lead', 'handoff', 'Re: [ari] 리뷰: acme/ari#156', now - 10 * M + i * 1e3)]))];
  const m = laneModel(s, now);
  assert.deepEqual(Object.values(m.works).map((w) => [w.name, w.to, w.project, w.steps.length]), [['리뷰 #156', 3, 'ari', 3]]);
  assert.deepEqual(m.requests.map((q) => [q.label, q.step]), [['리뷰 #156', 1], ['리뷰 #156', 1], ['리뷰 #156', 1]]);
});

test('a work keeps its id in an earlier window, so a pick survives paging', () => {
  const live = laneModel(chain(), now);
  const past = laneModel(chain(), now, { from: now - 70 * M, to: now - 10 * M });
  assert.deepEqual(new Set(past.requests.map((q) => q.work)), new Set(live.requests.map((q) => q.work)));
  const before = laneModel(chain(), now, { from: now - 45 * M, to: now - 35 * M });
  assert.deepEqual(before.works.h1.steps.map((s) => s.step), [1, 2], 'as of that window: the later steps were not sent yet');
});

test('work name: "Re:" and the [project] tags go; a subject that is only a tag stays', () => {
  assert.equal(workName('Re: Re: [ari] [ui] #152 Sidebar'), '#152 Sidebar');
  assert.equal(workName('[ari]'), '[ari]');
});

// ---- sentVia: the sender's log against the receiver's mail ----
const run = (name, mail, sent = []) => ({ name, mail, sent });
const got = (id, from, subject, at, type = 'handoff') => ({ id, from, type, subject, at });

test('sentVia: a printed id is exact, even from a call with several sends (ids are a set, never matched by order)', () => {
  const v = sentVia([run('Planner', [], [{ at: 1000, in: 'h1', ids: ['m2', 'm1'], sends: [{ to: 'Dev', subject: 'A' }] }]),
    run('Dev', [got('m1', 'Planner', 'A', 900)]), run('QA', [got('m2', 'Planner', 'B', 2000)])]);
  assert.deepEqual([...v], [['m2', 'h1'], ['m1', 'h1']]);
});

test('sentVia: no id printed (| tail -1): receiver, sender and subject within 2 minutes', () => {
  const sent = [{ at: 100_000, in: 'h1', sends: [{ to: 'dev', subject: 'Build it' }] }];
  assert.deepEqual([...sentVia([run('Planner', [], sent), run('Dev', [got('m1', 'Planner', 'Build it', 93_000)])])], [['m1', 'h1']], 'receiver name case aside');
  assert.equal(sentVia([run('Planner', [], sent), run('Dev', [got('m1', 'Planner', 'Build it', 100_000 + 121e3)])]).size, 0, 'too late');
  assert.equal(sentVia([run('Planner', [], sent), run('QA', [got('m1', 'Planner', 'Build it', 100_000)])]).size, 0, 'another receiver (a fan-out of one subject)');
  assert.equal(sentVia([run('Planner', [], sent), run('Dev', [got('m1', 'Lead', 'Build it', 100_000)])]).size, 0, 'another sender');
  assert.equal(sentVia([run('Planner', [], sent), run('Dev', [got('m1', 'Planner', 'Build it now', 100_000)])]).size, 0, 'a similar subject');
});

test('sentVia: the receiver\'s subject and the send\'s match with "Re:" aside', () => {
  const sent = [{ at: 100_000, in: 'h1', sends: [{ to: 'Lead', subject: 'Re: Build it' }] }];
  assert.deepEqual([...sentVia([run('Dev', [], sent), run('Lead', [got('m1', 'Dev', 'Build it', 101_000)])])], [['m1', 'h1']]);
  assert.deepEqual([...sentVia([run('Dev', [], [{ ...sent[0], sends: [{ to: 'Lead', subject: 'Build it' }] }]), run('Lead', [got('m1', 'Dev', 'RE: Build it', 101_000)])])], [['m1', 'h1']]);
});

test('sentVia: the same subject sent twice is ambiguous both ways and left to the other rules', () => {
  const two = [{ at: 100_000, in: 'h1', sends: [{ to: 'Dev', subject: 'Again' }] }, { at: 130_000, in: 'h9', sends: [{ to: 'Dev', subject: 'Again' }] }];
  assert.equal(sentVia([run('Planner', [], two), run('Dev', [got('m1', 'Planner', 'Again', 101_000), got('m2', 'Planner', 'Again', 131_000)])]).size, 0);
  assert.equal(sentVia([run('Planner', [], two.slice(0, 1)), run('Dev', [got('m1', 'Planner', 'Again', 101_000), got('m2', 'Planner', 'Again', 131_000)])]).size, 0);
});

test('sentVia: a status is no request; withVia marks only the named mail', () => {
  const v = sentVia([run('Planner', [], [{ at: 0, in: 'h1', ids: ['s1'], sends: [] }]), run('Dev', [got('s1', 'Planner', 'FYI', 0, 'status')])]);
  assert.equal(v.size, 0);
  const s = withVia([{ id: 'x', mail: [got('m1', 'A', 'a', 0), got('m2', 'A', 'b', 0)] }], new Map([['m1', 'h1']]));
  assert.deepEqual(s[0].mail.map((m) => m.via), ['h1', undefined]);
});

// ---- the sender's log: which sends a bot made while handling which message ----
const RULE = '────────────────────────────────────────';
const mail = (id, from, kind, subject, payload = { botRequest: { from } }) =>
  `──── From: ORCA_SESSION_ID:X (orca_session_id:x) (${kind}) ────\nSubject: ${subject}\nBody.\n[Payload: ${JSON.stringify(payload)}]\n[Reply: orca orchestration reply --id ${id} --body "..."]\n${RULE}`;
const user = (text, extra = {}) => ({ type: 'user', message: { content: text }, ...extra });
const bash = (id, command) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
const result = (id, text) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
function feed(recs) {
  const b = new BotMail();
  recs.forEach((r, i) => { const ts = 1000 * (i + 1); if (r.type === 'assistant') b.onAssistant(r, ts); else if (r.type === 'attachment') b.onAttachment(r, ts); else b.onUser(r, ts); });
  return b.sent;
}

test('sends: tied to the message whose turn they ran in, with the printed ids or the literal receiver and subject', () => {
  const sent = feed([
    user(mail('msg_a', 'Lead', 'handoff', 'Spec it')),
    bash('t1', 'O=orca; $O orchestration send --to "bot:TH-YONG Designer" --type question --subject "Look \\"here\\"?" --body x 2>&1 | tail -1'),
    result('t1', 'Next: Designer answers you by mail'),
    bash('t2', 'orca orchestration send --to bot:Dev --type handoff --subject \'Build\' --body x'),
    result('t2', 'messageId=msg_c\nNext: Dev has it'),
  ]);
  assert.deepEqual(sent, [
    { at: 2000, in: 'msg_a', sends: [{ to: 'TH-YONG Designer', subject: 'Look "here"?' }] },
    { at: 4000, in: 'msg_a', sends: [{ to: 'Dev', subject: 'Build' }], ids: ['msg_c'] },
  ]);
});

test('sends: a reply\'s turn is its request\'s; mail queued mid-turn ends it (no new turn); a status ends it', () => {
  const sent = feed([
    user(mail('msg_r', 'Designer', 'status', 'Re: Look?', { requestId: 'msg_q', botAnswer: { from: 'Designer' } })),
    bash('t1', 'orca orchestration send --to bot:Dev --type handoff --subject "A" --body x'), result('t1', 'messageId=msg_1'),
    { type: 'attachment', attachment: { type: 'queued_command', prompt: mail('msg_b', 'Lead', 'handoff', 'Other job') } },
    bash('t2', 'orca orchestration send --to bot:QA --type handoff --subject "B" --body x'), result('t2', 'messageId=msg_2'),
    user(mail('msg_s', 'QA', 'status', 'FYI')),
    bash('t3', 'orca orchestration send --to bot:QA --type question --subject "C" --body x'), result('t3', 'messageId=msg_3'),
  ]);
  assert.deepEqual(sent.map((c) => [c.in, c.ids[0]]), [['msg_q', 'msg_1']], 'B ran after Other job was queued: tied to neither');
});

const report = (dispatch) => user(`──── From: RUN:RUN_1 (run:run_1) (status) ────\nSubject: worker_done\nDone.\n[Payload: {"taskId":"task_1","dispatchId":"${dispatch}"}]\n${RULE}`);
test('sends: a worker\'s report continues the turn that started (or last instructed) that worker; an unknown worker\'s ends it', () => {
  const sent = feed([
    user(mail('msg_a', 'Lead', 'handoff', 'Build it')),
    bash('w1', 'orca orchestration worker-start --spec "x" --json | tail -1'), result('w1', 'dispatchId=ctx_w1'),
    user(mail('msg_b', 'Lead', 'handoff', 'Other job')),
    bash('w2', 'orca orchestration send --to dispatch:ctx_w2 --type handoff --subject "more" --body x'), result('w2', 'ok'),
    report('ctx_w1'),
    bash('t1', 'orca orchestration send --to bot:Reviewer --type handoff --subject "Review" --body x'), result('t1', 'messageId=msg_1'),
    report('ctx_w2'),
    bash('t2', 'orca orchestration send --to bot:QA --type handoff --subject "Test" --body x'), result('t2', 'messageId=msg_2'),
    report('ctx_unknown'),
    bash('t3', 'orca orchestration send --to bot:QA --type handoff --subject "Again" --body x'), result('t3', 'messageId=msg_3'),
    user(`${mail('msg_c', 'Lead', 'handoff', 'Job')}`, {}),
  ]);
  assert.deepEqual(sent.map((c) => [c.in, c.ids[0]]), [['msg_a', 'msg_1'], ['msg_b', 'msg_2']]);
});

test('sends: a prompt\'s text blocks decide its turn together (a reminder block after the mail does not end it)', () => {
  const sent = feed([
    { type: 'user', message: { content: [{ type: 'text', text: mail('msg_a', 'Lead', 'handoff', 'Job') }, { type: 'text', text: 'reminder' }] } },
    bash('t1', 'orca orchestration send --to bot:Dev --type handoff --subject "A" --body x'), result('t1', 'messageId=msg_1'),
  ]);
  assert.deepEqual(sent.map((c) => c.in), ['msg_a']);
});

test('sends: after a prompt that is no mail nothing is tied; Claude Code\'s own records do not end a turn; two requests at once tie nothing', () => {
  const sent = feed([
    user(mail('msg_a', 'Lead', 'handoff', 'Job')),
    user('<local-command-stdout>Compacted</local-command-stdout>'), user('reminder', { isMeta: true }),
    bash('t1', 'orca orchestration send --to bot:Dev --type handoff --subject "A" --body x'), result('t1', 'messageId=msg_1'),
    user('[Orca: your live work now, from your Items]'),
    bash('t2', 'orca orchestration send --to bot:Dev --type handoff --subject "B" --body x'), result('t2', 'messageId=msg_2'),
    user(`${mail('msg_x', 'Lead', 'handoff', 'One')}\n${mail('msg_y', 'QA', 'question', 'Two')}`),
    bash('t3', 'orca orchestration send --to bot:Dev --type handoff --subject "C" --body x'), result('t3', 'messageId=msg_3'),
  ]);
  assert.deepEqual(sent.map((c) => c.ids[0]), ['msg_1']);
});

test('sends: a shell loop ("bot:$b", "$S") has no literal send; with no id printed the call is not kept', () => {
  assert.deepEqual(sendsIn('for b in Dev QA; do orca orchestration send --to "bot:$b" --type handoff --subject "Go" --body x | tail -1; done'), []);
  assert.deepEqual(sendsIn('orca orchestration send --to bot:Dev --type handoff --subject "$S" --body x'), []);
  assert.deepEqual(sendsIn('orca orchestration send --to bot:Dev --type status --subject "FYI" --body x'), [], 'a status starts no step');
  assert.deepEqual(sendsIn('orca orchestration send --to bot:Dev --type handoff --subject "A" --body x; orca orchestration send --to bot:QA --type question --subject "B"'),
    [{ to: 'Dev', subject: 'A' }, { to: 'QA', subject: 'B' }], 'each send of one call');
  const sent = feed([user(mail('msg_a', 'Lead', 'handoff', 'Job')),
    bash('t1', 'for b in Dev QA; do orca orchestration send --to "bot:$b" --type handoff --subject "Go" --body x | tail -1; done'), result('t1', 'Next: …')]);
  assert.deepEqual(sent, []);
});
