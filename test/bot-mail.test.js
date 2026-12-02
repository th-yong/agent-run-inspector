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

test('arc geometry: bulge grows with card distance (16px next door, the margin for the farthest); ends on one card 8px apart', async () => {
  const { bulgeOf, spreadOf } = await import('../web/bot-calls.js');
  assert.equal(bulgeOf(1, 4), 16);
  assert.equal(bulgeOf(4, 4), 42);
  assert.ok(bulgeOf(2, 4) > 16 && bulgeOf(2, 4) < bulgeOf(3, 4));
  assert.deepEqual(spreadOf(4, 80), [0, -8, 8, -16]);
  assert.ok(spreadOf(12, 40).every((o) => Math.abs(o) <= 14)); // never past the card
});
