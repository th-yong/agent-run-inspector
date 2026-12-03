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
  assert.deepEqual(mailIn(t), [{ from: 'Lead', type: 'handoff', subject: 'Spec ready', id: 'msg_0a1' }]);
  const q = msg({ kind: 'question', subject: 'Which port?', id: 'msg_0a2', payload: { botRequest: { from: 'Dev', kind: 'question: answer it' } } });
  assert.equal(mailIn(q)[0].type, 'question');
  const s = msg({ kind: 'status', id: 'msg_0a3', payload: { botRequest: { from: 'QA', kind: 'status: for your information' } } });
  assert.equal(mailIn(s)[0].type, 'status');
});

test('a reply (status header, botAnswer) is kind reply and names the request it answers', () => {
  const t = msg({ kind: 'status', subject: 'Re: Spec ready', id: 'msg_0b9', payload: { requestId: 'msg_0a1', botAnswer: { from: 'Dev', answers: 'your handoff' } } });
  assert.deepEqual(mailIn(t), [{ from: 'Dev', type: 'reply', subject: 'Re: Spec ready', id: 'msg_0b9', requestId: 'msg_0a1' }]);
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
