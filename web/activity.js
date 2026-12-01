// Activity tab: the Orca work items this run's workers did, each as a timeline like Orca's own
// (worker started, added, moved to In progress, a bot's message and files, finished, marked done).
// With a worker selected in the graph, only its items.
import { S } from './strings.js';
import { ApiError } from './api.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const two = (n) => String(n).padStart(2, '0');
/** "14:23" today, "Nov 29 14:23" otherwise. */
export function when(ms, now = Date.now()) {
  if (!ms) return '';
  const d = new Date(ms); const n = new Date(now);
  const t = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return d.toDateString() === n.toDateString() ? t : `${d.toLocaleString('en', { month: 'short' })} ${d.getDate()} ${t}`;
}

const statusName = (s) => S.activity.status[s] ?? s;

/** One event as { icon, who, what, body?, files?, agentId? } for the row. */
export function describe(e) {
  const who = e.actor?.kind === 'you' ? S.activity.you : e.actor?.name ?? '';
  switch (e.kind) {
    case 'worker-start': return { icon: 'start', who: S.activity.started, what: e.task ?? e.agent, agentId: e.agentId };
    case 'worker-end': return { icon: e.status === 'cancelled' ? 'stop' : 'end', who: e.status === 'cancelled' ? S.activity.stopped : S.activity.finished, what: e.agent, agentId: e.agentId };
    case 'made': return { icon: 'made', who, what: S.activity.made };
    case 'status':
      if (e.to === 'done') return { icon: 'done', who, what: S.activity.markedDone, body: e.note };
      if (e.to === 'canceled') return { icon: 'stop', who, what: S.activity.canceled, body: e.note };
      return { icon: e.to === 'working' ? 'working' : 'move', who, what: S.activity.moved(statusName(e.to)), body: e.note };
    case 'commented': return { icon: 'msg', who, what: e.ask ? S.activity.asks : '', body: e.text, files: e.files, message: true };
    case 'linked': {
      const shown = (e.links ?? []).filter((l) => !l.startsWith('dispatch:')); // a dispatch link is the "Worker started" line
      return shown.length ? { icon: 'link', who, what: `${S.activity.linked} ${shown.join(', ')}` } : null;
    }
    default: return { icon: 'move', who, what: e.kind };
  }
}

/** One event as a timeline row (also Home's hover card); `open` adds the ↗ that jumps to its worker. */
export function eventRow(e, { open = true } = {}) {
  const d = describe(e);
  if (!d) return null;
  const r = el('div', `act-ev ic-${d.icon}${d.message ? ' msg' : ''}`);
  r.append(el('span', 'act-dot'));
  const main = el('div', 'act-main');
  const line = el('div', 'act-line');
  if (d.who) line.append(el('b', '', d.who), document.createTextNode(' '));
  if (d.what) line.append(document.createTextNode(d.what));
  if (open && d.agentId) {
    const b = el('button', 'link act-open', '↗');
    b.type = 'button';
    b.title = S.activity.openWorker;
    b.dataset.agent = d.agentId;
    line.append(' ', b);
  }
  main.append(line);
  if (d.body) main.append(el('div', e.hidden ? 'act-body faint' : 'act-body', d.body));
  if (d.files?.length) {
    const f = el('div', 'act-files');
    for (const name of d.files) f.append(el('span', 'act-file', name));
    main.append(f);
  }
  main.append(el('div', 'act-at num', when(e.at)));
  r.append(main);
  return r;
}

export function createActivity({ onShowWorker }) {
  const root = el('div', 'activity');
  let sid = null; let items = null; let failed = false; let timer = null; let scope = null; let agents = new Map();

  async function load() {
    const id = sid;
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(id)}/activity`, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new ApiError(res.status);
      const body = await res.json();
      if (id !== sid) return;
      items = body.items; failed = false;
    } catch {
      if (id !== sid) return;
      failed = items === null;
    }
    paint();
  }

  function paint() {
    if (items === null) return void root.replaceChildren(el('div', 'placeholder', failed ? S.activity.failed : S.activity.loading));
    const shown = scope ? items.filter((i) => i.agents.includes(scope)) : items;
    const parts = [];
    if (scope) {
      const h = el('div', 'act-scope');
      const all = el('button', 'link', S.activity.all);
      all.type = 'button';
      all.dataset.act = 'all';
      h.append(el('span', '', S.activity.scoped(agents.get(scope) ?? '')), document.createTextNode(' · '), all);
      parts.push(h);
    }
    if (!shown.length) parts.push(el('div', 'placeholder', S.activity.none));
    for (const i of shown) {
      const card = el('section', 'act-item');
      const head = el('div', 'act-head');
      head.append(el('span', `act-st st-${i.status}`, statusName(i.status)), el('span', 'act-title', `${i.number != null ? `#${i.number} ` : ''}${i.title}`));
      for (const pr of i.prs) head.append(el('span', 'act-pr num', pr));
      card.append(head, ...i.events.map((e) => eventRow(e)).filter(Boolean));
      parts.push(card);
    }
    root.replaceChildren(...parts);
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-agent]');
    if (b) return void onShowWorker?.(b.dataset.agent);
    if (e.target.closest('[data-act="all"]')) { scope = null; paint(); }
  });

  return {
    el: root,
    /** spans: for worker names; scopeId: a selected worker's span id, or null. */
    update({ sessionId, spans, scopeId }) {
      agents = new Map(spans.filter((s) => s.kind === 'agent').map((s) => [s.id, s.name]));
      scope = scopeId && spans.some((s) => s.id === scopeId && s.orcaIds) ? scopeId : null;
      if (sessionId !== sid) {
        sid = sessionId; items = null; failed = false;
        clearInterval(timer);
        load();
        timer = setInterval(load, 15_000); // Orca keeps adding events while the bot works
      }
      paint();
    },
    destroy() { clearInterval(timer); sid = null; },
  };
}
