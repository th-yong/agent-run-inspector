// GET /api/team (the Orca plugin's data): its shape, Home's own line and message rules, the cache, strict redaction,
// and the Bearer header (accepted only without Origin).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { teamSummary, fitTeam, TEAM_MAIL_MAX } from '../src/server/team.js';
import { cardOf } from '../web/team-model.js';
import { createApiHandler } from '../src/server/api.js';
import { MAX_OPEN } from '../src/index/index.js';
import { createRedactor } from '../src/model/redact.js';
import { startServer } from '../src/server/http.js';
import { botState } from '../web/bot-work.js';
import { callGraph } from '../web/bot-calls.js';

const M = 60e3; const H = 60 * M; const now = 1000 * H;
const m = (type, from, to, subject, at, extra = {}) => ({ id: `${type}-${from}-${at}`, type, from, subject, at, ...extra });
const bot = (id, name, extra = {}) => ({ id, bot: `demo-team-${name.toLowerCase()}`, botName: `demo-team ${name}`, status: 'ok', lastWrite: now - H, agents: [], ...extra });

function body() {
  const dev = bot('s-dev', 'Dev', { status: 'running', lastWrite: now, agents: [{ id: 'a', name: 'Dev', depth: 0, status: 'running', now: 'Bash', nowStart: now - M, start: 0 }],
    mail: [m('handoff', 'demo-team Lead', 'demo-team Dev', '[demo] build the panel', now - 10 * M)] });
  const reviewer = bot('s-rev', 'Reviewer', { items: [{ uid: 'i1', title: 'Review the panel', status: 'needs_you', activityAt: now }],
    mail: [m('question', 'demo-team Dev', 'demo-team Reviewer', '[demo] which layout?', now - 5 * M)] });
  const lead = bot('s-lead', 'Lead', { lastWrite: now - 2 * H, mail: [m('status', 'demo-team Planner', 'demo-team Lead', 'old news', now - 3 * H)] });
  const other = bot('s-x', 'Designer', { botName: 'other-team Designer', bot: 'other-team-designer', lastWrite: now - 3 * H });
  return { sessions: [dev], today: [reviewer], bots: [dev, reviewer, lead, other, { ...reviewer, id: 's-rev-old', lastWrite: now - 9 * H }] };
}

test('teamSummary: bots with Home\'s line, Needs you > running > recent; last hour or pending mail, newest first; counts', () => {
  const t = teamSummary(body(), { version: '9.9.9', now });
  assert.equal(t.version, '9.9.9');
  assert.equal(t.at, now);
  assert.deepEqual(t.bots.map((b) => b.name), ['demo-team Reviewer', 'demo-team Dev', 'demo-team Lead', 'other-team Designer']);
  const [rev, dev, lead, designer] = t.bots;
  assert.deepEqual({ running: dev.running, line: dev.line, lineKind: dev.lineKind }, { running: true, line: 'Bash', lineKind: 'running' });
  assert.deepEqual(rev.items, { open: 1, needsYou: 1 });
  assert.equal(rev.team, 'demo-team');
  assert.equal(designer.team, 'other-team');
  const mail = callGraph(body().bots).mail;
  assert.equal(rev.line, botState('demo-team Reviewer', mail, rev.items.open ? body().today[0].items : [], now).text);
  assert.equal(lead.line, 'Waiting on demo-team Dev: [demo] build the panel');
  assert.deepEqual(t.mail.map((x) => [x.kind, x.from, x.to, x.subject, x.pending]), [
    ['question', 'demo-team Dev', 'demo-team Reviewer', 'which layout?', true], // the common [demo] tag is dropped
    ['handoff', 'demo-team Lead', 'demo-team Dev', 'build the panel', true],
  ]);
  assert.deepEqual(t.counts, { working: 1, pending: 2, needsYou: 1 });
});

test('teamSummary: working counts open bars to a bot at work, not a bot that runs with none, nor a superseded one', () => {
  const b = body();
  const dev = b.bots[0];
  // the handoff to Dev, then a follow-up on the same "[demo] #7", answered: the first is superseded, Dev runs with no bar open
  dev.mail = [m('handoff', 'demo-team Lead', 'demo-team Dev', '[demo] #7 build the panel', now - 10 * M),
    m('handoff', 'demo-team Lead', 'demo-team Dev', '[demo] #7 new head, test this one', now - 8 * M)];
  b.bots[2].mail.push(m('reply', 'demo-team Dev', 'demo-team Lead', 'done', now - 2 * M, { requestId: `handoff-demo-team Lead-${now - 8 * M}` }));
  const t = teamSummary(b, { now });
  assert.equal(t.bots.find((x) => x.name === 'demo-team Dev').running, true);
  assert.equal(t.lanes.requests.filter((q) => q.to === 'demo-team Dev' && q.end == null).length, 0);
  assert.deepEqual(t.lanes.requests.filter((q) => q.to === 'demo-team Dev').map((q) => q.closeBy), ['superseded', 'reply']);
  assert.equal(t.counts.working, 0);
});

test('teamSummary: a stopped run is not running (no agent line), and the mail list stops at the cap', () => {
  const b = body();
  b.bots[0].mail = Array.from({ length: TEAM_MAIL_MAX + 20 }, (_, i) => m('status', 'demo-team Lead', 'demo-team Dev', `s${i}`, now - i * 1000));
  const t = teamSummary({ ...b, sessions: [] }, { now });
  assert.equal(t.bots.find((x) => x.name === 'demo-team Dev').running, false);
  assert.equal(t.mail.length, TEAM_MAIL_MAX);
  assert.ok(Buffer.byteLength(JSON.stringify(t)) < 256 * 1024);
});

function fakeIndex() {
  let lists = 0;
  const shift = (t) => Date.now() - (now - t); // body() is at `now`; the handler reads the real clock
  const all = body().bots.map((s) => ({ ...s, lastWrite: shift(s.lastWrite), mail: (s.mail ?? []).map((x) => ({ ...x, at: shift(x.at) })) }));
  return {
    get lists() { return lists; },
    list() { lists += 1; return all; },
    open(id) { const s = all.find((x) => x.id === id); return { summary: s, spans: [], mail: s.mail ?? [] }; },
  };
}
async function get(handler, url) {
  let out;
  const res = { setHeader() {}, end(text) { out = JSON.parse(text); } };
  assert.equal(await handler({ url, method: 'GET', headers: {} }, res), true);
  return out;
}

test('/api/team is computed again only after a log change (or when it is 30 s old), not on every request', async () => {
  const index = fakeIndex();
  const handler = createApiHandler({ index, meta: { version: '0.23.0', latest: null } });
  const first = await get(handler, '/api/team');
  assert.equal(first.version, '0.23.0');
  assert.ok(first.bots.length > 0);
  const lists = index.lists;
  await get(handler, '/api/team');
  await get(handler, '/api/team');
  assert.equal(index.lists, lists, 'unchanged logs: the cached answer');
  handler.invalidateTeam();
  const realNow = Date.now;
  Date.now = () => realNow() + 16e3; // past the 15 s floor
  try { await get(handler, '/api/team'); } finally { Date.now = realNow; }
  assert.ok(index.lists > lists, 'a watcher batch makes the next request compute again');
  handler.live.close();
});

test('/api/team in strict mode hides subjects and the lines that quote them', async () => {
  const handler = createApiHandler({ index: fakeIndex(), redactor: createRedactor({ mode: 'strict' }) });
  const t = await get(handler, '/api/team');
  const text = JSON.stringify(t);
  assert.ok(!text.includes('which layout') && !text.includes('build the panel') && !text.includes('Review the panel'));
  assert.equal(t.bots.find((b) => b.name === 'demo-team Lead').line, '(hidden)', 'it quotes a subject');
  handler.live.close();
});

// ---- Bearer over real HTTP ----
const srv = await startServer({ handler: async (req, res) => { res.end('ok'); return true; } });
after(() => srv.close());
function req(path, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: srv.port, path, method, headers: { host: `127.0.0.1:${srv.port}`, ...headers } }, (res) => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    });
    r.on('error', reject); r.end();
  });
}

test('Bearer: the right token without Origin is in; a wrong token, or any Origin, is not', async () => {
  assert.equal(await req('/api/team', { authorization: `Bearer ${srv.token}` }), 200);
  assert.equal(await req('/api/team', { authorization: 'Bearer nope' }), 401);
  assert.equal(await req('/api/team', { authorization: srv.token }), 401, 'the scheme is required');
  assert.equal(await req('/api/team', { authorization: `Bearer ${srv.token}`, origin: `http://127.0.0.1:${srv.port}` }), 401, 'a page of this server uses its cookie');
  assert.equal(await req('/api/team', { authorization: `Bearer ${srv.token}`, origin: 'http://evil.test' }), 403);
  assert.equal(await req('/api/team'), 401);
  assert.equal(await req('/api/meta', { authorization: `Bearer ${srv.token}` }), 200);
  assert.equal(await req('/api/system', { authorization: `Bearer ${srv.token}` }), 200);
  assert.equal(await req('/api/system', { authorization: 'Bearer nope' }), 401);
});

test('Bearer opens only GET /api/team, /api/meta and /api/system: other routes and methods still need the cookie', async () => {
  for (const path of ['/api/sessions', '/api/live', '/api/roots', '/']) assert.equal(await req(path, { authorization: `Bearer ${srv.token}` }), 401, path);
  for (const path of ['/api/team', '/api/system']) assert.equal(await req(path, { authorization: `Bearer ${srv.token}` }, 'POST'), 401, `POST ${path}`);
  assert.equal(await req('/api/sessions', { cookie: `ari_${srv.port}=${srv.token}` }), 200);
});

test('Bearer cannot change anything: PUT and POST routes still need a browser Origin', async () => {
  const handler = createApiHandler({ index: fakeIndex(), hosts: { list: () => [], refresh() {} } });
  for (const [url, method] of [['/api/groups', 'PUT'], ['/api/hosts', 'POST']]) {
    let status;
    const res = { statusCode: 0, setHeader() {}, end() { status = res.statusCode; } };
    await handler({ url, method, headers: { authorization: 'Bearer x' } }, res);
    assert.equal(status, 403, `${method} ${url}`);
  }
  handler.live.close();
});

// ---- the Team view's windows: GET /api/team carries the live hour's lanes; ?from=&to= reads one earlier window ----
test('/api/team has the live hour\'s lanes: rows name their run, no line (the plugin reads bots), bars as requests', async () => {
  const handler = createApiHandler({ index: fakeIndex() });
  const t = await get(handler, '/api/team');
  assert.deepEqual(t.lanes.rows.map((r) => [r.name, r.sid, 'line' in r]), [['demo-team Lead', 's-lead', false], ['demo-team Reviewer', 's-rev', false], ['demo-team Dev', 's-dev', false], ['other-team Designer', 's-x', false]]);
  assert.deepEqual(t.lanes.requests.map((q) => [q.from, q.to, q.kind, q.end]).sort(), [['demo-team Dev', 'demo-team Reviewer', 'question', null], ['demo-team Lead', 'demo-team Dev', 'handoff', null]]);
  assert.equal(t.lanes.window.live, true);
  handler.live.close();
});

function windowIndex() {
  const H0 = Date.now() - 5 * H; // the window: 5 h to 4 h ago
  const opened = [];
  const all = [
    bot('w-dev', 'Dev', { lastWrite: Date.now(), start: H0 - 3 * H, mail: [m('handoff', 'demo-team Lead', 'demo-team Dev', 'build it', H0 + 10 * M), m('handoff', 'demo-team Lead', 'demo-team Dev', 'later one', Date.now() - M)] }),
    bot('w-lead', 'Lead', { lastWrite: Date.now(), start: H0 - 3 * H, mail: [m('reply', 'demo-team Dev', 'demo-team Lead', 'Re: build it', H0 + 2 * H, { requestId: `handoff-demo-team Lead-${H0 + 10 * M}`, body: 'Built, PR open.' })] }),
    bot('w-old', 'Reviewer', { lastWrite: H0 - 2 * H, start: H0 - 9 * H, mail: [] }), // done before the window: never opened
  ];
  return {
    opened, H0,
    list() { return all; },
    open(id) { opened.push(id); const s = all.find((x) => x.id === id); return { summary: s, spans: [], mail: s.mail }; },
  };
}

test('/api/team?from=&to=: that window only, as it stood at its end; runs done before it are never opened', async () => {
  const index = windowIndex();
  const handler = createApiHandler({ index });
  const from = index.H0; const to = from + H;
  const t = await get(handler, `/api/team?from=${from}&to=${to}`);
  assert.deepEqual(t.lanes.window, { from, to, live: false });
  assert.deepEqual(t.lanes.requests.map((q) => [q.subject, q.end]), [['build it', null]], 'answered after the window: open in it; the later one is not in it');
  assert.deepEqual(t.lanes.requests[0].reply, { from: 'demo-team Dev', at: from + 2 * H, excerpt: 'Built, PR open.' }, 'its card still tells the answer that came after');
  assert.equal(cardOf(t.lanes.requests[0], t.lanes.window).back.edge, 'after');
  assert.equal(t.lanes.rows.find((r) => r.name === 'demo-team Lead').line?.kind, 'waiting', 'line 2 reads the window as it stood');
  assert.deepEqual(t.lanes.rows.map((r) => r.name), ['demo-team Lead', 'demo-team Reviewer', 'demo-team Dev'], 'every bot keeps its row');
  assert.ok(!index.opened.includes('w-old'), 'a run last written before the window is not read');
  assert.equal(t.first, from - 9 * H);
  handler.live.close();
});

test('/api/team?from=&to= opens only what the session cache has room for beside Home\'s live set', async () => {
  const index = windowIndex();
  for (let i = 0; i < 30; i++) index.list().push(bot(`w-${i}`, `Bot${i}`, { lastWrite: index.H0 + 2 * H, start: index.H0, mail: [] }));
  const handler = createApiHandler({ index });
  await get(handler, `/api/team?from=${index.H0}&to=${index.H0 + H}`);
  assert.equal(index.opened.length, MAX_OPEN - 2 - 8 - 8, 'MAX_OPEN less headroom, earlier today and Team (none running here)');
  handler.live.close();
});

test('/api/team?from=&to= refuses a bad window: not numbers, backwards, too long, in the future', async () => {
  const handler = createApiHandler({ index: windowIndex() });
  const n = Date.now();
  for (const q of ['from=x&to=1', `from=${n}&to=${n - H}`, `from=${n - 7 * H}&to=${n}`, `from=${n}&to=${n + H}`, `from=-5&to=${n}`]) {
    let status;
    const res = { statusCode: 0, setHeader() {}, end() { status = res.statusCode; } };
    await handler({ url: `/api/team?${q}`, method: 'GET', headers: {} }, res);
    assert.equal(status, 400, q);
  }
  handler.live.close();
});

test('/api/team?from=&to= in strict mode hides subjects and the lines that quote them', async () => {
  const index = windowIndex();
  const handler = createApiHandler({ index, redactor: createRedactor({ mode: 'strict' }) });
  const t = await get(handler, `/api/team?from=${index.H0}&to=${index.H0 + H}`);
  assert.ok(!JSON.stringify(t).includes('build it'));
  handler.live.close();
});

test('/api/team at most 256 KiB: the oldest requests lose their body first, then their reply excerpt', () => {
  const req = (i) => ({ id: `q${i}`, at: i, body: 'b'.repeat(200), reply: { from: 'Dev', at: i + 1, excerpt: 'r'.repeat(200) } });
  const big = { lanes: { requests: Array.from({ length: 800 }, (_, i) => req(800 - i)) } }; // newest first
  fitTeam(big);
  const size = Buffer.byteLength(JSON.stringify(big));
  assert.ok(size <= 256 * 1024, String(size));
  const byAt = [...big.lanes.requests].sort((a, b) => a.at - b.at);
  const cut = byAt.findIndex((q) => q.body);
  assert.ok(cut > 0 && byAt.slice(cut).every((q) => q.body) && byAt.slice(0, cut).every((q) => !q.body), 'the oldest lose it');
  assert.ok(byAt.every((q) => q.reply.excerpt), 'bodies were enough');
  const small = { lanes: { requests: [req(1)] } };
  assert.deepEqual(fitTeam(small), { lanes: { requests: [req(1)] } }, 'under the cap nothing changes');
});

test("teamSummary: each bot's run (sid) and its listed work items, each message's id (the plugin's bot detail)", () => {
  const t = teamSummary(body(), { now });
  const rev = t.bots.find((x) => x.name === 'demo-team Reviewer');
  assert.equal(rev.sid, 's-rev');
  assert.deepEqual(rev.work.map((i) => [i.title, i.status]), [['Review the panel', 'needs_you']]);
  assert.ok(typeof rev.work[0].text === 'string' && rev.work[0].text);
  assert.deepEqual(rev.items, { open: 1, needsYou: 1 }, 'the counts the 0.23 plugin reads stay');
  assert.ok(t.mail.every((x) => x.id), 'each message has its id');
});
