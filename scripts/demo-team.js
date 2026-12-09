#!/usr/bin/env node
// WARNING: writes into --home (bot folders, .claude/projects, orca/bot-items.sqlite): give it a new empty folder, never your real HOME.
// README demo, part 2: a made-up Orca team in a fake HOME, so the real app shows the Work and Team views, a bot's
// run, its worker and the worker's Orca work item. Six bots (shop-team-lead … shop-team-qa) trade requests over the
// last three hours; Dev's worker "login-tests" keeps working (a tool call every few seconds) while this runs.
// Usage: node scripts/demo-team.js --home <dir> [--hold 600]
//   Then, in the same <dir>: node scripts/demo-dev-project.js --out <dir>/.claude, and the server with only that HOME:
//   env -i PATH="$PATH" HOME=<dir> ARI_ORCA_DIR=<dir>/orca node bin/cli.js --source claude --no-open --no-update-check
// Only made-up data is written. Nothing is read from real run logs or Orca's files.
import { appendFileSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values: opt } = parseArgs({ options: { home: { type: 'string' }, hold: { type: 'string' } } });
if (!opt.home) throw new Error('--home <dir> is required');
const HOME = opt.home;
// Refuse the real HOME, and a folder whose .claude/projects holds anything but this demo's own runs.
const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
if (real(HOME) === real(homedir())) { console.error('demo-team: --home is your real home folder; give it a new empty folder'); process.exit(1); }
const DEMO_PROJECTS = /^(-.*-orca-bots-shop-team-[a-z]+|-work-shop-worktrees-login-tests|-Users-dev-shop-api)$/;
let found = [];
try { found = readdirSync(join(HOME, '.claude', 'projects')); } catch { /* none yet */ }
const other = found.filter((d) => !DEMO_PROJECTS.test(d));
if (other.length) { console.error(`demo-team: ${join(HOME, '.claude', 'projects')} has ${other.length} folder(s) that are not this demo's; give --home a new empty folder`); process.exit(1); }
const holdMs = (Number(opt.hold ?? 600) || 0) * 1000;
const now = Date.now();
const M = 60_000;
const OPUS = 'claude-opus-5-5';
const SONNET = 'claude-sonnet-5-5';
const projects = join(HOME, '.claude', 'projects');
const enc = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');
let n = 0;
const uid = () => `00000000-0000-4000-a000-${String(++n).padStart(12, '0')}`;

// ---- the bots ----
const NAMES = ['Lead', 'Planner', 'Designer', 'Reviewer', 'Dev', 'QA'];
const bots = Object.fromEntries(NAMES.map((name, i) => {
  const slug = `shop-team-${name.toLowerCase()}`;
  const cwd = join(HOME, '.orca', 'bots', slug);
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(cwd, 'bot.json'), JSON.stringify({ id: `bot-${slug}`, name }));
  const dir = join(projects, enc(cwd));
  mkdirSync(dir, { recursive: true });
  const sid = `00000000-0000-4000-b000-00000000000${i + 1}`;
  return [name, { name, slug, cwd, sid, file: join(dir, `${sid}.jsonl`), events: [] }];
}));

// ---- the last hour's mail, as each receiver's session records it ----
let mseq = 0;
const ids = {};
/** A request (handoff/question) or status from `from` to `to`, `ago` minutes back; returns its msg id. */
function send(ago, from, to, type, subject, body, key) {
  const id = `msg_demo${String(++mseq).padStart(4, '0')}`;
  if (key) ids[key] = id;
  const payload = { botRequest: { from, kind: `${type}: ${subject}` } };
  const text = `──── From: ORCA_SESSION_ID:${bots[from].slug} (orca_session_id:demo-${bots[from].slug}) (${type}) ────\nSubject: ${subject}\n${body}\n[Payload: ${JSON.stringify(payload)}]\n${type === 'status' ? '[No reply: status]' : `[Reply: orca orchestration reply --id ${id} --body "…"]`}`;
  bots[to].events.push({ at: now - ago * M, kind: 'mail', text });
  return id;
}
function reply(ago, from, to, key, subject, body) {
  const payload = { requestId: ids[key], botAnswer: { from } };
  const text = `──── From: ORCA_SESSION_ID:${bots[from].slug} (orca_session_id:demo-${bots[from].slug}) (status) ────\nSubject: Re: ${subject}\n${body}\n[Payload: ${JSON.stringify(payload)}]\n[No reply: answer]`;
  bots[to].events.push({ at: now - ago * M, kind: 'mail', text });
}

// earlier hours (#10, #11), so the Team view has earlier time to scroll back to
send(170, 'Lead', 'Dev', 'handoff', '[shop] #10 Search ranking fix', 'Sold-out products rank above ones in stock. Fix the sort.', 'e1');
send(158, 'Dev', 'Reviewer', 'handoff', '[shop] #10 Review PR #121', 'In-stock first, then relevance.', 'e2');
reply(146, 'Reviewer', 'Dev', 'e2', '[shop] #10 Review PR #121', 'Approved.');
send(144, 'Reviewer', 'QA', 'handoff', '[shop] #10 Test PR #121', 'Search for a sold-out item and one in stock.', 'e3');
reply(131, 'QA', 'Reviewer', 'e3', '[shop] #10 Test PR #121', 'Passes on staging.');
reply(128, 'Dev', 'Lead', 'e1', '[shop] #10 Search ranking fix', 'Merged as PR #121.');
send(112, 'Lead', 'Planner', 'handoff', '[shop] #11 Invoice PDF', 'Customers want a PDF invoice on the order page.', 'f1');
send(104, 'Planner', 'Designer', 'question', '[shop] #11 Invoice layout?', 'One page, logo at the top?', 'f2');
reply(98, 'Designer', 'Planner', 'f2', '[shop] #11 Invoice layout?', 'One page, logo left, totals boxed.');
send(96, 'Planner', 'Dev', 'handoff', '[shop] #11 Build the invoice PDF', 'Server-side PDF from the order, a link on the order page.', 'f3');
reply(79, 'Dev', 'Planner', 'f3', '[shop] #11 Build the invoice PDF', 'Done in PR #124.');
reply(76, 'Planner', 'Lead', 'f1', '[shop] #11 Invoice PDF', 'Shipped in PR #124.');
send(66, 'QA', 'Lead', 'status', 'Smoke tests green', 'Checkout, search and invoices pass.');

// #12: the login rate limit, Lead → Planner → Dev (+ a question to Designer) → Reviewer → QA
send(56, 'Lead', 'Planner', 'handoff', '[shop] #12 Login rate limit', 'Limit POST /api/login to 5 attempts a minute per IP and username. Plan it and hand it to Dev.', 'a1');
send(50, 'Planner', 'Designer', 'question', '[shop] #12 Copy for the 429 page?', 'What should a locked-out user read, and when can they try again?', 'a2');
reply(45, 'Designer', 'Planner', 'a2', '[shop] #12 Copy for the 429 page?', '"Too many attempts. Try again in a minute." with the time left, no red.');
send(44, 'Planner', 'Dev', 'handoff', '[shop] #12 Build the login rate limit', 'Middleware on /api/login, the limits in config, tests for the 6th attempt and the reset.', 'a3');
reply(42, 'Planner', 'Lead', 'a1', '[shop] #12 Login rate limit', 'Planned: middleware, config, tests. Dev has it.');
send(21, 'Dev', 'Reviewer', 'handoff', '[shop] #12 Review PR #128', 'Rate limit on /api/login, 4 new tests. Tests are still running in login-tests.', 'a4');
reply(13, 'Reviewer', 'Dev', 'a4', '[shop] #12 Review PR #128', 'One nit on the config names; otherwise good to go once tests pass.');
send(12, 'Reviewer', 'QA', 'handoff', '[shop] #12 Test PR #128', 'Try 6 logins in a minute from one IP, then from two.', 'a5');
// #13: an empty cart screen, Lead → Designer, who asks Planner
send(34, 'Lead', 'Designer', 'handoff', '[shop] #13 Empty cart screen', 'The cart page shows a blank table when empty. Draw what it should say.', 'b1');
send(9, 'Designer', 'Planner', 'question', '[shop] #13 Suggest products on an empty cart?', 'A row of recent items, or only a link back to the shop?', 'b2');
// #14: docs, answered quickly
send(28, 'Lead', 'Reviewer', 'question', '[shop] #14 Is the API changelog up to date?', 'Check before Friday’s release.', 'c1');
reply(25, 'Reviewer', 'Lead', 'c1', '[shop] #14 Is the API changelog up to date?', 'Missing #11; added it.');
// statuses (dots)
send(38, 'QA', 'Lead', 'status', 'Nightly checks green', 'All 216 tests passed.');
send(16, 'Dev', 'Lead', 'status', 'PR #128 is open', 'Waiting on review and tests.');

// ---- Dev starts a worker for #12; it is still working ----
const DISPATCH = 'ctx_demo0001';
const TASK = 'task_demo0001';
bots.Dev.events.push({ at: now - 40 * M, kind: 'worker-start' });

// each bot ends its last turn a little after its last message; three are mid-turn now
const busy = { Designer: 'Write', Dev: 'Bash', QA: 'Bash' };

function sessionWriter(b, model) {
  let parent = null;
  const put = (at, rec) => appendFileSync(b.file, `${JSON.stringify({ timestamp: new Date(at).toISOString(), sessionId: b.sid, ...rec })}\n`);
  const base = (type) => { const id = uid(); const r = { parentUuid: parent, isSidechain: false, type, uuid: id, cwd: b.cwd, version: '2.1.300' }; parent = id; return r; };
  let k = 0;
  const usage = () => ({ input_tokens: 900 + (k % 5) * 200, output_tokens: 150 + (k % 7) * 60, cache_read_input_tokens: 22000 + (k % 4) * 5000, cache_creation_input_tokens: 0 });
  return {
    put,
    user: (at, text) => put(at, { ...base('user'), message: { role: 'user', content: text } }),
    tool: (at, name, input, out, ms = 4000) => {
      k++;
      const id = `toolu_${b.slug}_${k}`;
      put(at, { ...base('assistant'), message: { id: `msg_${b.slug}_${k}`, type: 'message', role: 'assistant', model, content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use', usage: usage() } });
      if (out != null) put(at + ms, { ...base('user'), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: out }] } });
      return id;
    },
    say: (at, text) => { k++; put(at, { ...base('assistant'), message: { id: `msg_${b.slug}_${k}`, type: 'message', role: 'assistant', model, content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: usage() } }); },
  };
}

for (const b of Object.values(bots)) {
  writeFileSync(b.file, '');
  const w = sessionWriter(b, OPUS);
  w.put(now - 180 * M, { type: 'custom-title', customTitle: 'Home' });
  w.user(now - 180 * M, 'Start of your shift: check your items and mail.');
  w.say(now - 180 * M + 8000, 'Nothing new yet.');
  for (const e of b.events.sort((x, y) => x.at - y.at)) {
    if (e.kind === 'mail') {
      w.user(e.at, e.text);
      w.tool(e.at + 3000, 'Bash', { command: 'orca orchestration check' }, 'ok', 2000);
      w.say(e.at + 9000, 'On it.');
    } else if (e.kind === 'worker-start') {
      w.user(e.at - 1000, 'Start a worker for the tests of #12.');
      w.tool(e.at, 'Bash', { command: 'orca orchestration worker-start --name login-tests --task-title "Rate limit tests" --worktree new --agent claude' },
        `dispatchId=${DISPATCH} taskId=${TASK}`, 3000);
      w.say(e.at + 6000, 'login-tests is running.');
    }
  }
  if (busy[b.name]) w.tool(now - 30_000, busy[b.name], busy[b.name] === 'Bash' ? { command: 'npm test' } : { file_path: '/work/shop/docs/empty-cart.md' }, null);
}

// ---- the worker (its own file, started by Orca) ----
const wcwd = '/work/shop/worktrees/login-tests';
const wdir = join(projects, enc(wcwd));
mkdirSync(wdir, { recursive: true });
const wb = { slug: 'login-tests', sid: '00000000-0000-4000-b000-000000000101', cwd: wcwd };
wb.file = join(wdir, `${wb.sid}.jsonl`);
writeFileSync(wb.file, '');
const ww = sessionWriter(wb, SONNET);
ww.put(now - 39.5 * M, { type: 'user', uuid: uid(), parentUuid: null, isSidechain: false, cwd: wcwd, entrypoint: 'orca', version: '2.1.300',
  message: { role: 'user', content: `You are working inside Orca, a multi-agent IDE. You are a dispatched worker.\nYour task ID is: ${TASK}\n\n=== TASK ===\nRate limit tests: write tests for the login rate limit.\n  orca orchestration send --type worker_done --task-id ${TASK} --dispatch-id ${DISPATCH}` } });
const STEPS = [
  ['Read', { file_path: `${wcwd}/test/auth.test.ts` }, '156 lines'],
  ['Write', { file_path: `${wcwd}/test/rateLimit.test.ts` }, 'File created'],
  ['Bash', { command: 'npm test -- rateLimit' }, 'Tests: 1 failed, 3 passed, 4 total'],
  ['Read', { file_path: `${wcwd}/src/middleware/rateLimit.ts` }, '38 lines'],
  ['Edit', { file_path: `${wcwd}/test/rateLimit.test.ts` }, 'The file has been updated'],
  ['Bash', { command: 'npm test -- rateLimit' }, 'Tests: 4 passed, 4 total'],
  ['Grep', { pattern: 'rateLimit', path: `${wcwd}/src` }, 'src/routes/auth.ts:44'],
  ['Bash', { command: 'npm test' }, 'Tests: 220 passed, 220 total'],
];
for (let i = 0; i < 18; i++) { const [name, input, out] = STEPS[i % STEPS.length]; ww.tool(now - (38 - i * 2) * M, name, input, out, 20_000); }

// ---- Orca's work items (bot-items.sqlite, Orca's columns) ----
const orca = join(HOME, 'orca');
mkdirSync(orca, { recursive: true });
rmSync(join(orca, 'bot-items.sqlite'), { force: true });
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const items = [ // uid, number, owner, title, status, activity (min ago), closed (min ago)
  ['i12', 12, 'Dev', 'Login rate limit', 'working', 3, null],
  ['i13', 13, 'Designer', 'Empty cart screen', 'working', 9, null],
  ['i14', 14, 'Reviewer', 'API changelog for Friday', 'done', 25, 25],
  ['i15', 15, 'Planner', 'Checkout copy pass', 'planned', 30, null],
  ['i16', 16, 'Lead', 'Release 2.4 on Friday', 'needs_you', 20, null],
  ['i17', 17, 'QA', 'Retest PR #128', 'working', 11, null],
  ['i18', 18, 'Dev', 'Session cookie flags', 'planned', 50, null],
];
const actor = (name) => JSON.stringify({ kind: 'bot', botId: `bot-shop-team-${name.toLowerCase()}` });
const ev = [
  ['i12', 'made', actor('Planner'), { title: 'Login rate limit', status: 'planned' }, 44],
  ['i12', 'status', actor('Dev'), { from: 'planned', to: 'working' }, 41],
  ['i12', 'commented', actor('Dev'), { text: 'Middleware and config are in; login-tests is writing the tests.' }, 30],
  ['i12', 'commented', actor('Dev'), { text: 'PR #128 is open; review asked.' }, 16],
  ['i12', 'commented', actor('Dev'), { text: 'One test failed on the reset window; fixed, re-running.' }, 3],
];
execFileSync('sqlite3', [join(orca, 'bot-items.sqlite'), `
  create table items (uid text primary key, number int, owner_bot_id text, title text, status text, last_activity_at int, created_at int, closed_at int);
  create table item_events (id integer primary key, item_uid text, kind text, actor text, data text, created_at int);
  create table item_links (item_uid text, kind text, ref text);
  ${items.map(([u, num, owner, title, status, act, closed]) => `insert into items values (${q(u)}, ${num}, ${q(`bot-shop-team-${owner.toLowerCase()}`)}, ${q(title)}, ${q(status)}, ${now - act * M}, ${now - 60 * M}, ${closed == null ? 'null' : now - closed * M});`).join('\n')}
  insert into item_links values ('i12', 'dispatch', ${q(DISPATCH)}), ('i12', 'pr', 'example/shop-api#128');
  ${ev.map(([u, kind, a, data, ago]) => `insert into item_events (item_uid, kind, actor, data, created_at) values (${q(u)}, ${q(kind)}, ${q(a)}, ${q(JSON.stringify(data))}, ${now - ago * M});`).join('\n')}
`]);
console.log(HOME);

// ---- keep the worker and the busy bots live ----
const until = Date.now() + holdMs;
let i = 18;
while (Date.now() < until) {
  const [name, input, out] = STEPS[i++ % STEPS.length];
  const id = ww.tool(Date.now(), name, input, null);
  await new Promise((r) => setTimeout(r, 4000));
  ww.put(Date.now(), { type: 'user', uuid: uid(), parentUuid: null, isSidechain: false, cwd: wcwd, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: out }] } });
}
