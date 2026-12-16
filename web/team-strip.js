// The Team view's continuous time strip (pure, no DOM): which hours are loaded, how they merge into one model, and
// the one axis they share. GET /api/team?from=&to= stays an hour at a time; the live hour is the Home poll's.
// Hours are slots chained back from one seam (the live hour's start when the first earlier hour was asked for), so
// the live part never leaves a gap: it starts at the seam and runs to now. At most CAP parts are kept (the live part
// counts as one): the far end goes, and comes back by a fetch when scrolled to again.
// Imports only lane-layout.js: the Orca plugin keeps a byte-for-byte copy (plugin/src/team-strip.js, checked by a test).
import { FOLD, fitText, foldX } from './lane-layout.js';

export const W_MS = 60 * 60e3; export const PENDING_MS = 24 * 60 * 60e3; // bot-calls.js's (a test keeps them equal)

export const CAP = 3; // hours kept: the one seen and one each side

/** A fresh strip: only the live hour. past: the fetched hours in time order, { from, to, model }. */
export const liveOnly = () => ({ seam: null, past: [], live: true, first: null });
/** Where the live part starts: the seam once an earlier hour is in, else an hour before now. */
export const liveFrom = (s, now) => s.seam ?? now - W_MS;
/** The loaded range: the oldest hour's start to now (live) or the newest loaded hour's end. */
export const range = (s, now) => ({ from: s.past[0]?.from ?? liveFrom(s, now), to: s.live ? now : s.past.at(-1).to });
/** Whether the loaded range already starts at ARI's first record. */
export const atStart = (s, now) => s.first != null && range(s, now).from <= s.first;

/** The hour to fetch before the loaded range, or null at the start of history. */
export function wantEarlier(s, now) {
  if (atStart(s, now)) return null;
  const from = range(s, now).from;
  return { from: from - W_MS, to: from };
}
/** After the loaded range when the live part was dropped: the next hour, or 'live' once that reaches the seam. */
export function wantLater(s, now) {
  if (s.live) return null;
  const to = s.past.at(-1).to;
  return to >= s.seam ? 'live' : { from: to, to: Math.min(to + W_MS, s.seam) };
}

const parts = (s) => s.past.length + (s.live ? 1 : 0);
/** `slot` ({ from, to, model }) joined at its end of the range (trim drops the far end). Null: no longer next to it. */
export function addSlot(s, slot, now) {
  const r = range(s, now);
  const fresh = s.live && !s.past.length && s.seam == null; // only the live hour, sliding: the first earlier hour sets the seam
  if (slot.to === r.from || (fresh && slot.to <= now)) return { ...s, seam: s.seam ?? slot.to, past: [slot, ...s.past] };
  if (!s.live && slot.from === r.to) return { ...s, past: [...s.past, slot] };
  return null;
}
/** The live part back on (scrolled to the seam). */
export const addLive = (s) => ({ ...s, live: true });
/**
 * Past CAP parts, the far ones out of view (`a`..`b`, the visible times) go: the end farther from the view first. A
 * part in view stays even past CAP (sparse hours fold narrow: three may not fill the view).
 */
export function trim(s, a, b, now) {
  let n = s;
  while (parts(n) > CAP) {
    const left = n.past[0]; const rightFrom = n.live ? liveFrom(n, now) : n.past.at(-1).from;
    const dl = left && left.to < a ? a - left.to : -1; const dr = rightFrom > b ? rightFrom - b : -1;
    if (dl < 0 && dr < 0) break;
    if (dl >= dr) n = { ...n, past: n.past.slice(1) };
    else n = n.live ? { ...n, live: false } : { ...n, past: n.past.slice(0, -1) };
    if (n.live && !n.past.length) n = { ...n, seam: null };
  }
  return n;
}
/** Following now for hours: once the live part runs 2 hours past the seam, only the live hour is kept (what was
 *  before it is a view or more to the left, out of sight; scrolled back, it is fetched again). */
export const trimLive = (s, now) => (s.live && s.seam != null && now - s.seam > 2 * W_MS ? { ...liveOnly(), first: s.first } : s);

/** Still waiting for its answer now: an older hour's open (end null at that hour's end) may be answered since. */
export const openNow = (q, now) => q.end == null && !q.reply && now - q.at < PENDING_MS;

/**
 * The loaded parts as one model (laneModel's shape): requests, dots and works by id, the newest part winning (it saw
 * more: an hour's open request may be answered in the next). A request not open now but open at its hour's end ends at
 * its reply (or its expiry). rows: the newest part's.
 * @param {object[]} models in time order, the live one last
 */
export function mergeParts(models, window, now) {
  const workers = new Map();
  const reqs = new Map(); const dots = new Map(); const works = {}; const external = new Set();
  for (const m of models) {
    for (const worker of m.workers ?? []) workers.set(`${worker.id}:${worker.at}`, worker);
    for (const q of m.requests) reqs.set(q.id, q);
    for (const d of m.dots) dots.set(d.id, d);
    Object.assign(works, m.works ?? {});
    for (const e of m.external ?? []) external.add(e);
  }
  const requests = [...reqs.values()].map((q) => (q.end != null || openNow(q, now) ? q : { ...q, end: q.reply?.at ?? q.at + PENDING_MS }))
    .sort((a, b) => a.at - b.at);
  return { window, rows: models.at(-1)?.rows ?? [], requests, dots: [...dots.values()].filter((d) => !reqs.has(d.id)).sort((a, b) => a.at - b.at),
    ...(workers.size ? { workers: [...workers.values()] } : {}), works, external: [...external].sort() };
}

export function workerRows(workers) {
  const rows = [[], []];
  const groups = new Map();
  for (const worker of [...workers].sort((left, right) => left.at - right.at)) {
    if (!groups.has(worker.id)) groups.set(worker.id, []);
    groups.get(worker.id).push(worker);
  }
  const blocks = [];
  let extra = 0;
  let height = 0;
  for (const group of groups.values()) {
    const row = rows.findIndex(used => !used.some(slot => group.some(turn => turn.at < slot.end && turn.end > slot.at)));
    if (row < 0) { extra++; continue; }
    rows[row].push(...group);
    height = Math.max(height, (row + 1) * 10);
    for (const worker of group) blocks.push({ ...worker, row });
  }
  return { blocks: blocks.sort((left, right) => left.at - right.at), extra, height };
}

export function workerSuffix(count, width) {
  if (!count || width < 210) return '';
  return ` · ${count}` + (width < 240 ? '' : count === 1 ? ' worker' : ' workers');
}

export function workerBoxes(model, positions, axis, rowHeight, small) {
  const boxes = [];
  const { from, to, live } = model.window;
  const right = axis(to);
  for (const [bot, center] of positions) {
    const workers = (model.workers ?? []).filter(worker => worker.bot === bot);
    const { blocks, extra } = workerRows(workers);
    const top = center + rowHeight / 2 + (small ? 1 : 0);
    const height = small ? 8 : 9;
    for (const worker of blocks) {
      const active = live && worker.active;
      const limit = right - (extra && worker.row === 1 ? 24 : 0);
      const end = Math.min(limit, active ? right : axis(Math.min(to, worker.end)));
      const left = Math.min(end - 3, axis(Math.max(from, worker.at)));
      const width = end - left;
      const text = width < 36 ? '' : fitText(worker.workspace, width - 9, small ? 4.8 : 6.4);
      boxes.push({ key: `worker:${worker.id}:${worker.at}`, bot, left, top: top + worker.row * (height + 2), width, height,
        text, active, details: [{ ...worker, active }], more: false });
    }
    if (extra) boxes.push({ key: `workers:${bot}`, bot, left: right - 23, top: top + height + 2, width: 23, height,
      text: `+${extra}`, active: false, details: [...new Map(workers.map(worker => [worker.id, worker])).values()], more: true });
  }
  return boxes;
}

export function workerDescription(worker) {
  return `${worker.workspace} · ${worker.agent} · Started ${clock(worker.at)} · Last turn ${clock(worker.last)} · ${worker.active ? 'Working' : 'Idle'}`;
}

/**
 * The strip's axis: `k` px a ms of activity (fixed by the view's width, not by what is loaded), each idle stretch
 * (lane-layout's foldX) FOLD px. A time keeps its distance to the times after it when an hour is joined before it.
 * @returns foldX's { x, folds, starts } and `width`, from `left`
 */
export function stripAxis(times, { from, to, k, left = 0 }) {
  const probe = foldX(times, { from, to, left: 0, right: 1000 });
  const active = to - from - probe.folds.reduce((n, f) => n + f.b - f.a, 0);
  const width = Math.max(1, active * k + probe.folds.length * FOLD);
  return { ...foldX(times, { from, to, left, right: left + width }), width };
}
/** The time at `px` on an axis (its x, from..to): x is increasing, so halve. */
export function timeAt(x, from, to, px) {
  let a = from; let b = to;
  for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (x(m) < px) a = m; else b = m; }
  return (a + b) / 2;
}

/** Clock labels' step: the least of 5, 10, 15, 30 and 60 minutes at least `gap` px apart at `k` px a ms. */
export const tickStep = (k, gap = 80) => [5, 10, 15, 30, 60].find((m) => m * 60e3 * k >= gap) ?? 60;
/** The round times from..to every `min` minutes (local clock), and whether each is midnight. */
export function roundTimes(from, to, min) {
  const d = new Date(from); d.setSeconds(0, 0);
  d.setMinutes(Math.ceil((d.getMinutes() + (d.getTime() < from ? 1 : 0)) / min) * min);
  const out = [];
  for (; d.getTime() <= to; d.setMinutes(d.getMinutes() + min)) out.push({ t: d.getTime(), midnight: d.getHours() === 0 && d.getMinutes() === 0 });
  return out;
}

const two = (n) => String(n).padStart(2, '0');
export const clock = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
/** The header's range: "13:52–now · live", "13:52–14:52 · past", "Dec 7 13:52–14:52 · past", across midnight
 *  "Dec 7 23:30 – Dec 8 00:30 · past". */
export function rangeText(a, b, live, now) {
  if (live) return `${sameDay(a, now) ? '' : `${day(a)} `}${clock(a)}–now · live`;
  if (!sameDay(a, b)) return `${day(a)} ${clock(a)} – ${day(b)} ${clock(b)} · past`;
  return `${sameDay(a, now) ? '' : `${day(a)} `}${clock(a)}–${clock(b)} · past`;
}
