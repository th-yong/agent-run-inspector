// Bot-to-bot mail parsed from the receiving bot's session (made-up data): a header plus a bot payload is a
// message; a reply carries the request it answers; Orca's own mail, quoted headers and broken payloads are not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mailIn, BotMail } from '../src/adapters/claude-code/orca.js';
import { parseSessionText } from '../src/adapters/claude-code/index.js';
import { createRedactor } from '../src/model/redact.js';

const RULE = '────────────────────────────────────────';
const msg = ({ from = 'ORCA_SESSION_ID:AAAA (orca_session_id:aaaa)', kind = 'handoff', subject = 'Spec ready', payload, id = 'msg_0a1' }) =>
  `──── ${'From: '}${from} (${kind}) ────\nSubject: ${subject}\nBody line one.\n[Payload: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}]\n[Reply: orca orchestration reply --id ${id} --body "..."]\n${RULE}`;

test('a header with a bot request payload is one message: sender, kind, subject, its own id', () => {
  const t = msg({ payload: { botRequest: { from: 'Lead', kind: 'handoff: the job is yours now', answer: 'orca orchestration reply --id msg_0a1' } } });
  assert.deepEqual(mailIn(t), [{ from: 'Lead', type: 'handoff', subject: 'Spec ready', id: 'msg_0a1', body: 'Body line one.' }]);
  const q = msg({ kind: 'question', subject: 'Which port?', id: 'msg_0a2', payload: { botRequest: { from: 'Dev', kind: 'question: answer it' } } });
  assert.equal(mailIn(q)[0].type, 'question');
  const s = msg({ kind: 'status', id: 'msg_0a3', payload: { botRequest: { from: 'QA', kind: 'status: for your information' } } });
  assert.equal(mailIn(s)[0].type, 'status');
});

test('a reply (status header, botAnswer) is kind reply and names the request it answers', () => {
  const t = msg({ kind: 'status', subject: 'Re: Spec ready', id: 'msg_0b9', payload: { requestId: 'msg_0a1', botAnswer: { from: 'Dev', answers: 'your handoff' } } });
  assert.deepEqual(mailIn(t), [{ from: 'Dev', type: 'reply', subject: 'Re: Spec ready', id: 'msg_0b9', requestId: 'msg_0a1', body: 'Body line one.' }]);
});

test('body: the text between Subject and the payload, spaces collapsed, cut at 200; none on a plain status', () => {
  const long = msg({ payload: { botRequest: { from: 'Lead' } } }).replace('Body line one.', `First line.\n\n  ${'word '.repeat(60)}`);
  const [m] = mailIn(long);
  assert.equal(m.body.length, 200);
  assert.ok(m.body.startsWith('First line. word word') && m.body.endsWith('…'));
  assert.ok(!m.body.includes('Payload') && !m.body.includes('Reply'));
  const st = msg({ kind: 'status', subject: 'FYI', payload: { botRequest: { from: 'QA' } } });
  assert.equal(mailIn(st)[0].body, undefined);
  const re = msg({ kind: 'status', subject: 'Re: Spec ready', payload: { botRequest: { from: 'QA' } } });
  assert.equal(mailIn(re)[0].body, 'Body line one.'); // a status "Re: …" can close a request: the card shows it
});

test("Orca's own mail (From: ORCA:ITEMS) and a message with no bot payload are not bot mail", () => {
  const items = msg({ from: 'ORCA:ITEMS (orca:items)', kind: 'status', payload: { botItems: [{ number: 1 }] } });
  const items2 = msg({ from: 'ORCA:ITEMS (orca:items)', kind: 'status', payload: { botRequest: { from: 'Orca' } } });
  const coordinator = msg({ payload: { taskId: 'task_1', dispatchId: 'ctx_1' } });
  assert.deepEqual([...mailIn(items), ...mailIn(items2), ...mailIn(coordinator)], []);
});

test('a broken payload drops that message only; the others in the same text stay', () => {
  const broken = msg({ id: 'msg_0c1', payload: '{"botRequest":{"from":"Lead",' });
  const ok = msg({ id: 'msg_0c2', subject: 'Second', payload: { botRequest: { from: 'Designer', kind: 'status: fyi' } } });
  const got = mailIn(`[Orca: first run rules]\n\n${broken}\n${ok}`);
  assert.deepEqual(got.map((m) => [m.from, m.id]), [['Designer', 'msg_0c2']]);
  assert.deepEqual(mailIn('no header here'), []);
});

test('in a session: prompts and mid-turn attachments count once each, tool results never', () => {
  const t0 = Date.parse('2026-01-01T10:00:00Z');
  const at = (s) => new Date(t0 + s * 1000).toISOString();
  const a = msg({ id: 'msg_0d1', payload: { botRequest: { from: 'Lead', kind: 'handoff' } } });
  const b = msg({ kind: 'status', id: 'msg_0d2', subject: 'FYI', payload: { botRequest: { from: 'QA', kind: 'status' } } });
  const rows = [
    { type: 'user', sessionId: 's1', cwd: '/x', timestamp: at(0), message: { role: 'user', content: [{ type: 'text', text: a }] } },
    { type: 'attachment', sessionId: 's1', timestamp: at(5), attachment: { type: 'queued_command', prompt: [{ type: 'text', text: b }] } },
    { type: 'queue-operation', operation: 'remove', timestamp: at(5), content: b },
    { type: 'user', sessionId: 's1', timestamp: at(6), message: { role: 'user', content: [{ type: 'text', text: b }] } }, // same message again
    { type: 'user', sessionId: 's1', timestamp: at(7), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: msg({ id: 'msg_0d3', payload: { botRequest: { from: 'Dev' } } }) }] } },
  ];
  const snap = parseSessionText(`${rows.map((r) => JSON.stringify(r)).join('\n')}\n`, { fileId: '1' });
  assert.deepEqual(snap.mail.map((m) => [m.from, m.type, m.id, m.at - t0]), [['Lead', 'handoff', 'msg_0d1', 0], ['QA', 'status', 'msg_0d2', 5000]]);
  const box = new BotMail();
  box.onUser({ message: { content: a } }, 1);
  assert.equal(box.list.length, 1);
});

test('redaction hides a message subject, keeps who sent it and its kind', () => {
  const r = createRedactor({ mode: 'basic' });
  const mail = [{ from: 'Lead', type: 'handoff', subject: 'secret plan', at: 1 }];
  const live = r.apply('live', { sessions: [{ id: 'a', mail }] });
  assert.equal(live.sessions[0].mail[0].from, 'Lead');
  assert.notEqual(live.sessions[0].mail[0].subject, 'secret plan');
  const one = r.apply('session', { summary: { id: 'a' }, spans: [], markers: [], mail });
  assert.notEqual(one.mail[0].subject, 'secret plan');
  // the Team card's text: a body, an answer's body (Home's) and a later one's (a past window's) never leave
  const carded = [{ ...mail[0], body: 'secret body', answer: { from: 'Dev', at: 2, body: 'secret answer' }, later: { from: 'Dev', at: 3, body: 'secret later' } }];
  for (const mode of ['basic', 'strict']) {
    const out = createRedactor({ mode }).apply('live', { sessions: [{ id: 'a', mail: carded }] }).sessions[0].mail[0];
    assert.doesNotMatch(JSON.stringify(out), /secret/, mode);
    assert.deepEqual([out.answer, out.later], [{ from: 'Dev', at: 2 }, { from: 'Dev', at: 3 }], mode);
  }
  assert.equal(createRedactor({ mode: 'off' }).apply('live', { sessions: [{ id: 'a', mail: carded }] }).sessions[0].mail[0].body, 'secret body');
});

test('a status with no id ([For your information …]) seen as an attachment and again as a prompt counts once', () => {
  const s = `──── From: ORCA_SESSION_ID:B (orca_session_id:b) (status) ────\nSubject: FYI\nDone.\n[Payload: {"botRequest":{"from":"QA","kind":"status: fyi"}}]\n[For your information: there is nothing to answer]\n${RULE}`;
  const box = new BotMail();
  box.onAttachment({ attachment: { type: 'queued_command', prompt: [{ type: 'text', text: s }] } }, 1);
  box.onUser({ message: { content: [{ type: 'text', text: `[Orca: rules]\n${s}` }] } }, 2);
  assert.deepEqual(box.list.map((m) => [m.from, m.type, m.at]), [['QA', 'status', 1]]);
  // a header quoted inside another message's body is not a message
  assert.deepEqual(mailIn(msg({ subject: 'x', payload: { botRequest: { from: 'Lead' } } }).replace('Body line one.', "e.g. '──── From: ORCA_SESSION_ID:... (status) ──── Subject:'")).map((m) => m.type), ['handoff']);
});

test('call graph: a reply pairs with its request across sessions and is no edge; an unpaired reply is', async () => {
  const { callGraph } = await import('../web/bot-calls.js');
  const sessions = [
    { id: 'p', bot: 'b3', botName: 'Planner', mail: [
      { from: 'Lead', type: 'handoff', subject: 'Spec', id: 'msg_1', at: 1 },
      { from: 'Lead', type: 'status', subject: 'FYI', at: 2 },
      { from: 'Dev', type: 'reply', subject: 'Re: Build', id: 'msg_9', requestId: 'msg_2', at: 4 },
      { from: 'QA', type: 'reply', subject: 'Re: ?', id: 'msg_8', requestId: 'msg_404', at: 5 },
    ] },
    { id: 'd', bot: 'b1', botName: 'Dev', mail: [{ from: 'Planner', type: 'handoff', subject: 'Build', id: 'msg_2', at: 3 }] },
    { id: 'x', mail: [{ from: 'Lead', type: 'handoff', subject: 'not a bot session', at: 1 }] },
  ];
  const g = callGraph(sessions);
  assert.deepEqual(g.edges.map((e) => [e.from, e.to, e.kind, e.msgs.length]), [['Lead', 'Planner', 'handoff', 2], ['Planner', 'Dev', 'handoff', 1], ['QA', 'Planner', 'reply', 1]]);
  const req = g.edges[1].msgs[0];
  assert.equal(req.answer.from, 'Dev');
  assert.equal(req.answer.request, req);
  assert.deepEqual([g.paired, g.replies], [1, 2]);
});

test('lines: two at most, inner lane for the nearer, ends never cross; two to one card meet it 10px apart', async () => {
  const { routes, LANES } = await import('../web/bot-calls.js');
  const nums = (d) => d.match(/-?[\d.]+/g).map(Number);
  // both up: the nearer (y 100) on the inner lane and leaving higher on the chosen card (y 300)
  const up = routes(50, 300, [{ key: 'far', y: 20, out: false }, { key: 'near', y: 100, out: true }]);
  const near = up.find((p) => p.key === 'near'); const far = up.find((p) => p.key === 'far');
  assert.deepEqual([near.lane, far.lane], LANES);
  assert.deepEqual([LANES[0], LANES[1]], [6, 13]);
  const n = nums(near.d); const f = nums(far.d);
  assert.equal(n[0], 49); // leaves the card's edge sideways
  assert.ok(n[1] < f.at(-1)); // the nearer leaves above the farther (which ends on the chosen card: out false)
  assert.equal(f[0], 49); assert.equal(f[1], 20); // the farther starts at its sender
  // one up, one down: both inner, the up one leaves above
  const ud = routes(50, 300, [{ key: 'd', y: 500, out: true }, { key: 'u', y: 100, out: true }]);
  assert.deepEqual(ud.map((p) => [p.key, p.lane, nums(p.d)[1]]), [['u', 6, 295], ['d', 6, 305]]);
  // to and from one card: apart there too, the outer farther out
  const tw = routes(50, 300, [{ key: 'a', y: 100, out: true }, { key: 'b', y: 100, out: false }]);
  const ends = Object.fromEntries(tw.map((p) => [p.key, p.key === 'a' ? nums(p.d).at(-1) : nums(p.d)[1]]));
  assert.deepEqual(ends, { a: 105, b: 95 });
});

test('a bot keeps its colour and two-letter initials', async () => {
  const { botHue, initialsOf } = await import('../web/bot-calls.js');
  assert.deepEqual(['Lead', 'Planner', 'Dev', 'Reviewer', 'QA', 'Designer'].map(botHue), [0, 1, 2, 3, 4, 5]);
  assert.equal(botHue('Ops'), botHue('Ops'));
  assert.ok(botHue('Ops') >= 0 && botHue('Ops') < 6);
  assert.deepEqual(['Dev', 'Designer', 'QA', 'Lead', 'Reviewer'].map(initialsOf), ['Dv', 'Ds', 'QA', 'Ld', 'Rv']);
  assert.deepEqual(['TH-YONG PR봇', 'TH-YONG 개발봇', 'Ops Bot'].map(initialsOf), ['PR', '개발', 'Bo']);
});

test('a line title counts each kind and the replies to its requests', async () => {
  const { callGraph, edgeTitle } = await import('../web/bot-calls.js');
  const g = callGraph([
    { id: 'd', bot: 'd', botName: 'Designer', mail: [
      { from: 'Dev', type: 'handoff', id: 'm1', at: 1 }, { from: 'Dev', type: 'handoff', id: 'm2', at: 2 }, { from: 'Dev', type: 'status', at: 3 }] },
    { id: 'v', bot: 'v', botName: 'Dev', mail: [{ from: 'Designer', type: 'reply', id: 'r1', requestId: 'm1', at: 4 }] },
  ]);
  assert.equal(edgeTitle(g.edges[0]), 'Dev → Designer · handoff 2 · status 1 · reply 1/2');
});

test("a reply in the requester's session pairs with its request on Home, also when that session is not on Home", async () => {
  const { withAnswers, unanswered } = await import('../src/server/api.js');
  const { callGraph, edgeTitle } = await import('../web/bot-calls.js');
  // QA's session got Reviewer's questions; QA's answers sit in Reviewer's session (botAnswer.from QA, requestId)
  const qa = { id: 'q', bot: 'qa', botName: 'QA', mail: [
    { from: 'Reviewer', type: 'question', id: 'msg_q1', subject: 'a', at: 1 }, { from: 'Reviewer', type: 'question', id: 'msg_q2', subject: 'b', at: 2 }] };
  const reviewer = [{ from: 'QA', type: 'reply', id: 'msg_r1', requestId: 'msg_q1', at: 3 }, { from: 'QA', type: 'reply', id: 'msg_r2', requestId: 'msg_q2', at: 4 }];
  // on Home together: paired in the browser
  assert.equal(edgeTitle(callGraph([qa, { id: 'r', bot: 'pr', botName: 'Reviewer', mail: reviewer }]).edges.find((e) => e.to === 'QA')), 'Reviewer → QA · question 2 · reply 2/2');
  // Reviewer's session not on Home: the server looks there for these two
  assert.deepEqual([...unanswered([qa])], [['Reviewer', 1]]);
  const [withA] = withAnswers([qa], [reviewer]);
  assert.deepEqual(withA.mail.map((m) => m.answer), [{ from: 'QA', at: 3 }, { from: 'QA', at: 4 }]);
  assert.equal(qa.mail[0].answer, undefined); // the cached mail is not changed
  assert.equal(edgeTitle(callGraph([withA]).edges[0]), 'Reviewer → QA · question 2 · reply 2/2');
});

test("a status \"Re: <subject>\" back to the sender answers the request when the sender's session is not on Home; a similar one does not", async () => {
  const { withAnswers } = await import('../src/server/api.js');
  const dev = { id: 'd', bot: 'dev', botName: 'Dev', mail: [
    { from: 'Lead', type: 'handoff', id: 'h1', subject: 'Build it', at: 1 }, { from: 'Lead', type: 'handoff', id: 'h2', subject: 'Build it', at: 2 },
    { from: 'Lead', type: 'question', id: 'q', subject: 'ETA?', at: 3 }] };
  const lead = [{ from: 'Dev', to: 'Lead', type: 'status', subject: 'Re: Build it', at: 5 }, { from: 'Dev', to: 'Lead', type: 'status', subject: 're: ETA?', at: 6 },
    { from: 'Dev', to: 'QA', type: 'status', subject: 'Re: ETA?', at: 7 }];
  const [d] = withAnswers([dev], [lead]);
  assert.deepEqual(d.mail.map((m) => m.answer), [{ from: 'Dev', at: 5 }, undefined, undefined], 'the oldest one; not "re:", not to another bot');
});

test('recent: within the last hour (59 minutes yes, 61 no)', async () => {
  const { isRecent, W_MS } = await import('../web/bot-calls.js');
  const now = 10 * 3600e3;
  assert.equal(W_MS, 3600e3);
  assert.equal(isRecent({ at: now - 59 * 60e3 }, now), true);
  assert.equal(isRecent({ at: now - 61 * 60e3 }, now), false);
});

test('pending: a handoff or question with no reply, 24 hours old at most; a status never', async () => {
  const { isPending } = await import('../web/bot-calls.js');
  const now = 100 * 3600e3;
  const h = (n) => now - n * 3600e3;
  assert.equal(isPending({ type: 'question', at: h(1) }, now), true);
  assert.equal(isPending({ type: 'handoff', at: h(23) }, now), true);
  assert.equal(isPending({ type: 'question', at: h(1), answer: { from: 'QA', at: h(0.5) } }, now), false); // answered
  assert.equal(isPending({ type: 'status', at: h(1) }, now), false);
  assert.equal(isPending({ type: 'reply', at: h(1) }, now), false);
  assert.equal(isPending({ type: 'question', at: h(25) }, now), false); // over 24h: no longer waited on
});

test('activity of a bot: recent count and senders, pending, total; a reply pairs through callGraph', async () => {
  const { callGraph, activityOf, ago } = await import('../web/bot-calls.js');
  const now = Date.parse('2026-12-03T12:00:00Z');
  const min = (n) => now - n * 60e3;
  const g = callGraph([
    { id: 'q', bot: 'qa', botName: 'QA', mail: [
      { from: 'Reviewer', type: 'question', id: 'msg_1', at: min(30) }, // answered below
      { from: 'Reviewer', type: 'question', id: 'msg_2', at: min(42) }, // still waited on
      { from: 'Dev', type: 'handoff', id: 'msg_3', at: min(12) },
      { from: 'Lead', type: 'status', at: min(90) }, // not recent, not pending
      { from: 'Dev', type: 'handoff', id: 'msg_4', at: min(3000) }] }, // 50h: neither
    { id: 'r', bot: 'pr', botName: 'Reviewer', mail: [{ from: 'QA', type: 'reply', id: 'msg_9', requestId: 'msg_1', at: min(20) }] },
  ]);
  const a = activityOf(g.mail.filter((m) => m.to === 'QA'), now);
  assert.deepEqual(a.recent.map((m) => m.id), ['msg_3', 'msg_1', 'msg_2']);
  assert.deepEqual(a.pending.map((m) => m.id), ['msg_2', 'msg_3']); // msg_3: Dev's handoff has no reply either
  assert.deepEqual(a.senders, [{ from: 'Reviewer', n: 2 }, { from: 'Dev', n: 1 }]);
  assert.deepEqual([a.total, a.since], [5, min(3000)]);
  // only waited on: the senders of the pending ones
  const quiet = activityOf([{ from: 'Planner', to: 'Designer', type: 'question', id: 'msg_5', at: min(120) }], now);
  assert.deepEqual([quiet.recent.length, quiet.pending.length, quiet.senders], [0, 1, [{ from: 'Planner', n: 1 }]]);
  assert.deepEqual([ago(30e3), ago(5 * 60e3), ago(3 * 3600e3), ago(50 * 3600e3)], ['now', '5m', '3h', '2d']);
});

test('the Received row (and its open popover) goes when the last hour runs out with nothing waited on', async () => {
  const { activityOf, showsRow, W_MS } = await import('../web/bot-calls.js');
  const t0 = 1_000_000_000;
  const got = [{ from: 'Dev', to: 'Lead', type: 'status', id: 'msg_1', at: t0 }];
  assert.equal(showsRow(activityOf(got, t0 + W_MS - 60_000)), true);
  assert.equal(showsRow(activityOf(got, t0 + W_MS + 60_000)), false); // a total of 1 still, but no row
  const asked = [{ ...got[0], type: 'question' }];
  assert.equal(showsRow(activityOf(asked, t0 + W_MS + 60_000)), true); // still waited on
});

test("the hover card's Last hour leaves out what Pending already shows", async () => {
  const { activityOf } = await import('../web/bot-calls.js');
  const now = 10_000_000;
  const asked = { from: 'Reviewer', to: 'QA', type: 'handoff', subject: '#132 check', id: 'msg_1', at: now - 60_000 };
  const told = { from: 'Reviewer', to: 'QA', type: 'status', subject: 'done', id: 'msg_2', at: now - 30_000 };
  const a = activityOf([asked, told], now);
  assert.deepEqual(a.pending, [asked]);
  assert.deepEqual(a.lastHour, [told]);
  assert.equal(a.recent.length, 2); // "×2": the row still counts both
});

test('hover card subjects drop "Re: " and the card\'s most common [tag]; rows without it or with another keep theirs', async () => {
  const { commonTag, shortSubject } = await import('../web/bot-calls.js');
  const rows = [
    { subject: '[agent-run-inspector] #131 re-check: CPU' },
    { subject: 'Re: [agent-run-inspector] #132 merged' },
    { subject: 'Re: Review notes' }, // no tag: as it is, without Re:
    { subject: '[stt-arena] build' }, // another tag: kept
  ];
  const tag = commonTag(rows);
  assert.equal(tag, 'agent-run-inspector');
  assert.deepEqual(rows.map((m) => shortSubject(m.subject, tag)), ['#131 re-check: CPU', '#132 merged', 'Review notes', '[stt-arena] build']);
  assert.equal(commonTag([{ subject: '[a] x' }, { subject: '[b] y' }, { subject: 'z' }]), undefined); // each tag once: none removed
  assert.equal(shortSubject('Re: Re: [b] y', undefined), '[b] y');
  assert.equal(shortSubject('[x]', 'x'), '[x]'); // nothing left: the whole subject
});
