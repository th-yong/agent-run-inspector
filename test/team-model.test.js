import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamOf, laneModel, readTeamView, saveTeamView, cut } from '../web/team-model.js';
import { W_MS, PENDING_MS, callGraph } from '../web/bot-calls.js';
import { botLine } from '../web/bot-work.js';
import { laneRows } from '../web/team-view.js';

const now = 200_000_000;
const bot = (name, mail = [], extra = {}) => ({ id: name, bot: `acme-team-${name.toLowerCase()}`, botName: name, lastWrite: now, status: 'ok', mail, ...extra });
// a message sits in its receiver's session
const msg = (id, from, type, subject, at, extra = {}) => ({ id, from, type, subject, at, ...extra });

test('team key follows display-name first word, otherwise two folder pieces', () => {
  assert.equal(teamOf(bot('Lead')), 'acme-team');
  assert.equal(teamOf(bot('demo-arena Builder')), 'demo-arena');
  assert.equal(teamOf(bot('QA', [], { bot: 'solo' })), 'solo');
  assert.equal(teamOf(bot('  demo-arena   QA  ')), 'demo-arena');
});

test('rows: every bot in role order, another team below a divider without its prefix; line 2 is the Work card\'s', () => {
  const s = ['QA', 'Dev', 'Reviewer', 'Designer', 'Planner', 'Lead'].map((n) => bot(n));
  s.push(bot('demo-arena Builder'), bot('demo-arena QA'), bot('Routine', [], { routine: true }));
  s[1].mail = [msg('h', 'Planner', 'handoff', 'Build the Team view', now - 5 * 60e3)];
  const m = laneModel(s, now);
  assert.deepEqual(m.rows.map((r) => r.label), ['Lead', 'Planner', 'Designer', 'Reviewer', 'Dev', 'QA', 'QA', 'Builder']);
  assert.deepEqual(m.rows.map((r) => r.divider), [false, false, false, false, false, false, true, false]);
  const dev = m.rows.find((r) => r.name === 'Dev');
  assert.equal(dev.line.text, 'Working: Build the Team view');
  assert.equal(dev.line.text, botLine('Dev', callGraph(s).mail, [], now), 'the same function as the Work card');
  assert.equal(m.rows.find((r) => r.name === 'QA').line.text, 'Idle');
  const { ys, height } = laneRows(m.rows);
  assert.equal(ys[1] - ys[0], 60);
  assert.equal(ys[6] - ys[5], 60 + 22, 'a gap above another team');
  assert.ok(height > ys.at(-1) + 30);
});

test('an open handoff: arrow, receiver "Doing for", sender "Waiting on", both up to now', () => {
  const s = [bot('Lead'), bot('Dev', [msg('h', 'Lead', 'handoff', '[ari] Build it', now - 10 * 60e3), msg('q', 'Lead', 'question', 'ETA?', now - 60e3)])];
  const m = laneModel(s, now);
  assert.deepEqual(m.arrows.map((a) => [a.id, a.from, a.to, a.kind, a.open]), [['h', 'Lead', 'Dev', 'handoff', true], ['q', 'Lead', 'Dev', 'question', true]]);
  assert.deepEqual(m.requests.map((q) => [q.id, q.end]), [['h', null], ['q', null]]);
  const dev = m.rows.find((r) => r.name === 'Dev').open;
  assert.deepEqual(dev.map((o) => [o.text, o.strong]), [['Asked by Lead: ETA?', true], ['Doing for Lead: [ari] Build it', true]]);
  assert.deepEqual(m.rows.find((r) => r.name === 'Lead').open.map((o) => o.text), ['Waiting on Dev: ETA?', 'Waiting on Dev: [ari] Build it']);
});

test('closing (a): a reply naming the request closes it at the reply; its arrow belongs to the request', () => {
  const s = [bot('Lead', [msg('r', 'Dev', 'reply', 'Re: Build it', now - 2 * 60e3, { requestId: 'h' })]),
    bot('Dev', [msg('h', 'Lead', 'handoff', 'Build it', now - 10 * 60e3)])];
  const m = laneModel(s, now);
  assert.deepEqual(m.requests.map((q) => [q.id, q.end]), [['h', now - 2 * 60e3]]);
  assert.deepEqual(m.arrows.find((a) => a.id === 'r'), { id: 'r', from: 'Dev', to: 'Lead', kind: 'reply', at: now - 2 * 60e3, subject: 'Re: Build it', req: 'h', open: false });
  assert.ok(m.rows.every((r) => !r.open.length));
});

test('closing (b): a status from the receiver back, after the request, subject exactly "Re: <subject>"', () => {
  const ask = msg('h', 'Lead', 'handoff', 'Build it', now - 10 * 60e3);
  const back = (subject, extra = {}) => msg(`s-${subject}`, 'Dev', 'status', subject, now - 60e3, extra);
  const closes = (st, receiverMail = [ask]) => laneModel([bot('Lead', [st]), bot('Dev', receiverMail)], now).requests[0].end;
  assert.equal(closes(back('Re: Build it')), now - 60e3);
  const m = laneModel([bot('Lead', [back('Re: Build it')]), bot('Dev', [ask])], now);
  assert.deepEqual(m.arrows.find((a) => a.from === 'Dev').kind, 'reply');
  assert.equal(m.arrows.find((a) => a.from === 'Dev').req, 'h');
  assert.equal(m.rows.find((r) => r.name === 'Lead').line.text.startsWith('Waiting'), false, 'the Work line agrees');
  for (const near of ['re: Build it', 'Re:Build it', 'Re: Build it (done)', 'Re: Re: Build it', 'Re: Build']) assert.equal(closes(back(near)), null, near);
  assert.equal(closes(msg('early', 'Dev', 'status', 'Re: Build it', now - 20 * 60e3)), null, 'before the request');
  // the wrong way round: Lead's status to Dev does not close Lead's own request
  assert.equal(laneModel([bot('Lead'), bot('Dev', [ask, msg('w', 'Lead', 'status', 'Re: Build it', now - 60e3)])], now).requests[0].end, null);
  // one status closes one request, the oldest open one
  const twice = laneModel([bot('Lead', [back('Re: Build it')]), bot('Dev', [ask, msg('h2', 'Lead', 'handoff', 'Build it', now - 5 * 60e3)])], now);
  assert.deepEqual(twice.requests.map((q) => [q.id, q.end]), [['h', now - 60e3], ['h2', null]]);
});

test('closing (c): unanswered for over 24 h a request is dropped, with no return arrow', () => {
  const old = now - PENDING_MS - 1;
  const m = laneModel([bot('Lead'), bot('Dev', [msg('h', 'Lead', 'handoff', 'Build it', old)])], now);
  assert.deepEqual(m.requests, []);
  assert.deepEqual(m.arrows, []);
  assert.ok(m.rows.every((r) => !r.open.length));
  const day = laneModel([bot('Lead'), bot('Dev', [msg('h', 'Lead', 'handoff', 'Build it', now - 3 * 3600e3)])], now);
  assert.equal(day.requests[0].end, null, 'open for 3 h: still there (its bar starts at the left edge)');
  assert.equal(day.arrows.length, 0, 'its arrow is older than the hour');
});

test('a request answered before the window is gone; an unknown sender is a pill, not a row', () => {
  const s = [bot('Lead', [msg('r', 'Dev', 'reply', 'Re: x', now - W_MS - 1, { requestId: 'h' })]),
    bot('Dev', [msg('h', 'Lead', 'handoff', 'x', now - W_MS - 5), msg('o', 'Old name', 'status', 'hi', now - 60e3)])];
  const m = laneModel(s, now);
  assert.deepEqual(m.requests, []);
  assert.deepEqual(m.external, ['Old name']);
  assert.deepEqual(m.arrows, []);
});

test('cut keeps 34 characters with an ellipsis', () => {
  assert.equal(cut('x'.repeat(34)), 'x'.repeat(34));
  assert.equal(cut('x'.repeat(40)), `${'x'.repeat(33)}…`);
});

test('view preference survives storage and fails safely to Work', () => {
  let value; const storage = { getItem: () => value, setItem: (_, v) => { value = v; } };
  assert.equal(readTeamView(storage), 'work');
  saveTeamView('team', storage); assert.equal(readTeamView(storage), 'team');
  value = 'corrupt'; assert.equal(readTeamView(storage), 'work');
  const denied = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  assert.equal(readTeamView(denied), 'work'); assert.doesNotThrow(() => saveTeamView('team', denied));
});
