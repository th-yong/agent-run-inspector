import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamOf, botNow, laneModel, cardOf, readTeamView, saveTeamView, MAX_BARS, MAX_DOTS, REPORTS_MIN } from '../web/team-model.js';
import { W_MS, PENDING_MS, botHue, callGraph } from '../web/bot-calls.js';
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

test('rows: every bot in role order, each team under its header (two teams or more) without its prefix; line 2 is the Work card\'s', () => {
  const s = ['QA', 'Dev', 'Reviewer', 'Designer', 'Planner', 'Lead'].map((n) => bot(n));
  s.push(bot('demo-arena Builder'), bot('demo-arena QA'), bot('Routine', [], { routine: true }));
  s[1].mail = [msg('h', 'Planner', 'handoff', 'Build the Team view', now - 5 * 60e3)];
  const m = laneModel(s, now);
  assert.deepEqual(m.rows.map((r) => r.label), ['Lead', 'Planner', 'Designer', 'Reviewer', 'Dev', 'QA', 'QA', 'Builder']);
  assert.deepEqual(m.rows.map((r) => r.divider), [true, false, false, false, false, false, true, false], 'the first team gets a header too');
  assert.deepEqual(laneModel(s.slice(0, 6), now).rows.map((r) => r.divider), [false, false, false, false, false, false], 'one team: no header');
  const dev = m.rows.find((r) => r.name === 'Dev');
  assert.equal(dev.line.text, 'To answer: Build the Team view');
  assert.equal(dev.line.text, botLine('Dev', callGraph(s).mail, [], now), 'the same function as the Work card');
  assert.equal(m.rows.find((r) => r.name === 'QA').line.text, 'Idle');
  const { ys, height } = laneRows(m.rows);
  assert.equal(ys[0], 26 + 22 + 30, 'the first team\'s header above it');
  assert.equal(ys[1] - ys[0], 60);
  assert.equal(ys[6] - ys[5], 60 + 22, 'a gap above another team');
  assert.ok(height > ys.at(-1) + 30);
});

test('line 2: an idle bot owes its open handoff ("To answer"), never "Working"; a running agent says what it does', () => {
  const s = bot('Dev', [msg('h', 'Lead', 'handoff', 'Build it', now - 5 * 60e3)]);
  const mail = callGraph([bot('Lead'), s]).mail;
  assert.deepEqual(botNow(s, mail, now), { kind: 'working', text: 'To answer: Build it' });
  const busy = { ...s, agents: [{ name: 'main', depth: 0, status: 'running', now: 'Bash', nowStart: now - 60e3 }] };
  assert.deepEqual([botNow(busy, mail, now).kind, botNow(busy, mail, now).text.split(' · ')[0]], ['running', 'Bash']);
});

const ids = (m) => m.requests.map((q) => [q.id, q.end]);

test('an open request: a bar from its send, open to the window end, labelled with its work\'s name ("? " for a question)', () => {
  const s = [bot('Lead'), bot('Dev', [msg('h', 'Lead', 'handoff', '[ari] Build it', now - 10 * 60e3), msg('q', 'Lead', 'question', 'ETA?', now - 60e3)])];
  const m = laneModel(s, now);
  assert.deepEqual(m.requests.map((q) => [q.id, q.from, q.to, q.kind, q.end, q.label]), [
    ['h', 'Lead', 'Dev', 'handoff', null, 'Build it'], ['q', 'Lead', 'Dev', 'question', null, '? ETA?']]);
  assert.deepEqual(m.window, { from: now - W_MS, to: now, live: true });
  assert.deepEqual(m.dots, []);
});

test('closing (a): a reply naming the request ends its bar at the reply (by reply); the reply is no dot', () => {
  const s = [bot('Lead', [msg('r', 'Dev', 'reply', 'Re: Build it', now - 2 * 60e3, { requestId: 'h' })]),
    bot('Dev', [msg('h', 'Lead', 'handoff', 'Build it', now - 10 * 60e3)])];
  const m = laneModel(s, now);
  assert.deepEqual(m.requests.map((q) => [q.id, q.end, q.closeBy]), [['h', now - 2 * 60e3, 'reply']]);
  assert.deepEqual(m.dots, []);
});

test('closing (b): a status from the receiver back, after the request, subject exactly "Re: <subject>"', () => {
  const ask = msg('h', 'Lead', 'handoff', 'Build it', now - 10 * 60e3);
  const back = (subject, extra = {}) => msg(`s-${subject}`, 'Dev', 'status', subject, now - 60e3, extra);
  const closes = (st, receiverMail = [ask]) => laneModel([bot('Lead', [st]), bot('Dev', receiverMail)], now).requests[0].end;
  assert.equal(closes(back('Re: Build it')), now - 60e3);
  const m = laneModel([bot('Lead', [back('Re: Build it')]), bot('Dev', [ask])], now);
  assert.deepEqual([m.requests[0].closeBy, m.dots], ['status', []], 'the closing status ends the bar, no dot');
  assert.equal(m.rows.find((r) => r.name === 'Lead').line.text.startsWith('Waiting'), false, 'the Work line agrees');
  for (const near of ['re: Build it', 'Re:Build it', 'Re: Build it (done)', 'Re: Re: Build it', 'Re: Build']) assert.equal(closes(back(near)), null, near);
  assert.equal(closes(msg('early', 'Dev', 'status', 'Re: Build it', now - 20 * 60e3)), null, 'before the request');
  assert.equal(laneModel([bot('Lead'), bot('Dev', [ask, msg('w', 'Lead', 'status', 'Re: Build it', now - 60e3)])], now).requests[0].end, null);
  const twice = laneModel([bot('Lead', [back('Re: Build it')]), bot('Dev', [ask, msg('h2', 'Lead', 'handoff', 'Build it', now - 5 * 60e3)])], now);
  assert.deepEqual(ids(twice), [['h', now - 60e3], ['h2', null]]);
});

test('closing (c): unanswered for 24 h a request expires there (no ↩); an expiry before the window is gone', () => {
  const old = now - PENDING_MS - W_MS - 1; // expired before the hour
  assert.deepEqual(laneModel([bot('Lead'), bot('Dev', [msg('h', 'Lead', 'handoff', 'Build it', old)])], now).requests, []);
  const m = laneModel([bot('Lead'), bot('Dev', [msg('h', 'Lead', 'handoff', 'Build it', now - PENDING_MS - 60e3 * 30)])], now);
  assert.deepEqual(m.requests.map((q) => [q.end, q.expired, q.closeBy]), [[now - 30 * 60e3, true, undefined]]);
  const day = laneModel([bot('Lead'), bot('Dev', [msg('h', 'Lead', 'handoff', 'Build it', now - 3 * 3600e3)])], now);
  assert.equal(day.requests[0].end, null, 'open for 3 h: still there (its bar starts at the left edge)');
});

test('closing (d): a newer request about the same "[tag] #N" closes the older open ones when it is answered (superseded)', () => {
  const run = (second) => laneModel([
    bot('Reviewer', [msg('r', 'Designer', 'reply', 'Re: new head', now - 60e3, { requestId: 'h2' })]),
    bot('Designer', [msg('h1', 'Reviewer', 'handoff', '[x] #1 a', now - 20 * 60e3), msg('h2', 'Reviewer', 'handoff', second, now - 10 * 60e3)])], now);
  const m = run('[x] #1 new head');
  assert.deepEqual(m.requests.map((q) => [q.id, q.end, q.closeBy]), [['h1', now - 60e3, 'superseded'], ['h2', now - 60e3, 'reply']]);
  assert.equal(m.rows.find((r) => r.name === 'Reviewer').line.text.startsWith('Waiting'), false, 'the Work line agrees');
  for (const other of ['[x] #2 new head', '[x] #10 new head', '#1 new head', '[y] #1 new head', '[x] new head #1']) assert.equal(run(other).requests[0].end, null, other);
  const real = (a, b) => laneModel([bot('Reviewer', [msg('r', 'Designer', 'reply', `Re: ${b}`, now - 60e3, { requestId: 'h2' })]),
    bot('Designer', [msg('h1', 'Reviewer', 'handoff', a, now - 20 * 60e3), msg('h2', 'Reviewer', 'handoff', b, now - 10 * 60e3)])], now).requests[0].closeBy;
  assert.equal(real('[agent-run-inspector] #149 Designer: 팀 보기 글자 막대·이전 시간', '[agent-run-inspector] #149 새 head 3151f45'), 'superseded');
  assert.equal(real('[th-news] PR #60 Designer: 수정', '[th-news] #60 새 head 1eefed1'), 'superseded', 'one word before #N');
  assert.equal(real('#149 Designer: a', '#149 new head'), undefined, 'untagged: never');
  assert.equal(real('[ari] 리뷰: th-yong/ari#149', '[ari] 리뷰: th-yong/ari#149'), 'superseded', 'a re-sent review request on owner/repo#N');
  assert.equal(real('[ari] #149 Designer: a', '[ari] 리뷰: th-yong/ari#149'), 'superseded', 'owner/repo#N is #N');
  assert.equal(real('[ari] 리뷰: th-yong/ari#149', '[ari] 리뷰: th-yong/ari#150'), undefined, 'another PR');
  const kinds = laneModel([bot('Reviewer', [msg('r', 'Designer', 'reply', 'yes', now - 60e3, { requestId: 'q2' })]),
    bot('Designer', [msg('h1', 'Reviewer', 'handoff', '[x] #1 a', now - 20 * 60e3), msg('q2', 'Reviewer', 'question', '[x] #1 ready?', now - 10 * 60e3)])], now);
  assert.equal(kinds.requests[0].closeBy, 'superseded', 'an answered question closes an older handoff too (kind not compared)');
  const later = laneModel([bot('Reviewer', [msg('r', 'Designer', 'reply', 'ok', now - 60e3, { requestId: 'h1' })]),
    bot('Designer', [msg('h1', 'Reviewer', 'handoff', '[x] #1 a', now - 20 * 60e3), msg('h2', 'Reviewer', 'handoff', '[x] #1 b', now - 10 * 60e3)])], now);
  assert.deepEqual(ids(later), [['h1', now - 60e3], ['h2', null]], 'an older answer never closes a newer request');
  const lead = laneModel([bot('Reviewer', [msg('r', 'Designer', 'reply', 'ok', now - 60e3, { requestId: 'h2' })]), bot('Lead'),
    bot('Designer', [msg('h1', 'Lead', 'handoff', '[x] #1 a', now - 20 * 60e3), msg('h2', 'Reviewer', 'handoff', '[x] #1 b', now - 10 * 60e3)])], now);
  assert.equal(lead.requests[0].end, null, 'another sender\'s request stays open');
});

test('a past window is read as it stood at its end: answered later is still open there; one closed before it is gone', () => {
  const s = [bot('Lead', [msg('r', 'Dev', 'reply', 'Re: x', now - 10 * 60e3, { requestId: 'h' }), msg('r0', 'Dev', 'reply', 'Re: y', now - 3 * W_MS, { requestId: 'h0' })]),
    bot('Dev', [msg('h', 'Lead', 'handoff', 'x', now - 2 * W_MS), msg('h0', 'Lead', 'handoff', 'y', now - 4 * W_MS), msg('late', 'Lead', 'handoff', 'z', now - 30 * 60e3)])];
  const win = { from: now - 2.5 * W_MS, to: now - 1.5 * W_MS };
  const m = laneModel(s, now, win);
  assert.deepEqual(m.window, { ...win, live: false });
  assert.deepEqual(ids(m), [['h', null]], 'h straddles the window: open at its end; h0 closed before it; late sent after it');
  assert.deepEqual(ids(laneModel(s, now, { from: now - 3.5 * W_MS, to: now - 2.5 * W_MS })), [['h0', now - 3 * W_MS]]);
  assert.deepEqual(ids(laneModel(s, now)), [['h', now - 10 * 60e3], ['late', null]], 'live: h closed inside the hour');
});

test('a request answered before the window is gone; an unknown sender is a pill, not a row', () => {
  const s = [bot('Lead', [msg('r', 'Dev', 'reply', 'Re: x', now - W_MS - 1, { requestId: 'h' })]),
    bot('Dev', [msg('h', 'Lead', 'handoff', 'x', now - W_MS - 5), msg('o', 'Old name', 'status', 'hi', now - 60e3)])];
  const m = laneModel(s, now);
  assert.deepEqual(m.requests, []);
  assert.deepEqual(m.external, ['Old name']);
});

test('other messages are dots on the sender\'s row (a second reply too); "↙ N reports" from 10 received', () => {
  const lead = [msg('s1', 'Dev', 'status', 'step', now - 40 * 60e3), msg('r1', 'Dev', 'reply', 'Re: x', now - 5 * 60e3, { requestId: 'h' }),
    msg('r2', 'Dev', 'reply', 'Re: x again', now - 4 * 60e3, { requestId: 'h' })];
  const m = laneModel([bot('Lead', lead), bot('Dev', [msg('h', 'Lead', 'handoff', 'x', now - 10 * 60e3)])], now);
  assert.deepEqual(m.dots.map((d) => [d.id, d.from, d.kind]), [['s1', 'Dev', 'status'], ['r2', 'Dev', 'reply']]);
  assert.equal(m.dots[0].title, 'Dev → Lead · status · step');
  assert.equal(m.rows.find((r) => r.name === 'Lead').reports, 0, `under ${REPORTS_MIN}: no summary`);
  const reports = Array.from({ length: REPORTS_MIN }, (_, i) => msg(`s${i}`, 'Dev', 'status', `r${i}`, now - (50 - 3 * i) * 60e3));
  assert.equal(laneModel([bot('Lead', reports), bot('Dev')], now).rows.find((r) => r.name === 'Lead').reports, REPORTS_MIN);
});

test(`at most ${MAX_BARS} bars (the oldest closed become dots, open ones stay) and ${MAX_DOTS} dots (the newest)`, () => {
  const asks = Array.from({ length: MAX_BARS + 3 }, (_, i) => msg(`h${i}`, 'Lead', 'handoff', `t${i}`, now - (58 - i) * 60e3));
  const answers = asks.slice(1).map((q) => msg(`a${q.id}`, 'Dev', 'reply', 'ok', q.at + 1000, { requestId: q.id })); // all closed but h0
  const m = laneModel([bot('Lead', answers), bot('Dev', asks)], now);
  assert.equal(m.requests.length, MAX_BARS);
  assert.ok(m.requests.some((q) => q.id === 'h0'), 'the oldest, open, stays a bar');
  assert.deepEqual(m.dots.filter((d) => d.kind === 'handoff').map((d) => d.id), ['h1', 'h2', 'h3']);
  const flood = Array.from({ length: MAX_DOTS + 30 }, (_, i) => msg(`f${i}`, 'Dev', 'status', `${i}`, now - (59 - i * 0.3) * 60e3));
  const many = laneModel([bot('Lead', flood), bot('Dev')], now);
  assert.equal(many.dots.length, MAX_DOTS);
  assert.equal(many.dots.at(-1).id, `f${MAX_DOTS + 29}`);
});

test('view preference survives storage and fails safely to Work', () => {
  let value; const storage = { getItem: () => value, setItem: (_, v) => { value = v; } };
  assert.equal(readTeamView(storage), 'work');
  saveTeamView('team', storage); assert.equal(readTeamView(storage), 'team');
  value = 'corrupt'; assert.equal(readTeamView(storage), 'work');
  const denied = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  assert.equal(readTeamView(denied), 'work'); assert.doesNotThrow(() => saveTeamView('team', denied));
});

test('card fields: a request carries its body, run and answer; cardOf says Working, Waiting or Done and when', () => {
  const t0 = now - 30 * 60e3;
  const ask = msg('q1', 'Lead', 'handoff', 'Build it', t0, { body: 'The whole job.' });
  const qn = msg('q2', 'Lead', 'question', 'Which port?', t0 + 60e3);
  const reply = msg('r1', 'Dev', 'reply', 'Re: Build it', t0 + 12 * 60e3, { requestId: 'q1', body: 'Done in #1.' });
  const m = laneModel([bot('Lead', [reply]), bot('Dev', [ask, qn])], now);
  const [h, q] = m.requests;
  assert.equal(h.body, 'The whole job.');
  assert.equal(h.sid, 'Dev');
  assert.deepEqual(h.reply, { from: 'Dev', at: t0 + 12 * 60e3, excerpt: 'Done in #1.' });
  assert.equal(q.reply, undefined);
  const live = m.window;
  assert.deepEqual(cardOf(h, live, now), { state: 'done', expired: false, pulse: false, age: null, sent: { at: t0, edge: null },
    back: { at: t0 + 12 * 60e3, took: '12m', edge: null, from: 'Dev', excerpt: 'Done in #1.' } });
  assert.deepEqual([cardOf(q, live, now).state, cardOf(q, live, now).age, cardOf(q, live, now).pulse], ['waiting', '29m', false]);
  const open = { ...h, reply: undefined };
  assert.deepEqual([cardOf(open, live, now).state, cardOf(open, live, now).pulse], ['working', true], 'an open handoff pulses, live only');
  assert.equal(cardOf(open, { from: t0 - W_MS, to: t0 + 60e3, live: false }, now).pulse, false, 'no pulse in a past hour');
  // its bot not at it (no agent running): "To answer", still, as its bar says
  assert.deepEqual([cardOf(open, live, now, false).state, cardOf(open, live, now, false).pulse, cardOf(open, live, now, false).age], ['answer', false, '30m']);
  assert.equal(cardOf(q, live, now, false).state, 'waiting', 'a question waits either way');
  const old = { ...open, at: now - PENDING_MS - 60e3 };
  assert.deepEqual([cardOf(old, live, now).state, cardOf(old, live, now).expired, cardOf(old, live, now).sent.edge], ['done', true, 'before'], 'unanswered for 24 h: done, expired');
  // a past hour: sent before it, answered after it
  const past = { from: t0 + 60e3, to: t0 + 5 * 60e3, live: false };
  const c = cardOf(h, past, now);
  assert.deepEqual([c.sent.edge, c.back.edge, c.state], ['before', 'after', 'done']);
});

test('card fields: an answer after a past window (`later`) is the card\'s reply; the bar still ends as it stood', () => {
  const t0 = now - 3 * W_MS;
  const ask = msg('q1', 'Lead', 'handoff', 'Build it', t0, { later: { from: 'Dev', at: t0 + W_MS + 60e3, body: 'Late.' } });
  const m = laneModel([bot('Lead'), bot('Dev', [ask])], now, { from: t0 - 60e3, to: t0 + W_MS - 60e3 });
  assert.equal(m.requests[0].end, null);
  assert.deepEqual(m.requests[0].reply, { from: 'Dev', at: t0 + W_MS + 60e3, excerpt: 'Late.' });
});

test('a team\'s prefix: "Waiting on" names a bot of the same team short; colours go by the role; story steps drop [project] and Re:', () => {
  const s = ['demo Lead', 'demo Designer', 'demo-arena QA'].map((n) => bot(n, [], { bot: `x-${n.split(' ')[0]}` }));
  s[1].mail = [msg('q', 'demo Lead', 'question', 'Re: [demo] #12 Which width?', now - 5 * 60e3)];
  s[2].mail = [msg('r', 'demo Lead', 'handoff', 'Smoke test', now - 4 * 60e3)];
  const m = laneModel(s, now);
  assert.equal(m.rows.find((r) => r.name === 'demo Lead').line.text, 'Waiting on demo-arena QA: Smoke test', 'another team: whole');
  s[2].mail = [];
  assert.equal(laneModel(s, now).rows.find((r) => r.name === 'demo Lead').line.text, 'Waiting on Designer: [demo] #12 Which width?', 'its own team: short');
  assert.equal(m.works[m.requests.find((q) => q.id === 'q').work].steps[0].subject, '#12 Which width?', '#N stays');
  assert.deepEqual(['demo Designer', 'demo Dev', 'demo Reviewer'].map(botHue), ['Designer', 'Dev', 'Reviewer'].map(botHue));
});
