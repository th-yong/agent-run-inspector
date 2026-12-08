import { S } from './strings.js';
import { parseState, toSearch } from './state.js';
import { onAuthLost, fetchSession, fetchRoots, watchList, watchSession, mergeSpan, trimSpans, upsertSession, ApiError, fetchMeta, fetchLive, fetchSystem, fetchTeamWindow } from './api.js';
import { liveState, createFlushGate, startVisiblePolling } from './live-follow.js';
import { mount, emptyBlock } from './session-list.js';
import { createRunHeader } from './run-header.js';
import { createTimeline } from './timeline.js';
import { createGraph } from './graph.js';
import { createAgentPanel } from './agent-panel.js';
import { startMini } from './mini.js';
import { createHome } from './home.js';
import { mountListResize } from './list-resize.js';
import { createGroupPicker, getGroups, loadGroups, onGroups } from './groups.js';
import { createActivity } from './activity.js';
import { createHostBanner, getHosts, getSuggest, hostTip, loadHosts, offline, onHosts } from './hosts.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const dark = window.matchMedia('(prefers-color-scheme: dark)');

// "ari service update" reopens the Mac app with ?notice=updated:<v> or update-failed:<wanted>:<kept>: shown once
const notice = (() => {
  const q = new URLSearchParams(location.search);
  if (!q.has('notice')) return null;
  const m = /^(?:updated:(\d+\.\d+\.\d+)|update-failed:(\d+\.\d+\.\d+):(\d+\.\d+\.\d+))$/.exec(q.get('notice'));
  q.delete('notice');
  const rest = q.toString();
  history.replaceState(history.state, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
  return m && (m[1] ? { ok: true, version: m[1] } : { ok: false, kept: m[3] });
})();

let state = parseState(location.search);
// ?bot= focuses a Work card once per page load: a Home rebuilt later (Back from a run) leaves focus alone
let botPending = state.bot;
const focusBotOnce = () => { const b = botPending; botPending = null; return b; };
let sessions = null; // null = not loaded yet
let listError = false;
let rootsTried = false;
let roots = null; // folders searched, fetched only when the list is empty
let run = { id: null, status: 'idle', data: null, spans: new Map() };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---- address <-> state ----
function writeUrl(push) {
  const next = location.pathname + toSearch(state);
  if (next === location.pathname + location.search) return;
  history[push ? 'pushState' : 'replaceState'](null, '', next);
}

// ---- theme ----
const effectiveTheme = () => state.theme ?? (dark.matches ? 'dark' : 'light');

function applyTheme() {
  if (state.theme) root.dataset.theme = state.theme;
  else delete root.dataset.theme; // follow the system
  const btn = $('themeBtn');
  const label = effectiveTheme() === 'dark' ? S.theme.toLight : S.theme.toDark;
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

// ---- connection indicator ----
const conn = {}; // stream name -> 'connected' | 'reconnecting'
const setConn = (name, status) => { conn[name] = status; setLive(liveState(conn)); };

function setLive(kind) {
  const text = { connected: S.live.connected, reconnecting: S.live.reconnecting, connecting: S.live.connecting }[kind] ?? S.live.reconnecting;
  $('liveText').textContent = text;
  $('liveDot').className = kind === 'connected' ? 'dot' : kind === 'connecting' ? 'dot off' : 'dot pulse';
}

// ---- list ----
const hostBanner = createHostBanner();
const list = mount($('list'), {
  onSelect: (id) => select(id),
  getSelected: () => state.s,
  getGroups,
  banner: hostBanner,
  hostState: () => ({ off: offline(), tip: hostTip, suggest: getSuggest() }),
  onAddHost: (dest) => hostBanner.addTyped(dest),
});

function renderList() {
  list.update({ sessions, error: listError });
}

const listEmpty = () => sessions !== null && sessions.length === 0;

async function loadRoots() {
  if (rootsTried) return;
  rootsTried = true;
  try { roots = await fetchRoots(); } catch { roots = null; }
  if (listEmpty()) renderMain();
}

// ---- run screen: head (title, totals strip, tabs) + the view for the chosen tab ----
let head = null; // { id, header } - rebuilt per session so numbers do not roll in from another run
let view = null;
let timeline = null; // rebuilt per session, like the head
let activity = null; // the Activity tab (Orca work items), one per page
let graph = null; // { id, graph } - one per session, like the head
let home = null; // the Home screen while no session is chosen
let stopStream = null;

function ensureHead() {
  if (head?.id === state.s) return head.header;
  head?.header.destroy();
  timeline?.destroy();
  timeline = null;
  const header = createRunHeader({
    onBack: () => select(null),
    onTab: (tab) => { state = { ...state, tab }; writeUrl(false); renderMain(); },
    onShowAll: () => { state = { ...state, gsel: null, gopen: null, sel: null, open: null }; writeUrl(false); renderMain(); },
    onHide: (hide) => { state = { ...state, hide }; writeUrl(false); renderMain(); },
  });
  head = { id: state.s, header };
  const picker = createGroupPicker(() => head?.id ?? null);
  header.el.querySelector('.run-meta')?.append(picker.el);
  const destroy = header.destroy.bind(header);
  header.destroy = () => { picker.destroy(); destroy(); };
  view = el('div', 'view');
  graph?.graph.destroy();
  graph?.panel.destroy();
  graph = null;
  return header;
}

function renderMain() {
  const main = $('main');
  document.body.dataset.view = state.s ? 'run' : listEmpty() ? 'empty' : 'list';
  if (!state.s) {
    head?.header.destroy();
    timeline?.destroy();
    head = null;
    graph?.graph.destroy();
    graph?.panel.destroy();
    graph = null;
    if (listEmpty()) {
      home?.destroy();
      home = null;
      loadRoots();
      return void main.replaceChildren(emptyBlock(roots));
    }
    // nothing chosen: Home (this machine and everything running)
    home ??= createHome({ onOpen: openFromHome, focusBot: focusBotOnce(), fetchLive, fetchSystem, fetchTeamWindow, getHosts, onHosts });
    if (main.firstChild !== home.el) main.replaceChildren(home.el);
    return void home.start();
  }
  home?.destroy();
  home = null;
  const header = ensureHead();
  const full = run.id === state.s ? run.data?.summary : null; // the detail summary has the title; the list one may not
  const fromList = sessions?.find((s) => s.id === state.s);
  const summary = full ? { ...full, ...(fromList ? { status: fromList.status, end: fromList.end } : {}) } : fromList;
  const spans = run.id === state.s ? [...run.spans.values()] : [];
  const scopeId = state.tab === 'timeline' ? state.sel : state.gsel;
  header.update({ summary, totals: run.id === state.s ? run.data?.totals : null, spans, scopeId, tab: state.tab, hide: state.hide });
  const ready = run.status === 'ready' && run.id === state.s;
  if (ready && state.tab === 'graph') {
    if (graph?.id !== state.s) {
      graph?.graph.destroy();
      graph?.panel.destroy();
      graph = {
        id: state.s,
        graph: createGraph({ onSelect: selectAgent }),
        panel: createAgentPanel({ onOpen: openCall, onClose: closeAgent }),
      };
    }
    if (view.firstChild !== graph.graph.el || view.lastChild !== graph.panel.el) view.replaceChildren(graph.graph.el, graph.panel.el);
    if (main.firstChild !== header.el) main.replaceChildren(header.el, header.tabs, view);
    const agent = state.gsel ? spans.find((s) => s.id === state.gsel && s.kind === 'agent' && !s.external) : null;
    view.classList.toggle('with-panel', Boolean(agent));
    graph.panel.update({ agent, spans, totals: agent ? run.data?.totals?.byAgent?.[agent.id] : null, sessionId: state.s, openId: state.gopen });
    graph.graph.update({ spans, totals: run.data?.totals, selectedId: state.gsel, hide: state.hide, detailOpen: Boolean(agent) });
    return;
  }
  if (state.tab === 'activity' && ready) {
    timeline?.destroy();
    activity ??= createActivity({ onShowWorker: (id) => { state = { ...state, tab: 'graph', gsel: id, gopen: null }; writeUrl(false); renderMain(); } });
    activity.update({ sessionId: state.s, spans, scopeId: state.gsel });
    if (view.firstChild !== activity.el) view.replaceChildren(activity.el);
    if (main.firstChild !== header.el) main.replaceChildren(header.el, header.tabs, view);
    return;
  }
  const note = run.status === 'loading' ? S.run.loading : run.status === 'missing' ? S.run.notFound : run.status === 'error' ? S.run.loadFailed : S.views[state.tab];
  if (state.tab === 'timeline' && run.status === 'ready' && run.id === state.s) {
    timeline ??= createTimeline({
      onSelect: (id) => { state = { ...state, sel: id }; writeUrl(false); renderMain(); },
      onOpen: (id) => { state = { ...state, open: id }; writeUrl(false); renderMain(); },
    });
    timeline.update({ spans, totals: run.data?.totals, markers: [...(run.data?.markers ?? []), ...(run.data?.mail ?? []).map((m) => ({ ...m, kind: 'mail', ts: m.at }))], turns: run.data?.turns, sel: state.sel, status: run.status, openId: state.open, sessionId: state.s });
    if (view.firstChild !== timeline.el) view.replaceChildren(timeline.el);
  } else {
    timeline?.destroy();
    view.replaceChildren(el('div', 'placeholder', note));
  }
  if (main.firstChild !== header.el) main.replaceChildren(header.el, header.tabs, view);
}

function openFromHome(id, agentId, tab = 'graph') {
  state = { ...state, s: id, tab, sel: null, open: null, gsel: agentId, gopen: null, bot: null };
  writeUrl(true);
  render();
  // a click on Home's card that went away leaves focus nowhere: the opened run takes it
  if (!document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected) $('main').focus({ preventScroll: true });
}

function selectAgent(id) {
  state = { ...state, gsel: state.gsel === id ? null : id, gopen: null };
  writeUrl(false);
  renderMain();
}

function openCall(id) {
  state = { ...state, gopen: id };
  writeUrl(false);
  renderMain();
}

function closeAgent() {
  state = { ...state, gsel: null, gopen: null };
  writeUrl(false);
  renderMain();
}

function stopRun() {
  delete conn.run;
  setLive(liveState(conn));
  stopStream?.();
  stopStream = null;
}

async function fetchRun(id, { first }) {
  try {
    const data = await fetchSession(id);
    if (state.s !== id) return;
    run = { id, status: 'ready', data, spans: new Map(data.spans.map((s) => [s.id, s])) };
    trimSpans(run.spans);
    if (first && !stopStream) startStream(id);
  } catch (e) {
    if (state.s !== id) return;
    if (first) run = { id, status: e instanceof ApiError && e.status === 404 ? 'missing' : 'error', data: null, spans: new Map() };
  }
  renderMain();
}

function startStream(id) {
  let opened = false;
  stopStream = watchSession(id, {
    onSpan: (span) => { if (run.id === id && run.status === 'ready' && mergeSpan(run.spans, span)) { trimSpans(run.spans); gate.request(); } },
    onTotals: (totals) => { if (run.id === id && run.status === 'ready') { run.data = { ...run.data, totals }; gate.request(); } },
    // The first connect right after the load needs no second load; later connects and resync reload everything.
    onStatus: (s) => setConn('run', s),
    onReset: () => { if (opened) fetchRun(id, { first: false }); opened = true; },
  });
}

async function loadRun() {
  const id = state.s;
  if (!id) { stopRun(); run = { id: null, status: 'idle', data: null, spans: new Map() }; return; }
  if (run.id === id && (run.status === 'ready' || run.status === 'loading')) return;
  stopRun();
  run = { id, status: 'loading', data: null, spans: new Map() };
  renderMain();
  await fetchRun(id, { first: true });
}

// While the tab is hidden, stream updates are only stored; one redraw happens when it is shown again.
const gate = createFlushGate(() => document.hidden, () => { renderList(); renderMain(); });
const listGate = createFlushGate(() => document.hidden, renderList);
document.addEventListener('visibilitychange', () => { gate.resume(); listGate.resume(); });

function render() {
  applyTheme();
  renderList();
  renderMain();
  loadRun();
}

function select(id) {
  state = { ...state, s: id, sel: null, open: null, gsel: null, gopen: null };
  writeUrl(true);
  render();
}

// ---- boot ----
onAuthLost(() => {
  const box = $('authLost');
  box.replaceChildren(el('b', '', S.auth.restarted), el('span', '', S.auth.detail));
  box.hidden = false;
  document.body.classList.add('lost'); // hides the screen for good; later redraws cannot bring it back
  stopRun();
});
$('appName').textContent = S.appName;
dark.addEventListener('change', applyTheme);
// The menu bar panel (view=mini) is its own small screen; see mini.js.
if (state.mini) {
  applyTheme();
  startMini(document.body);
} else {
  // Version, and a newer one when the server's hourly check found it (app users never see the terminal).
  // A server that comes back on another version (updated) gets this page reloaded once, so it runs the new code.
  let pageVersion = null;
  const showMeta = () => fetchMeta().then((m) => {
    if (pageVersion && m.version && m.version !== pageVersion) {
      let done = null;
      try { done = sessionStorage.getItem('ari.reloadedFor'); } catch { /* storage blocked */ }
      if (done !== m.version) {
        try { sessionStorage.setItem('ari.reloadedFor', m.version); } catch { /* storage blocked: reload anyway, once per page */ }
        location.reload();
        return;
      }
    }
    pageVersion ??= m.version ?? null;
    $('ver').textContent = m.version ? `v${m.version}` : '';
    const upd = $('upd');
    upd.hidden = !m.latest;
    if (m.latest) { upd.textContent = S.meta.update(m.latest); upd.title = bridge ? S.meta.click(m.latest) : S.meta.how(m.latest); }
    if (m.latest) showUpdatePop(m.latest);
  }, () => {});
  // A newer version: a card once per version (Later remembers it); the header badge stays either way.
  const showUpdatePop = (v) => {
    let seen = null;
    try { seen = localStorage.getItem('ari.updSeen'); } catch { /* storage blocked */ }
    if (seen === v || document.querySelector('.upd-pop')) return;
    const pop = document.createElement('div');
    pop.className = 'upd-pop';
    pop.setAttribute('role', 'dialog');
    const close = () => { pop.remove(); try { localStorage.setItem('ari.updSeen', v); } catch { /* storage blocked */ } };
    const h = document.createElement('b'); h.textContent = S.meta.popTitle(v);
    const p = document.createElement('p'); p.textContent = bridge ? S.meta.popApp : S.meta.popCli;
    pop.append(h, p);
    if (!bridge) { const c = document.createElement('code'); c.textContent = 'npm i -g agent-run-inspector'; pop.append(c); }
    const row = document.createElement('div');
    const later = document.createElement('button'); later.textContent = S.meta.popLater; later.addEventListener('click', close);
    row.append(later);
    if (bridge) {
      const now = document.createElement('button'); now.className = 'primary'; now.textContent = S.meta.popNow;
      now.addEventListener('click', () => { close(); bridge.postMessage({ update: true }); });
      row.append(now);
    }
    pop.append(row);
    document.body.append(pop);
  };
  const bridge = window.webkit?.messageHandlers?.ari; // inside the Mac app: the badge starts the update
  if (bridge) {
    $('upd').classList.add('act');
    $('upd').addEventListener('click', () => bridge.postMessage({ update: true }));
  }
  showMeta();
  if (notice) {
    const pop = document.createElement('div');
    pop.className = 'upd-pop note';
    pop.setAttribute('role', 'status');
    const b = document.createElement('b');
    const ok = document.createElement('button'); ok.textContent = S.meta.ok;
    ok.addEventListener('click', () => pop.remove());
    const row = document.createElement('div'); row.append(ok);
    if (notice.ok) {
      b.textContent = S.meta.updated(notice.version);
      pop.append(b, row);
      setTimeout(() => pop.remove(), 10_000); // a failure stays until OK: it carries the log's path
    } else {
      const mark = document.createElement('span'); mark.className = 'warn'; mark.textContent = '▲ ';
      b.append(mark, S.meta.updateFailed);
      const p = document.createElement('p'); p.textContent = S.meta.stillOn(notice.kept);
      const code = document.createElement('code'); code.textContent = S.meta.updateLog;
      pop.append(b, p, code, row);
    }
    document.body.append(pop);
  }
  mountListResize(document.querySelector('.app'), S.list.resize);
  onGroups(() => list.repaint());
  loadGroups();
  onHosts(() => list.repaint());
  startVisiblePolling(loadHosts, 10_000); // sync state for the grey tags; new Orca targets for the banner
  setInterval(showMeta, 60 * 60 * 1000);
  setLive('connecting');

  // the app name at the top left goes Home (a real link: a modified click still opens a new tab)
  $('brandHome').title = S.home.rowTip;
  $('brandHome').addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (state.s) select(null);
  });
  $('list').addEventListener('click', (e) => {
    const row = e.target.closest('.sess');
    if (row) select(row.dataset.id);
  });
  // first stop for the keyboard: straight to the main view (Home's live flow is a few Tabs on)
  $('skip').textContent = S.skip;
  $('skip').addEventListener('click', (e) => { e.preventDefault(); $('main').focus(); });
  $('themeBtn').addEventListener('click', () => {
    state = { ...state, theme: effectiveTheme() === 'dark' ? 'light' : 'dark' };
    writeUrl(false);
    applyTheme();
  });
  window.addEventListener('popstate', () => {
    state = parseState(location.search);
    render();
  });

  watchList({
    onList: (all) => {
      if (sessions !== null) showMeta(); // a reconnect: the server may have restarted on a new version
      sessions = all;
      listError = false;
      renderList();
      renderMain();
    },
    onSession: (summary) => { sessions = upsertSession(sessions ?? [], summary); listGate.request(); },
    onStatus: (s) => {
      if (s === 'list-error') { listError = true; renderList(); } else setConn('list', s);
    },
  });
  render();
}
