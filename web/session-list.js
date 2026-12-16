// Session list column: filters, search, running-first grouping, empty states. Pure helpers are exported for tests;
// the DOM part only touches `document` when mount() is called.
import { S } from './strings.js';
import { botDot } from './bot-calls.js';
import { createGroup, setGroupOf, showGroupChipMenu, showGroupMenu } from './groups.js';
import { fmtDuration, fmtTokens } from './format.js';
import { hasIcon, getIcon } from './icons.js';

export const PERIODS = ['today', '7d', '30d', 'all'];
export const SOURCES = ['all', 'claude-code', 'codex'];
const DAY = 24 * 60 * 60 * 1000;

const touched = (s) => s.lastWrite || s.end || s.start || 0;

/** Model name -> provider, same rules as the server (src/model/provider.js). */
export function providerOf(model) {
  if (typeof model !== 'string') return 'other';
  let name = model.trim().toLowerCase();
  const slash = name.lastIndexOf('/');
  if (slash !== -1) name = name.slice(slash + 1);
  if (!name) return 'other';
  if (name.startsWith('claude-') || name.includes('-claude') || /^(opus|sonnet|haiku|fable)/.test(name)) return 'anthropic';
  if (/^(gpt-|o1|o3|o4|codex)/.test(name)) return 'openai';
  if (name.includes('gemini')) return 'google';
  return 'other';
}

/** Distinct provider logos (simple-icons slugs) for a session's models, in first-seen order; unknown providers are left out. */
export function providerSlugs(models) {
  return providerMarks(models).map((mark) => mark.slug).filter(Boolean);
}

const PROVIDERS = {
  anthropic: { slug: 'claude', label: 'Anthropic', text: 'A' },
  openai: { slug: 'openai', label: 'OpenAI', text: 'OA' },
  google: { slug: 'googlegemini', label: 'Google', text: 'G' },
};

export function providerMarks(models, source) {
  const names = Array.isArray(models) ? models.filter((model) => typeof model === 'string' && model.trim()) : [];
  const providers = new Set(names.map(providerOf));
  if (!names.length && source === 'codex') providers.add('openai');
  if (!names.length && source === 'claude-code') providers.add('anthropic');
  const marks = [];
  for (const provider of providers) {
    if (!PROVIDERS[provider]) continue;
    const { slug, label, text } = PROVIDERS[provider];
    marks.push(hasIcon(slug) ? { provider, slug, label } : { provider, text, label });
  }
  return marks;
}

export function providerMarkEl(mark) {
  if (mark.slug) return iconEl(mark.slug, mark.label);
  const badge = el('span', 'prov-mono', mark.text);
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', mark.label);
  badge.title = mark.label;
  return badge;
}

/** Earliest time (ms) a session may have been touched to stay in the period; 0 for "all". */
export function periodStart(period, now) {
  if (period === '7d') return now - 7 * DAY;
  if (period === '30d') return now - 30 * DAY;
  if (period === 'today') {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  return 0;
}

/** Sessions that are running always stay, whatever the period. `only`: a Set of ids (a group), or null. */
/** `host`: 'all', 'local' (this computer) or a host key. */
export function filterSessions(sessions, { source = 'all', period = 'all', query = '', only = null, host = 'all' } = {}, now = Date.now()) {
  const since = periodStart(period, now);
  const q = String(query).trim().toLowerCase();
  return sessions.filter((s) => {
    if (source !== 'all' && s.source !== source) return false;
    if (host !== 'all' && (s.host ?? 'local') !== host) return false;
    if (only && !only.has(s.id)) return false;
    if (s.status !== 'running' && since && touched(s) < since) return false;
    if (q && !`${s.title ?? ''}\n${s.botName ?? ''}\n${s.project ?? ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Running sessions first (pinned), then the rest; each newest first. */
export function groupSessions(sessions) {
  const byNew = (a, b) => touched(b) - touched(a);
  return {
    running: sessions.filter((s) => s.status === 'running').sort(byNew),
    recent: sessions.filter((s) => s.status !== 'running').sort(byNew),
  };
}

/** The next wider period, or null when already "all". */
export function widerPeriod(period) {
  const i = PERIODS.indexOf(period);
  return i >= 0 && i < PERIODS.length - 1 ? PERIODS[i + 1] : null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');

/** Local start time: "11:05" today, "Mar 3 11:05" otherwise. */
export function fmtStart(ms, now = Date.now()) {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const n = new Date(now);
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return sameDay ? time : `${MONTHS[d.getMonth()]} ${d.getDate()} ${time}`;
}

// ---- DOM ----
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const SVG = 'http://www.w3.org/2000/svg';
export function iconEl(slug, label = Object.values(PROVIDERS).find((provider) => provider.slug === slug)?.label) {
  const icon = getIcon(slug);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'pi');
  if (slug === 'openai') svg.setAttribute('data-brand', slug);
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
    const title = document.createElementNS(SVG, 'title');
    title.textContent = label;
    svg.append(title);
  } else svg.setAttribute('aria-hidden', 'true');
  svg.style.setProperty('--il', icon.light);
  svg.style.setProperty('--id', icon.dark);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', icon.path);
  svg.append(path);
  return svg;
}

export function sessionRow(s, { selected = false, now = Date.now(), group = null, off = false, tip = null } = {}) {
  const row = el('button', 'sess');
  row.type = 'button';
  row.dataset.id = s.id;
  row.draggable = true; // onto a group chip
  if (selected) row.setAttribute('aria-current', 'true');
  if (s.routine) { row.classList.add('routine'); row.title = S.list.routineTip; } // an Orca bot's scheduled run
  const t = el('div', 't');
  const badge = el('span', `badge ${s.source === 'codex' ? 'cx' : 'cc'}`, S.sourceBadge[s.source] ?? '?');
  badge.title = S.sourceTip(S.source[s.source] ?? s.source);
  t.append(badge);
  if (s.bot) { const b = el('span', 'badge bot', S.list.bot); b.title = S.list.botTip(s.bot); t.append(b, botDot(s.botName ?? s.bot)); }
  t.append(el('span', 'name', s.title || s.botName || s.bot || S.list.untitled));
  if (group) t.append(el('span', 'grp-tag', group));
  if (s.status === 'running') {
    const dot = el('span', s.background ? 'dot pulse bg' : 'dot pulse');
    dot.title = s.background ? S.status.background : S.status.running;
    t.append(dot);
  }
  const m = el('div', 'm');
  const marks = providerMarks(s.models, s.source);
  if (marks.length) {
    const box = el('span', 'provs');
    box.title = S.list.providers;
    for (const mark of marks) box.append(providerMarkEl(mark));
    m.append(box);
  }
  // a bot run with its own topic title still says which bot it is: "<bot name> · <folder>"
  const proj = s.title && s.botName ? `${s.botName} · ${s.project || s.bot}` : s.project;
  if (proj) { const p = el('span', proj === s.project ? 'proj' : 'proj bot-proj', proj); p.title = proj; m.append(p); }
  m.append(el('span', 'num', fmtStart(s.start, now)));
  if (s.start && s.end) m.append(el('span', 'num', fmtDuration(s.end - s.start)));
  m.append(el('span', '', S.list.agents(s.agentCount ?? 0)));
  // The list's quick summary only knows tokens when Claude Code wrote a cost record (on exit) or the run
  // was opened; 0 there means "not counted yet", so nothing is shown.
  const tokens = (s.totals?.input ?? 0) + (s.totals?.output ?? 0) + (s.totals?.cacheRead ?? 0);
  if (tokens) m.append(el('span', 'num', S.list.tokens(fmtTokens(tokens))));
  if (s.status === 'running' || s.status === 'error') {
    m.append(el('span', s.status === 'error' ? 'st-err' : s.background ? 'st-run bg' : 'st-run', s.status === 'error' ? `▲ ${S.status.error}` : s.background ? S.status.background : S.status.running));
  }
  if (s.host) {
    const h = el('span', off ? 'host-tag off' : 'host-tag', s.hostName ?? s.host);
    h.title = tip ?? S.list.hostTip(s.hostName ?? s.host);
    m.append(h);
  }
  if (s.origin && s.origin !== 'default') {
    const o = el('span', 'origin', s.origin);
    o.title = S.list.originTip(s.origin);
    m.append(o);
  }
  row.append(t, m);
  return row;
}

/** Empty state shown in the main area when no log folder yields a session. `roots` = [{source, path, origin}] or null. */
export function emptyBlock(roots) {
  const box = el('div', 'empty');
  box.append(el('h2', '', S.empty.title), el('p', '', S.empty.body));
  const ul = el('ul');
  if (roots === null) ul.append(el('li', '', S.empty.rootsUnknown));
  else if (!roots.length) ul.append(el('li', '', S.empty.noRoots));
  else {
    for (const r of roots) {
      const li = el('li');
      li.append(el('span', 'path', r.path), el('span', 'faint', `${S.source[r.source] ?? r.source} · ${r.origin ?? 'default'}`));
      ul.append(li);
    }
  }
  box.append(ul, el('p', '', S.empty.hint));
  const code = el('code', '', S.empty.command);
  box.append(code);
  return box;
}

/**
 * Builds the list column once (search box and chips stay put so typing is never interrupted) and returns
 * { update({ sessions, error }), filter() }. `onSelect(id)` is called when a row is chosen.
 */
export function mount(box, { onSelect, getSelected, onFilter, getGroups = () => [], banner = null, hostState = () => ({ off: new Set(), tip: () => null, suggest: [] }), onAddHost = null }) {
  const filter = { source: 'all', period: 'today', query: '', group: 'all', host: 'all' };
  let data = { sessions: null, error: false };
  // "Recent" can be folded (long lists); remembered per browser.
  let recentFolded = false;
  try { recentFolded = localStorage.getItem('ari.recentFolded') === '1'; } catch { /* storage blocked */ }

  const head = el('div', 'list-head');
  const search = el('input', 'search');
  search.type = 'search';
  search.placeholder = S.list.searchPlaceholder;
  search.setAttribute('aria-label', S.list.searchPlaceholder);
  const srcSeg = el('div', 'seg');
  srcSeg.setAttribute('role', 'group');
  srcSeg.setAttribute('aria-label', S.list.sourceLabel);
  const chips = el('div', 'row-flex');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', S.list.periodLabel);
  const srcBtns = SOURCES.map((v) => {
    const b = el('button', '', S.list.sources[v]);
    b.type = 'button';
    b.dataset.v = v;
    srcSeg.append(b);
    return b;
  });
  const perBtns = PERIODS.map((v) => {
    const b = el('button', 'chip', S.list.periods[v]);
    b.type = 'button';
    b.dataset.v = v;
    chips.append(b);
    return b;
  });
  const filters = el('div', 'row-flex wrap');
  filters.append(srcSeg);
  // Computer filter: only when some session came from a remote computer
  const hostChips = el('div', 'row-flex wrap host-chips');
  hostChips.setAttribute('role', 'group');
  hostChips.setAttribute('aria-label', S.list.computerLabel);
  const grpChips = el('div', 'row-flex wrap grp-chips');
  grpChips.setAttribute('role', 'group');
  grpChips.setAttribute('aria-label', S.groups.label);
  head.append(...(banner ? [banner] : []), search, filters, chips, hostChips, grpChips);
  // Home sits above the list, outside the filters: a filter that matches nothing cannot hide it
  const home = el('button', 'sess home-row');
  home.type = 'button';
  home.dataset.id = '';
  home.title = S.home.rowTip;
  const homeT = el('div', 't');
  const house = document.createElementNS(SVG, 'svg');
  house.setAttribute('viewBox', '0 0 24 24');
  house.setAttribute('class', 'home-ico');
  house.setAttribute('aria-hidden', 'true');
  const roof = document.createElementNS(SVG, 'path');
  roof.setAttribute('d', 'M3.5 11 12 4l8.5 7M6 9.5V20h4.5v-5.5h3V20H18V9.5');
  house.append(roof);
  const homeN = el('span', 'home-n num');
  homeT.append(house, el('span', 'name', S.home.row), homeN);
  home.append(homeT);
  const body = el('div', 'list-body');
  box.replaceChildren(head, home, body);

  function note(text, ...extra) {
    const n = el('div', 'note', text);
    n.append(...extra);
    return n;
  }

  function paint() {
    for (const b of srcBtns) b.setAttribute('aria-pressed', String(b.dataset.v === filter.source));
    for (const b of perBtns) b.setAttribute('aria-pressed', String(b.dataset.v === filter.period));
    const hosts = new Map();
    for (const s of data.sessions ?? []) if (s.host && !hosts.has(s.host)) hosts.set(s.host, s.hostName ?? s.host);
    if (filter.host !== 'all' && filter.host !== 'local' && !hosts.has(filter.host)) filter.host = 'all';
    const hs = hostState();
    // without remote computers the row is only "+ Add SSH host"
    const keep = hostChips.querySelector('.host-new'); // a name being typed
    hostChips.hidden = hosts.size === 0 && !onAddHost;
    const add = el('button', 'chip add', S.list.addComputer);
    add.type = 'button';
    add.dataset.act = 'add-host';
    add.title = S.list.addComputerTip;
    const chipsList = hosts.size === 0 ? [] : [['all', S.list.computers.all], ['local', S.list.computers.local], ...hosts];
    if (!keep) hostChips.replaceChildren(...chipsList.map(([k, name]) => {
      const b = el('button', hs.off.has(k) ? 'chip off' : 'chip', name);
      if (hosts.has(k)) b.title = hs.tip(k, name) ?? '';
      b.type = 'button';
      b.dataset.h = k;
      b.setAttribute('aria-pressed', String(k === filter.host));
      return b;
    }), ...(onAddHost ? [add] : []));
    const groups = getGroups();
    if (filter.group !== 'all' && !groups.some((g) => g.id === filter.group)) filter.group = 'all';
    if (!grpChips.contains(document.activeElement)) { // keep a name being typed
      const chipsOut = [{ id: 'all', name: S.groups.all }, ...groups].map((g) => {
        const b = el('button', 'chip', g.name);
        b.type = 'button';
        b.dataset.g = g.id;
        b.setAttribute('aria-pressed', String(g.id === filter.group));
        if (g.id !== 'all') b.title = S.groups.dropHint;
        return b;
      });
      const add = el('button', 'chip add', S.groups.add);
      add.type = 'button';
      add.dataset.g = 'new';
      add.title = S.groups.dropHint;
      grpChips.replaceChildren(...chipsOut, add);
    }
    home.setAttribute('aria-current', String(!getSelected()));
    const live = data.sessions?.filter((s) => s.status === 'running').length ?? 0;
    homeN.replaceChildren(...(live ? [el('span', 'dot pulse'), document.createTextNode(String(live))] : []));
    const { sessions, error } = data;
    if (!sessions) return void body.replaceChildren(note(error ? S.list.loadFailed : S.list.loading));
    if (!sessions.length) return void body.replaceChildren(note(S.list.none));
    const now = Date.now();
    const only = filter.group === 'all' ? null : new Set(groups.find((g) => g.id === filter.group)?.sessions ?? []);
    const shown = filterSessions(sessions, { ...filter, only }, now);
    if (!shown.length) {
      const wider = widerPeriod(filter.period);
      const btn = el('button', 'link', wider ? S.list.widen : S.list.clear);
      btn.type = 'button';
      btn.dataset.act = wider ? 'widen' : 'clear';
      return void body.replaceChildren(note(wider ? S.list.noneInRange : S.list.noneMatch, btn));
    }
    const { running, recent } = groupSessions(shown);
    const selected = getSelected();
    const parts = [];
    const row = (s) => sessionRow(s, { selected: s.id === selected, now, group: filter.group === 'all' ? groups.find((g) => g.sessions.includes(s.id))?.name : null, ...(s.host ? { off: hs.off.has(s.host), tip: hs.tip(s.host, s.hostName ?? s.host) } : {}) });
    if (running.length) {
      const h = el('div', 'group-label is-run');
      h.append(el('span', 'dot pulse'), el('span', 'gl-t', S.list.running), el('span', 'gl-n num', String(running.length)));
      parts.push(h, ...running.map(row));
    }
    if (recent.length) {
      const fold = el('button', 'group-label fold');
      fold.append(el('span', `gl-chev${recentFolded ? ' shut' : ''}`, '▾'), el('span', 'gl-t', S.list.recent), el('span', 'gl-n num', String(recent.length)));
      fold.type = 'button';
      fold.dataset.act = 'fold';
      fold.setAttribute('aria-expanded', String(!recentFolded));
      parts.push(fold);
      if (!recentFolded) parts.push(...recent.map(row));
    }
    body.replaceChildren(...parts);
  }

  function change(next) {
    Object.assign(filter, next);
    paint();
    onFilter?.({ ...filter });
  }

  search.addEventListener('input', () => change({ query: search.value }));
  srcSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) change({ source: b.dataset.v });
  });
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) change({ period: b.dataset.v });
  });
  hostChips.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="add-host"]')) return void addHostField();
    const b = e.target.closest('button[data-h]');
    if (b) change({ host: b.dataset.h });
  });
  // "+ Add SSH host" becomes a field: an ssh alias, user@host[:port] or an Orca target's name
  function addHostField() {
    const input = el('input', 'grp-new host-new');
    input.placeholder = S.list.addComputerPlaceholder;
    input.maxLength = 300;
    input.setAttribute('aria-label', S.list.addComputerTip);
    const list = el('datalist');
    list.id = 'ari-host-suggest';
    for (const v of hostState().suggest ?? []) { const o = el('option'); o.value = v; list.append(o); }
    input.setAttribute('list', list.id);
    let done = false; // removing a focused field fires blur inside remove(): end once
    const end = (ok) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      // WebKit leaves the suggestion popup on screen if its field goes while it's open:
      // detach the list and let the popup close before removing the field
      input.removeAttribute('list');
      requestAnimationFrame(() => {
        input.remove(); list.remove();
        if (ok && v) onAddHost(v);
        paint();
      });
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); });
    input.addEventListener('blur', () => end(false));
    hostChips.querySelector('[data-act="add-host"]')?.replaceWith(input, list);
    input.focus();
  }
  // New group from the list: the "+" chip becomes a name field; a session dropped on it goes in.
  function newGroupField(sessionId = null) {
    const input = el('input', 'grp-new');
    input.placeholder = S.groups.newPlaceholder;
    input.maxLength = 40;
    let done = false; // removing a focused field fires blur inside remove(): end once
    const end = (ok) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      input.remove();
      if (ok && name) createGroup(name, sessionId).catch(() => paint()); else paint();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); });
    input.addEventListener('blur', () => end(true));
    grpChips.querySelector('[data-g="new"]')?.replaceWith(input);
    input.focus();
  }
  grpChips.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.g === 'new') newGroupField();
    else change({ group: b.dataset.g });
  });
  // drag a session row onto a group chip
  let dragged = null;
  body.addEventListener('dragstart', (e) => {
    dragged = e.target.closest?.('.sess')?.dataset.id ?? null;
    if (dragged) { e.dataTransfer.setData('text/plain', dragged); e.dataTransfer.effectAllowed = 'move'; }
  });
  body.addEventListener('dragend', () => { dragged = null; for (const c of grpChips.querySelectorAll('.drop')) c.classList.remove('drop'); });
  const target = (e) => { const b = e.target.closest?.('button[data-g]'); return b && b.dataset.g !== 'all' ? b : null; };
  grpChips.addEventListener('dragover', (e) => {
    const b = dragged && target(e);
    for (const c of grpChips.querySelectorAll('.drop')) if (c !== b) c.classList.remove('drop');
    if (b) { e.preventDefault(); b.classList.add('drop'); }
  });
  grpChips.addEventListener('drop', (e) => {
    const b = target(e);
    if (!b || !dragged) return;
    e.preventDefault();
    if (b.dataset.g === 'new') newGroupField(dragged);
    else setGroupOf(dragged, b.dataset.g).catch(() => {});
  });
  grpChips.addEventListener('contextmenu', (e) => {
    const b = target(e);
    if (!b || b.dataset.g === 'new') return;
    e.preventDefault();
    showGroupChipMenu(e.clientX, e.clientY, b.dataset.g);
  });
  body.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.sess');
    if (!row) return;
    e.preventDefault();
    showGroupMenu(e.clientX, e.clientY, row.dataset.id);
  });
  body.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act?.dataset.act === 'widen') {
      change({ period: widerPeriod(filter.period) ?? 'all' });
      return;
    }
    if (act?.dataset.act === 'fold') {
      recentFolded = !recentFolded;
      try { localStorage.setItem('ari.recentFolded', recentFolded ? '1' : '0'); } catch { /* storage blocked */ }
      paint();
      return;
    }
    if (act?.dataset.act === 'clear') {
      search.value = '';
      change({ source: 'all', period: 'all', query: '', group: 'all', host: 'all' });
      return;
    }
    const row = e.target.closest('.sess');
    if (row) onSelect(row.dataset.id);
  });

  paint();
  return {
    update(next) { data = next; paint(); },
    repaint: paint,
    filter: () => ({ ...filter }),
  };
}
