// Bot-to-bot calls on Home's live flow: which Orca bot sent which a handoff, question or status. Read from
// each bot session's received mail (`mail` in GET /api/live). Nothing is drawn by default: a bot card that received
// mail in the last hour, or still has a request to answer, gets a "Received" row inside it (recent counts, never
// totals), and only while a card is hovered, focused or chosen (its row's popover open) are its busiest two lines drawn, in the flow's left padding (lanes 6px and 13px from the cards).
// With no bot mail nothing is added at all.
import { S } from './strings.js';

const SVG = 'http://www.w3.org/2000/svg';
export const KINDS = ['handoff', 'question', 'status', 'reply'];
const RANK = { handoff: 0, question: 1, status: 2, reply: 3 }; // a line of several kinds is drawn as its strongest
const MAX_LINES = 2; // the flow's left padding is 18px: two lanes 7px apart fit, the outer one off its edge
const STACK = 3; // avatars in a Received row

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const svgEl = (tag, attrs = {}) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};
const two = (n) => String(n).padStart(2, '0');
const hm = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const since = (t) => `${new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${hm(t)}`; // Nov 24 14:47

// ---- a bot's own colour (six: the team's bots by name, any other by a hash of its name) and initials ----
const NAMED = ['lead', 'planner', 'dev', 'reviewer', 'qa', 'designer'];
/** 0-5: the palette slot of a bot (stable: the same name always gets the same colour). */
export function botHue(name = '') {
  const i = NAMED.indexOf(name.toLowerCase().split(/\s+/).at(-1)); // "demo Designer" is a Designer: the team's name first doesn't count
  if (i >= 0) return i;
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return h % NAMED.length;
}
export const botColor = (name) => `var(--botc-${botHue(name)})`;
/** An 8px dot in the bot's colour, before its name. */
export function botDot(name) {
  const d = el('span', 'bot-dot');
  d.style.setProperty('--bc', botColor(name));
  d.setAttribute('aria-hidden', 'true');
  return d;
}
/** Two letters. A name of several words: its last word's first two ('TH-YONG PR봇' PR). One word: two capitals if it
 *  has them (QA), else the first letter and the next consonant (Dev Dv, Designer Ds). */
export function initialsOf(name = '') {
  const words = name.trim().split(/\s+/);
  if (words.length > 1) return [...words.at(-1)].slice(0, 2).join('');
  const caps = name.match(/[A-Z0-9]/g);
  if (caps && caps.length >= 2) return caps.slice(0, 2).join('');
  const next = name.slice(1).match(/[bcdfghjklmnpqrstvwxz]/i);
  return `${(name[0] ?? '?').toUpperCase()}${next ? next[0].toLowerCase() : name[1] ?? ''}`;
}

/** A subject's "[tag] #N" key ("[ari] #149 …", "[ari] PR #149 …", "[ari] 리뷰: owner/repo#149"); undefined without one. */
export const topic = (m) => /^((?:\[[^\]]*\]\s*)+)(?:\S+\s+)?(?:[\w.-]+\/[\w.-]+)?(#\d+)(?!\d)/.exec(m.subject ?? '')?.slice(1).join('|').replace(/\s+/g, '');

/**
 * Every bot message of these sessions, paired and grouped (pure: no DOM).
 * A reply sits in the requester's session and names the request (`requestId` = the request's own id), which
 * sits in the answerer's session: a pair is found only when both sessions are given.
 * @returns {{ mail: object[], edges: { key, from, to, kind, msgs, counts }[], replies: number, paired: number }}
 *   mail: each message with `sid` and `to` (the receiving bot); a request has `answer` (its reply, or a status that
 *   answers it: see below) once paired (`superseded`: the newer request whose answer closed it), a reply has `request`,
 *   such a status `closes`. edges: one per sender → receiver, oldest message first, most messages first; a paired
 *   reply is no edge (it shows under its request), a reply whose request is not here is.
 */
export function callGraph(sessions) {
  const mail = [];
  const seen = new Set();
  for (const s of sessions) {
    if (!s.bot) continue;
    const to = s.botName ?? s.bot;
    for (const m of s.mail ?? []) {
      if (m.id && seen.has(m.id)) continue; // ponytail: the same message in two runs of a bot counts once
      if (m.id) seen.add(m.id);
      mail.push({ ...m, sid: s.id, to });
    }
  }
  const byId = new Map(mail.filter((m) => m.id && m.type !== 'reply').map((m) => [m.id, m]));
  let replies = 0; let paired = 0;
  for (const r of mail) {
    if (r.type !== 'reply') continue;
    replies += 1;
    const q = r.requestId ? byId.get(r.requestId) : undefined;
    if (q) { q.answer ??= r; r.request = q; paired += 1; } // a second reply to one request: the first shows under it
  }
  // A status has no requestId: one from the receiver back to the sender, after the request, whose subject is exactly
  // "Re: <the request's subject>", answers it too (the oldest open one). Never a guess from a similar subject.
  const asks = mail.filter((m) => (m.type === 'handoff' || m.type === 'question') && !m.answer).sort((a, b) => a.at - b.at);
  for (const st of [...mail].sort((a, b) => a.at - b.at)) {
    if (st.type !== 'status' || !st.subject?.startsWith('Re: ')) continue;
    const q = asks.find((m) => !m.answer && m.from === st.to && m.to === st.from && m.at < st.at && `Re: ${m.subject}` === st.subject);
    if (q) { q.answer = st; st.closes = q; }
  }
  // A newer request to the same bot about the same "[tag] #N" replaces the older ones ("new head …, test this one"),
  // and only it gets answered: its answer closes the older open ones too (`superseded`). Same sender, receiver and
  // tag(s) and number only ("[ari] #149 …", "[ari] PR #149 …", "[ari] 리뷰: owner/repo#149"); an untagged subject
  // never matches. The kind is not compared: an answered question closes an older handoff on the same key too.
  const all = mail.filter((m) => (m.type === 'handoff' || m.type === 'question') && topic(m));
  for (const n of all.filter((m) => m.answer)) { // ponytail: O(n²) over tagged requests (a day's are a few hundred)
    for (const q of all) {
      if (!q.answer && q.at < n.at && q.from === n.from && q.to === n.to && topic(q) === topic(n)) { q.answer = n.answer; q.superseded = n; }
    }
  }
  const groups = new Map();
  for (const m of mail) {
    if (m.request || m.from === m.to) continue;
    const key = `${m.from}\u0000${m.to}`;
    let g = groups.get(key);
    if (!g) { g = { key, from: m.from, to: m.to, msgs: [], counts: {} }; groups.set(key, g); }
    g.msgs.push(m);
    g.counts[m.type] = (g.counts[m.type] ?? 0) + 1;
  }
  const edges = [...groups.values()].map((g) => ({
    ...g, msgs: g.msgs.sort((a, b) => a.at - b.at), kind: Object.keys(g.counts).sort((a, b) => RANK[a] - RANK[b])[0],
  })).sort((a, b) => b.msgs.length - a.msgs.length || a.key.localeCompare(b.key));
  return { mail, edges, replies, paired };
}

/** "Dev → Designer · handoff 4 · status 3 · reply 3/4" (reply: requests answered / handoffs and questions sent). */
export function edgeTitle(e) {
  const asks = e.msgs.filter((m) => m.type === 'handoff' || m.type === 'question');
  const reply = asks.length ? `${S.calls.kind.reply} ${asks.filter((m) => m.answer).length}/${asks.length}` : e.counts.reply ? `${S.calls.kind.reply} ${e.counts.reply}` : '';
  return [`${e.from} → ${e.to}`, ...['handoff', 'question', 'status'].filter((k) => e.counts[k]).map((k) => `${S.calls.kind[k]} ${e.counts[k]}`), reply].filter(Boolean).join(' · ');
}

// ---- recent activity: a bot session never closes, so the card says what is happening now, not totals ----
export const W_MS = 60 * 60e3; // recent: the last hour (S.calls.w and S.calls.lastW say it)
export const PENDING_MS = 24 * 60 * 60e3; // a request unanswered for longer is no longer waited on
/** Within the last W at `now` (W old at most: 59 minutes yes, 61 no). */
export const isRecent = (m, now) => now - m.at <= W_MS;
/** A request still waited on: a handoff or question with no reply yet, 24 hours old at most (a status needs none). */
// its receiver's item marked Done or Canceled closes it too (team-model.js stageOf). ponytail: here even when a handoff
// down its chain is still open, which the Team view's bar reads as open; the header then counts one fewer
export const isPending = (m, now) => (m.type === 'handoff' || m.type === 'question') && !m.answer && !(m.item?.status === 'done' || m.item?.status === 'canceled') && now - m.at <= PENDING_MS;
/** "now", then 5m, 3h, 2d. */
export function ago(ms) {
  const m = Math.floor(ms / 60e3);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}
/**
 * What `got` (messages, e.g. a bot's received mail) says at `now` (pure): the recent ones newest first, the pending
 * ones oldest first, the senders by count (of the recent ones, else of the pending ones), the total and the first time.
 */
export function activityOf(got, now) {
  const recent = got.filter((m) => isRecent(m, now)).sort((a, b) => b.at - a.at);
  const pending = got.filter((m) => isPending(m, now)).sort((a, b) => a.at - b.at);
  const count = new Map();
  for (const m of recent.length ? recent : pending) count.set(m.from, (count.get(m.from) ?? 0) + 1);
  const senders = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([from, n]) => ({ from, n }));
  const lastHour = recent.filter((m) => !pending.includes(m)); // the hover card's Last hour: one still waited on is under Pending only
  return { recent, pending, lastHour, senders, total: got.length, since: got.length ? Math.min(...got.map((m) => m.at)) : null };
}
/** A bot gets a Received row (and may keep its popover open) only while something is recent or waited on. */
export const showsRow = (a) => a.recent.length > 0 || a.pending.length > 0;

// A subject as a hover card row shows it: without "Re: ", and without the card's most common [tag] (a team's
// "[agent-run-inspector] ...", on two rows or more), so rows differ where they differ. A row without that tag, or
// with another one, keeps what it has.
const TAG = /^\[([^\]]*)\]\s*/;
const RE = /^(re:\s*)+/i;
const bare = (t) => (t ?? '').replace(RE, '');
export const commonTag = (list) => {
  const n = new Map();
  for (const m of list) { const t = TAG.exec(bare(m.subject))?.[1]; if (t !== undefined) n.set(t, (n.get(t) ?? 0) + 1); }
  let best; let most = 1; // a tag on one row only is not noise
  for (const [t, c] of n) if (c > most) { best = t; most = c; } // a tie: the first seen
  return best;
};
export function shortSubject(subject, tag) {
  let t = bare(subject);
  const m = TAG.exec(t);
  if (m && tag !== undefined && m[1] === tag) t = bare(t.slice(m[0].length));
  return t || subject;
}

export const LANES = [6, 13]; // px left of the cards (the outer one off the panel's edge)
const R = 8; // corner
const SLOT = 10; // two ends on one card, this far apart

/**
 * Paths for at most two lines between the chosen card (left edge x0, middle ys) and others (pure).
 * lines: [{ key, y, out }]: y the other card's middle, out: the chosen card sent. Each line leaves a card
 * sideways, turns (r 8) into its lane and back in; of two lines one way the nearer takes the inner lane and
 * leaves nearer its way, so they never cross; two lines to one card meet it 10px apart, the outer one farther out.
 * @returns {{ key, d, lane }[]}
 */
export function routes(x0, ys, lines) {
  const up = lines.filter((l) => l.y < ys).sort((a, b) => b.y - a.y); // nearest first
  const down = lines.filter((l) => l.y >= ys).sort((a, b) => a.y - b.y);
  const order = [...up, ...[...down].reverse()]; // ends on the chosen card, top to bottom
  const out = [];
  for (const [dir, list] of [[-1, up], [1, down]]) {
    list.forEach((l, i) => {
      const x = x0 - LANES[i];
      const sy = ys + (order.indexOf(l) - (order.length - 1) / 2) * SLOT;
      const twin = list.length > 1 && list[0].y === list[1].y;
      const ey = l.y + (twin ? (i ? dir : -dir) * (SLOT / 2) : 0);
      const [y1, y2, s] = l.out ? [sy, ey, dir] : [ey, sy, -dir];
      const d = `M${x0 - 1} ${y1} Q${x} ${y1} ${x} ${y1 + s * R} V${y2 - s * R} Q${x} ${y2} ${x0 - 1} ${y2}`;
      out.push({ key: l.key, d, lane: LANES[i] });
    });
  }
  return out;
}

function legendMark(kind) {
  const s = svgEl('svg', { width: 22, height: 8, 'aria-hidden': 'true', class: `bc-lg k-${kind}` });
  s.append(svgEl('line', { x1: 1, y1: 4, x2: 17, y2: 4, class: 'bc-line' }), svgEl('path', { d: 'M17 1 L20.5 4 L17 7', class: 'bc-tip' }));
  return s;
}

/**
 * The overlay. `flow` is the live flow section (positioned), `boxes` its lane lists (live, earlier today),
 * `cardOf(sid)` a session's root card (its parent holds the Received row), `head` the title row the legend
 * joins; `onOpen(sid)` opens a run. update(sessions) takes the polled sessions, draw() places everything after layout.
 */
export function createBotCalls({ flow, boxes, head, cardOf, onOpen }) {
  const svg = svgEl('svg', { class: 'bc-svg', 'aria-hidden': 'true' });
  const defs = svgEl('defs');
  for (const k of KINDS) {
    const end = svgEl('marker', { id: `bc-end-${k}`, markerWidth: 6, markerHeight: 8, refX: 5, refY: 4, orient: 'auto', markerUnits: 'userSpaceOnUse', class: `k-${k}` });
    end.append(svgEl('path', { class: 'bc-tip', d: 'M1 0.5 L5 4 L1 7.5' }));
    const dot = svgEl('marker', { id: `bc-dot-${k}`, markerWidth: 4, markerHeight: 4, refX: 2, refY: 2, markerUnits: 'userSpaceOnUse', class: `k-${k}` });
    dot.append(svgEl('circle', { class: 'bc-dot', cx: 2, cy: 2, r: 2 }));
    const ring = svgEl('marker', { id: `bc-ring-${k}`, markerWidth: 8, markerHeight: 8, refX: 4, refY: 4, markerUnits: 'userSpaceOnUse', class: `k-${k}` });
    ring.append(svgEl('circle', { class: 'bc-ring', cx: 4, cy: 4, r: 2.25 })); // 6px across, hollow: still waited on
    defs.append(end, dot, ring);
  }
  svg.append(defs);
  const layer = el('div', 'bc-layer'); // the line tooltip and the popover
  const tip = el('div', 'bc-tipline bc-card');
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  const legend = el('span', 'bc-legend');
  legend.setAttribute('aria-hidden', 'true'); // the lines are a picture; the Received rows and their popovers say it all
  legend.append(...['handoff', 'question', 'status'].map((k) => { const s = el('span', `bc-lg-i k-${k}`); s.append(legendMark(k), S.calls.kind[k]); return s; }));
  const win = el('span', 'bc-win', S.calls.lastWin); // what "×N" counts, while any Received row shows
  win.setAttribute('aria-hidden', 'true'); // each row's label says it
  const pop = el('div', 'bc-pop');
  pop.setAttribute('role', 'dialog');
  pop.hidden = true;
  layer.append(tip, pop);
  let graph = { mail: [], edges: [], replies: 0, paired: 0 };
  let on = false; // anything added to the page
  let sessionsById = new Map();
  const lines = new Map(); // edge key -> { g, hit, line, e }
  const rows = new Map(); // sid -> Received row button
  let hover = null; // { bot, sid }: a card under the pointer or focused
  let chosen = null; // { bot, sid }: the card whose popover is open
  let popFrom = null;

  const laneOf = (t) => t?.closest?.('.h-lane');
  const focusAt = (t) => { const sid = laneOf(t)?.dataset.lane; const s = sid && sessionsById.get(sid); return s?.bot ? { bot: s.botName ?? s.bot, sid } : null; };
  let leaveT = 0;
  const stay = () => clearTimeout(leaveT);
  const onOver = (e) => { stay(); const f = focusAt(e.target); if (f?.sid !== hover?.sid) { hover = f; draw(); } };
  // the pointer crosses the gap between a card and its lines: wait a moment before dropping them
  const onLeave = () => { stay(); leaveT = setTimeout(() => { if (hover) { hover = null; draw(); } }, 250); };
  const onOut = (e) => { if (!laneOf(e.relatedTarget)) onLeave(); };
  // the pointer left the cards for somewhere else on the page (a line keeps them); leaving the window (resizing
  // it by its edge) keeps the chosen card and its lines
  const onPage = (e) => { if (boxes.some((b) => b.contains(e.target))) return; if (svg.contains(e.target)) stay(); else onLeave(); };
  for (const b of boxes) { b.addEventListener('pointerover', onOver); b.addEventListener('focusin', onOver); b.addEventListener('focusout', onOut); }
  document.addEventListener('pointerover', onPage);

  function setOn(v) {
    if (v === on) return;
    on = v;
    if (v) { head.append(legend, win); head.after(svg, layer); } else { svg.remove(); layer.remove(); legend.remove(); win.remove(); closePop(); for (const r of rows.values()) dropRow(r); rows.clear(); }
  }

  function rowOf(m) {
    const b = el('button', 'bc-row');
    b.type = 'button';
    const chip = el('span', `bc-kchip k-${m.type}`, S.calls.kind[m.type]);
    const subj = el('span', 'bc-subj', m.subject || '—');
    subj.title = m.subject;
    b.append(chip, subj, el('span', 'bc-at num', hm(m.at)));
    if (m.type === 'handoff' || m.type === 'question') {
      b.append(m.answer ? el('span', 'bc-ans', S.calls.answered(m.answer.from, hm(m.answer.at))) : el('span', 'bc-ans none', S.calls.noAnswer));
    }
    b.addEventListener('click', () => { closePop(); onOpen(m.sid); });
    return b;
  }

  const received = (bot) => graph.edges.filter((e) => e.to === bot);
  const gotBy = (bot) => graph.mail.filter((m) => m.to === bot && m.from !== bot);

  // the popover of one card: what it received, by sender (busiest first), each sender's messages oldest first
  function openPop(f, opener) {
    const got = received(f.bot);
    if (!got.length) return;
    chosen = f; popFrom = opener;
    const list = el('div', 'bc-pop-list');
    for (const e of got) {
      const hd = el('div', 'bc-pop-h');
      const [who, ...what] = edgeTitle(e).split(' · ');
      hd.append(botDot(e.from), el('b', '', who), el('span', '', what.length ? ` · ${what.join(' · ')}` : ''));
      list.append(hd, ...e.msgs.map(rowOf));
    }
    pop.replaceChildren(list);
    pop.setAttribute('aria-label', S.calls.got(f.bot));
    pop.hidden = false;
    const fr = flow.getBoundingClientRect(); const r = opener.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(r.right - fr.left + 12, flow.clientWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${Math.max(8, r.top - fr.top - 8)}px`;
    draw();
    pop.querySelector('.bc-row')?.focus();
  }
  function closePop() {
    if (pop.hidden) return;
    const from = popFrom;
    chosen = null; popFrom = null;
    const back = pop.contains(document.activeElement) || document.activeElement === document.body;
    pop.hidden = true;
    if (back) from?.focus?.(); // keyboard users land where they were
    draw();
  }
  const onKey = (e) => { if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); closePop(); } };
  const onDown = (e) => {
    if (pop.hidden || pop.contains(e.target) || e.target.closest?.('.bc-got')) return;
    closePop();
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onDown, true);

  // the line tooltip: 12px right of and below the pointer (never above it); over a card's name row it moves
  // down to that card's Received row, so it never covers a bot's name or Bot tag
  // the hover card: Pending (oldest first), the last W (newest first), the total; a section with no rows is left out
  const MAX_ROWS = 6; // ponytail: the popover lists them all
  function cardRows(list, right, tag) {
    return list.slice(0, MAX_ROWS).map((m) => {
      const r = el('div', `bc-card-r k-${m.type}`);
      const what = el('span', 'bc-card-w');
      if (isPending(m, Date.now())) what.append(el('i', 'bc-ring-i'));
      what.append(`${S.calls.kind[m.type]} · ${m.from} → ${m.to}`);
      // two alike requests told apart; cut first. The full subject is in the popover (click the row); this card takes no pointer
      if (m.subject) what.append(el('span', 'bc-card-s', shortSubject(m.subject, tag)));
      r.append(what, el('span', 'bc-card-t', right(m)));
      return r;
    });
  }
  function fillCard(got) {
    const now = Date.now();
    const a = activityOf(got, now);
    const parts = [];
    const tag = commonTag([...a.pending.slice(0, MAX_ROWS), ...a.lastHour.slice(0, MAX_ROWS)]);
    if (a.pending.length) parts.push(el('div', 'bc-card-h', S.calls.pendingH), ...cardRows(a.pending, (m) => S.calls.waiting(ago(now - m.at)), tag));
    if (a.lastHour.length) parts.push(el('div', `bc-card-h${parts.length ? ' bc-card-sep' : ''}`, S.calls.lastW), ...cardRows(a.lastHour, (m) => S.calls.ago(ago(now - m.at)), tag));
    if (a.total) parts.push(el('div', `bc-card-f${parts.length ? ' bc-card-sep' : ''}`, S.calls.total(a.total, since(a.since))));
    tip.replaceChildren(...parts);
  }
  // 12px right of and below the pointer (never above it); over a card's name row it moves down to that card's
  // Received row, so it never covers a bot's name or Bot tag
  function showTip(got, ev) {
    fillCard(got);
    tip.hidden = false;
    const fr = flow.getBoundingClientRect();
    const w = tip.offsetWidth; const h = tip.offsetHeight + 2; // and a 2px margin
    const maxLeft = fr.left + flow.clientWidth - w - 4;
    let left = Math.max(4, Math.min(ev.clientX + 12, maxLeft));
    let top = ev.clientY + 12;
    for (const b of boxes) for (const nm of b.querySelectorAll('.h-node.root .h-nm')) {
      const r = nm.getBoundingClientRect();
      if (left < r.right + 2 && left + w > r.left && top < r.bottom + 2 && top + h > r.top) {
        // past the name to its right while there is room (a tall card never slides down the column); else below the name
        if (r.right + 8 <= maxLeft) left = r.right + 8;
        else { const row = nm.closest('.h-root-cell')?.querySelector('.bc-got'); top = Math.max(top, row ? row.getBoundingClientRect().top : r.bottom + 4); }
      }
    }
    tip.style.left = `${left - fr.left}px`;
    tip.style.top = `${top - fr.top}px`;
  }

  function lineFor(e) {
    let a = lines.get(e.key);
    if (!a) {
      const g = svgEl('g', { class: 'bc-edge' });
      const hit = svgEl('path', { class: 'bc-hit' });
      const line = svgEl('path', { class: 'bc-line' });
      g.append(hit, line);
      a = { g, hit, line, e };
      g.addEventListener('pointermove', (ev) => showTip(graph.mail.filter((m) => m.from === a.e.from && m.to === a.e.to), ev));
      g.addEventListener('pointerleave', () => { tip.hidden = true; });
      svg.append(g);
      lines.set(e.key, a);
    }
    a.e = e;
    return a;
  }

  // the card's Received row: avatars of the busiest senders, the busiest by name, "+N" the rest
  // the card's Received row: the senders of the last W (busiest first; else of what is still pending), the busiest by
  // name, "N pending" and "×N · 1h"; with nothing recent it is dim (avatars faded, no ×N)
  function rowFor(sid, bot, a) {
    let r = rows.get(sid);
    if (!r) {
      r = el('button', 'bc-got');
      r.type = 'button';
      r.addEventListener('click', () => {
        const mine = chosen?.sid === sid;
        closePop();
        if (!mine) openPop({ bot: r.bot, sid }, r);
      });
      r.addEventListener('pointermove', (ev) => { if (pop.hidden) showTip(gotBy(r.bot), ev); });
      r.addEventListener('pointerleave', () => { tip.hidden = true; });
      rows.set(sid, r);
    }
    r.bot = bot;
    const used = new Set();
    const stack = el('span', 'bc-stack');
    for (const { from } of a.senders.slice(0, STACK)) {
      let ini = initialsOf(from);
      if (used.has(ini)) ini = `${from[0]}${from.at(-1)}`; // ponytail: a clash in one stack takes the last letter
      used.add(ini);
      const av = el('span', 'bc-av', ini);
      av.style.setProperty('--bc', botColor(from));
      stack.append(av);
    }
    const k = el('span', 'bc-got-k', '↙'); // received (the row's label says it)
    k.setAttribute('aria-hidden', 'true');
    const right = el('span', 'bc-got-n');
    if (a.pending.length) { const p = el('span', 'bc-pend'); p.append(el('i', 'bc-ring-i'), S.calls.pending(a.pending.length)); right.append(p); }
    if (a.recent.length) { const n = el('span', 'bc-got-c'); n.append(el('b', 'num', `×${a.recent.length}`), el('span', 'bc-got-w', ` · ${S.calls.w}`)); right.append(n); }
    r.replaceChildren(k, stack, el('span', 'bc-got-who', a.senders[0]?.from ?? ''), right);
    r.classList.toggle('bc-dim', !a.recent.length);
    r.removeAttribute('title');
    r.setAttribute('aria-label', S.calls.gotAria([
      ...(a.recent.length ? [S.calls.recentAria(a.recent.length, a.senders.map((x) => x.from).join(', '))] : []),
      ...(a.pending.length ? [S.calls.pending(a.pending.length)] : [])].join('; ')));
    r.setAttribute('aria-expanded', String(chosen?.sid === sid));
    const card = cardOf(sid);
    if (card && r.previousElementSibling !== card) { r.previousElementSibling?.classList.remove('bc-has'); card.after(r); card.classList.add('bc-has'); }
    // no room for the name (5rem at least): first the "· 1h" goes (the hover card says it), then the name; never a cut name
    const over = () => r.scrollWidth > r.clientWidth + 1;
    r.classList.remove('bc-tight', 'bc-now');
    if (over()) r.classList.add('bc-now');
    if (over()) r.classList.add('bc-tight');
  }
  function dropRow(r) { r.previousElementSibling?.classList.remove('bc-has'); r.remove(); }

  // the card a bot is drawn as: its first lane on screen (live before earlier today)
  function cards() {
    const out = new Map();
    for (const b of boxes) for (const lane of b.children) {
      const sid = lane.dataset?.lane;
      const s = sid ? sessionsById.get(sid) : null;
      if (!s?.bot) continue;
      const name = s.botName ?? s.bot;
      if (!out.has(name)) out.set(name, sid);
    }
    return out;
  }

  function update(sessions) {
    sessionsById = new Map(sessions.map((s) => [s.id, s]));
    graph = callGraph(sessions);
    setOn(graph.edges.length > 0);
  }

  function draw() {
    if (!on) return;
    const at = cards();
    // Received rows: on each bot's first card, when it received any
    const keepRow = new Set();
    const now = Date.now();
    for (const [bot, sid] of at) {
      if (!cardOf(sid)) continue;
      const a = activityOf(gotBy(bot), now);
      if (showsRow(a)) { rowFor(sid, bot, a); keepRow.add(sid); } // nothing recent or waited on: no row
    }
    // the open popover's row went (its last hour ran out): close it with the row, focus back on the card
    // (the row is gone); closePop draws again
    if (chosen && !keepRow.has(chosen.sid)) { popFrom = cardOf(chosen.sid) ?? popFrom; closePop(); if (!chosen) return; }
    for (const [sid, r] of rows) if (!keepRow.has(sid)) { dropRow(r); rows.delete(sid); }
    // lines: the chosen (else hovered) card's two busiest of the last W, else still waited on, to cards on screen
    const f = chosen ?? hover;
    const sel = f && cardOf(f.sid);
    const otherOf = (e) => (e.from === f.bot ? e.to : e.from);
    const act = new Map(graph.edges.map((e) => [e.key, { recent: e.msgs.filter((m) => isRecent(m, now)).length, pending: e.msgs.filter((m) => isPending(m, now)).length }]));
    const shown = sel ? graph.edges.filter((e) => (e.from === f.bot || e.to === f.bot) && (act.get(e.key).recent || act.get(e.key).pending) && at.has(otherOf(e)) && cardOf(at.get(otherOf(e))))
      .sort((x, y) => act.get(y.key).recent - act.get(x.key).recent || act.get(y.key).pending - act.get(x.key).pending).slice(0, MAX_LINES) : [];
    const fr = flow.getBoundingClientRect();
    const mid = (n) => { const r = n.getBoundingClientRect(); return { x: Math.round(r.left - fr.left), y: Math.round(r.top - fr.top + r.height / 2) }; };
    svg.setAttribute('width', String(flow.clientWidth));
    svg.setAttribute('height', String(flow.clientHeight));
    const keep = new Set();
    const rel = new Set(f ? [f.sid] : []);
    if (shown.length) {
      const s = mid(sel);
      const ends = shown.map((e) => { const other = at.get(otherOf(e)); rel.add(other); return { key: e.key, y: mid(cardOf(other)).y, out: e.from === f.bot }; });
      for (const p of routes(s.x, s.y, ends)) {
        const e = shown.find((x) => x.key === p.key);
        const a = lineFor(e);
        const only = !act.get(e.key).recent; // only waited on: faint, a ring at the receiving end
        a.g.setAttribute('class', `bc-edge k-${e.kind}${only ? ' bc-pend-only' : ''}`);
        a.hit.setAttribute('d', p.d);
        a.line.setAttribute('d', p.d);
        a.line.setAttribute('marker-start', `url(#bc-dot-${e.kind})`);
        a.line.setAttribute('marker-end', `url(#bc-${only ? 'ring' : 'end'}-${e.kind})`);
        keep.add(e.key);
      }
    }
    for (const [k, a] of lines) if (!keep.has(k)) { a.g.remove(); lines.delete(k); }
    if (!keep.size) tip.hidden = true;
    legend.classList.toggle('on', keep.size > 0); // the legend only while lines show
    win.classList.toggle('on', rows.size > 0);
    flow.classList.toggle('bc-sel', keep.size > 0);
    for (const b of boxes) for (const lane of b.children) {
      lane.classList?.toggle('bc-rel', keep.size > 0 && rel.has(lane.dataset.lane));
      lane.classList?.toggle('bc-on', Boolean(f) && lane.dataset.lane === f.sid);
    }
  }

  const destroy = () => {
    stay();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('pointerover', onPage);
    for (const b of boxes) { b.removeEventListener('pointerover', onOver); b.removeEventListener('focusin', onOver); b.removeEventListener('focusout', onOut); }
  };
  return { update, draw, destroy, graph: () => graph };
}
