// Remote computers in the page: their sync state (for grey "disconnected" tags) and the banner that
// offers an Orca SSH target once. The server only accepts a candidate id it offered itself.
import { S } from './strings.js';
import { ApiError } from './api.js';

let doc = { hosts: [], candidates: [] };
const listeners = new Set();
export const onHosts = (fn) => listeners.add(fn);
export const getHosts = () => doc.hosts;
export const getSuggest = () => doc.suggest ?? [];
/** key -> true when its last sync failed (shown grey). */
export const offline = () => new Set(doc.hosts.filter((h) => h.state?.status === 'error').map((h) => h.key));

export async function loadHosts() {
  try {
    const res = await fetch('/api/hosts', { headers: { accept: 'application/json' } });
    if (!res.ok) return;
    doc = await res.json();
  } catch { return; }
  for (const fn of listeners) fn();
}

async function post(path, candidate, body = { candidate }) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new ApiError(res.status);
  return res.json();
}

/** "3 min ago" style for the disconnected tip. */
export function ago(ms, now = Date.now()) {
  if (!ms) return S.hosts.never;
  const m = Math.round((now - ms) / 60000);
  return m < 1 ? S.hosts.justNow : m < 60 ? S.hosts.minAgo(m) : S.hosts.hAgo(Math.round(m / 60));
}

export function hostTip(key, name) {
  const h = doc.hosts.find((x) => x.key === key);
  const where = h?.where ? ` (${h.where})` : '';
  if (h?.state?.status === 'error') return S.hosts.offTip(name, ago(h.state.lastSync), S.hosts.why[h.state.kind] ?? S.hosts.why.failed);
  return S.hosts.onTip(name + where);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The banner above the session list; repaints itself on loadHosts(). */
export function createHostBanner() {
  const box = el('div', 'host-banner');
  box.setAttribute('role', 'status');
  let busy = null; // candidate id being added
  let result = null; // { id, ok, text }

  const button = (text, act, cls = '') => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.dataset.act = act;
    return b;
  };

  function paint() {
    if (busy?.startsWith('typed:')) { box.hidden = false; box.replaceChildren(el('div', 'hb-t', S.hosts.connectingTo(busy.slice(6)))); return; }
    const c = doc.candidates[0];
    if (result && (!c || result.id !== c.id || result.ok)) {
      box.hidden = false;
      box.replaceChildren(el('div', result.err ? 'hb-err' : 'hb-t', result.text), button(S.hosts.ok, 'close', 'link'));
      return;
    }
    if (!c) { box.hidden = true; box.replaceChildren(); return; }
    box.hidden = false;
    const t = el('div', 'hb-t', S.hosts.found);
    const m = el('div', 'hb-m');
    m.append(el('b', '', c.name), document.createTextNode(` · ${S.hosts.meta(c.where, c.projects)}`));
    const parts = [t, m];
    if (result?.id === c.id && !result.ok) parts.push(el('div', 'hb-err', result.text));
    else parts.push(el('div', 'hb-note', S.hosts.copyNote));
    const acts = el('div', 'hb-a');
    if (busy === c.id) acts.append(el('span', 'faint', S.hosts.connecting));
    else acts.append(button(result?.id === c.id ? S.hosts.retry : S.hosts.show, 'add', 'primary'), button(S.hosts.notNow, 'dismiss', 'link'));
    parts.push(acts);
    box.replaceChildren(...parts);
  }

  box.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const c = doc.candidates[0];
    if (act === 'close') { result = null; paint(); return; }
    if (!c || busy) return;
    if (act === 'dismiss') {
      await post('/api/hosts/dismiss', c.id).catch(() => {});
      result = null;
      await loadHosts();
      return;
    }
    if (act !== 'add') return;
    busy = c.id; paint();
    try {
      const r = await post('/api/hosts', c.id);
      result = r.ok ? { id: c.id, ok: true, text: S.hosts.added(r.name) }
        : { id: c.id, ok: r.kind === 'same', text: S.hosts.fail(r.kind, r.where ?? c.where ?? c.name, c.name, r.cmd ?? (c.where ? `ssh ${c.where}` : undefined)) };
    } catch {
      result = { id: c.id, ok: false, text: S.hosts.fail('failed', c.where, c.name) };
    }
    busy = null;
    await loadHosts();
    paint();
  });

  /** A computer typed in the list's "+ Add SSH host" field; the outcome shows here. */
  async function addTyped(dest) {
    busy = `typed:${dest}`;
    box.hidden = false;
    box.replaceChildren(el('div', 'hb-t', S.hosts.connectingTo(dest)));
    try {
      const r = await post('/api/hosts', null, { dest });
      result = r.ok ? { id: busy, ok: true, text: S.hosts.added(r.name) }
        : { id: busy, ok: true, err: true, text: S.hosts.fail(r.kind, r.where ?? dest, r.name ?? dest, r.cmd) };
    } catch (e) {
      result = { id: busy, ok: true, err: true, text: e?.status === 400 ? S.hosts.badDest(dest) : S.hosts.fail('failed', dest, dest) };
    }
    busy = null;
    await loadHosts();
    paint();
  }

  onHosts(paint);
  paint();
  box.addTyped = addTyped;
  return box;
}
