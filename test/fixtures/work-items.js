// Made-up bots and work items (no real sessions): a bot without workers lists its own items "in chat";
// a bot with workers keeps its item → worker tree. ?theme=light for the light theme.
import { createHome } from '/home.js';
if (new URLSearchParams(location.search).get('theme') === 'light') document.documentElement.dataset.theme = 'light';
const now = Date.now(); const m = 60000; const h = 60 * m; let seq = 0;
const mail = (from, type, subject, age, extra = {}) => ({ id: 'demo-' + (++seq), from, type, subject, at: now - age * m, ...extra });
const item = (uid, number, title, status, extra = {}) => ({ uid, number, title, status, prs: 0, agents: [], activityAt: now - 5 * m, ...extra });
const bot = (name, slug, extra) => ({ id: 'demo-' + slug, bot: slug, botName: name, title: 'Home', source: 'claude-code', project: 'demo', status: 'ok',
  lastWrite: now - 2 * m, start: now - 3 * h, end: now - 2 * m, models: ['claude-opus-5-5'],
  agents: [{ id: 'root-' + slug, name, depth: 0, status: 'ok', start: now - 3 * h, end: now - 2 * m, calls: 4 }], mail: [], ...extra });
const planner = bot('Planner', 'demo-planner', { items: [
  item('p1', 237, 'Work view: bot items rule', 'needs_you'),
  item('p2', 233, 'Team view swimlanes spec', 'working'),
  item('p3', 228, 'Sticky metrics follow-up', 'planned', { activityAt: now - 20 * m }),
  item('p4', 226, 'Onboarding copy pass', 'planned', { activityAt: now - 40 * m }),
  item('p5', 225, 'Release notes outline', 'planned', { activityAt: now - 50 * m }),
  item('p6', 224, 'Glossary cleanup', 'planned', { activityAt: now - 60 * m }),
  item('p7', 187, 'Team view spec', 'done', { closedAt: now - 3 * h, prs: 1 }),
] });
const dev = bot('Dev', 'demo-dev', { status: 'running', lastWrite: now - 15 * m, end: undefined,
  agents: [{ id: 'root-dev', name: 'Dev', depth: 0, status: 'running', start: now - 6 * h, calls: 30 },
    { id: 'w1', name: 'Demo service', depth: 1, status: 'running', start: now - 5 * h, calls: 12, now: 'Bash', nowStart: now - 2 * m },
    { id: 'w2', name: 'Run detail split', depth: 1, status: 'ok', start: now - 6 * h, end: now - 2 * h, calls: 9 }],
  items: [item('d1', 219, 'Server memory pass 2', 'working', { agents: ['w1'], prs: 1 }), item('d2', 215, 'Run detail split', 'done', { agents: ['w2'], prs: 1, closedAt: now - 5 * h })] });
planner.mail = [mail('Lead', 'handoff', 'Plan the release', 70, {})];
const designer = bot('Designer', 'demo-designer');
designer.mail = [mail('Planner', 'question', 'Work view rules', 9)];
dev.mail = [mail('Reviewer', 'handoff', 'memory fix #141', 12)];
const sessions = [dev]; const today = [planner, designer];
const home = createHome({ onOpen: () => {}, fetchLive: async () => ({ sessions, today }), fetchSystem: async () => ({ t: Date.now(), history: [], cpu: .12, cores: 8, mem: { used: .32, total: 16 * 2 ** 30 }, load: [1.2, 1.1, 1.0] }) });
document.querySelector('#fixture').append(home.el); home.start(); window.home = home;
