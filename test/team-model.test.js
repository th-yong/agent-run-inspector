import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamOf, laneModel, readTeamView, saveTeamView, cut, MAX_ARROWS, MAX_TICKS, REPORTS_MIN } from '../web/team-model.js';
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

test('closing (a): a reply naming the request closes it at the reply; the reply is the ✓, neither arrow nor tick', () => {
  const s = [bot('Lead', [msg('r', 'Dev', 'reply', 'Re: Build it', now - 2 * 60e3, { requestId: 'h' })]),
    bot('Dev', [msg('h', 'Lead', 'handoff', 'Build it', now - 10 * 60e3)])];
  const m = laneModel(s, now);
  assert.deepEqual(m.requests.map((q) => [q.id, q.end]), [['h', now - 2 * 60e3]]);
  assert.deepEqual(m.arrows.map((a) => [a.id, a.open]), [['h', false]]);
  assert.deepEqual(m.ticks, []);
  assert.ok(m.rows.every((r) => !r.open.length));
});

test('closing (b): a status from the receiver back, after the request, subject exactly "Re: <subject>"', () => {
  const ask = msg('h', 'Lead', 'handoff', 'Build it', now - 10 * 60e3);
  const back = (subject, extra = {}) => msg(`s-${subject}`, 'Dev', 'status', subject, now - 60e3, extra);
  const closes = (st, receiverMail = [ask]) => laneModel([bot('Lead', [st]), bot('Dev', receiverMail)], now).requests[0].end;
  assert.equal(closes(back('Re: Build it')), now - 60e3);
  const m = laneModel([bot('Lead', [back('Re: Build it')]), bot('Dev', [ask])], now);
  assert.deepEqual([m.arrows.map((a) => a.from), m.ticks], [['Lead'], []], 'the closing status is the ✓, not a tick');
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

test('density: reports are ticks on the sender\'s row, a burst within 2 min is one ×N, a second reply is a tick', () => {
  const lead = [0, 1, 2, 3.5].map((m, i) => msg(`b${i}`, 'Dev', 'status', `step ${i}`, now - (40 - m) * 60e3)); // gaps ≤ 2 min
  lead.push(msg('late', 'Dev', 'status', 'later', now - 20 * 60e3), msg('qa', 'QA', 'status', 'QA ok', now - 39 * 60e3));
  lead.push(msg('r1', 'Dev', 'reply', 'Re: x', now - 5 * 60e3, { requestId: 'h' }), msg('r2', 'Dev', 'reply', 'Re: x again', now - 4 * 60e3, { requestId: 'h' }));
  const m = laneModel([bot('Lead', lead), bot('Dev', [msg('h', 'Lead', 'handoff', 'x', now - 10 * 60e3)]), bot('QA')], now);
  assert.deepEqual(m.arrows.map((a) => a.id), ['h']);
  assert.deepEqual(m.ticks.map((t) => [t.from, t.to, t.kind, t.n, t.at]), [
    ['Dev', 'Lead', 'status', 4, now - 36.5 * 60e3], ['QA', 'Lead', 'status', 1, now - 39 * 60e3],
    ['Dev', 'Lead', 'status', 1, now - 20 * 60e3], ['Dev', 'Lead', 'reply', 1, now - 4 * 60e3]].sort((a, b) => a[4] - b[4]));
  assert.equal(m.ticks.find((t) => t.n === 4).titles[3], 'Dev → Lead · status · step 3');
  assert.equal(m.rows.find((r) => r.name === 'Lead').reports, 0, `under ${REPORTS_MIN}: no summary`);
});

test('density: "↙ N reports" from 10 received; arrows capped (oldest closed become ticks), ticks capped into 5-min buckets', () => {
  const reports = Array.from({ length: REPORTS_MIN }, (_, i) => msg(`s${i}`, 'Dev', 'status', `r${i}`, now - (50 - 3 * i) * 60e3));
  assert.equal(laneModel([bot('Lead', reports), bot('Dev')], now).rows.find((r) => r.name === 'Lead').reports, REPORTS_MIN);
  const asks = Array.from({ length: MAX_ARROWS + 3 }, (_, i) => msg(`h${i}`, 'Lead', 'handoff', `t${i}`, now - (58 - i) * 60e3));
  const answers = asks.slice(1).map((q) => msg(`a${q.id}`, 'Dev', 'reply', 'ok', q.at + 1000, { requestId: q.id })); // all closed but h0
  const m = laneModel([bot('Lead', answers), bot('Dev', asks)], now);
  assert.equal(m.arrows.length, MAX_ARROWS);
  assert.ok(m.arrows.some((a) => a.id === 'h0'), 'the oldest, open, stays an arrow');
  assert.deepEqual(m.ticks.filter((t) => t.kind === 'handoff').map((t) => t.n).reduce((a, b) => a + b), 3, 'the 3 oldest closed ones');
  const dev = laneModel([bot('Lead', answers), bot('Dev', [...asks, ...Array.from({ length: REPORTS_MIN - 1 }, (_, i) => msg(`st${i}`, 'Lead', 'status', `s${i}`, now - (50 - 3 * i) * 60e3))])], now);
  assert.equal(dev.rows.find((r) => r.name === 'Dev').reports, 0, 'requests turned ticks are not reports: 9 reports + 3 requests is under 10');
  // 4 senders × 2 receivers, one message every 3.5 min each: 8 × 15 = 120+ ticks no burst merges
  const who = ['Dev', 'QA', 'Planner', 'Designer'];
  const flood = (to) => who.flatMap((f) => Array.from({ length: 16 }, (_, i) => msg(`${f}${to}${i}`, f, 'status', `${i}`, now - (58 - 3.5 * i) * 60e3)));
  const many = laneModel([bot('Lead', flood('Lead')), bot('Reviewer', flood('Reviewer')), ...who.map((n) => bot(n))], now);
  assert.ok(many.ticks.length <= MAX_TICKS, `${many.ticks.length} ticks`);
  assert.ok(many.ticks.length > 8 * 10, 'merged by 5 minutes, not into one');
  assert.equal(many.ticks.reduce((a, t) => a + t.n, 0), 8 * 16, 'no message lost');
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
