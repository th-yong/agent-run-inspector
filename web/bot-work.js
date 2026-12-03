// What a bot is doing, for Home's Work cards and the Team view (one reading for both): its Orca work items in the
// order a card lists them, and the card's line under the bot's name. Pure: no DOM.
import { S } from './strings.js';
import { ago, isPending, shortSubject } from './bot-calls.js';
import { nowOf } from './mini.js';
import { fmtDuration } from './format.js';

export const ITEMS_SHOWN = 4; // items a card lists before "+N more" (a Needs you item is never folded)
export const DONE_SHOWN_MS = 24 * 60 * 60e3; // a finished item no worker on the card did stays this long
const RANK = { needs_you: 0, working: 1, planned: 2 };
const closed = (i) => !(i.status in RANK);

/** Needs you, In progress, Planned (each newest activity first), then finished ones, newest first. */
export function itemOrder(items) {
  return [...items].sort((a, b) => (RANK[a.status] ?? 3) - (RANK[b.status] ?? 3)
    || (closed(a) ? (b.closedAt ?? 0) - (a.closedAt ?? 0) : (b.activityAt ?? 0) - (a.activityAt ?? 0)));
}

/**
 * The items a card lists at `now`: in order, finished ones older than a day left out unless a worker on the card
 * did them (`keep`: item uids), the first ITEMS_SHOWN (and every Needs you, and every kept one) unless `open`.
 * @returns {{ shown: object[], rest: object[] }} rest: the folded ones ("+N more")
 */
export function cardItems(items, { now, keep = new Set(), open = false, max = ITEMS_SHOWN }) {
  const list = itemOrder(items.filter((i) => !closed(i) || keep.has(i.uid) || now - (i.closedAt ?? 0) <= DONE_SHOWN_MS));
  const room = Math.max(max, list.filter((i) => i.status === 'needs_you').length);
  const shown = []; const rest = [];
  list.forEach((i, n) => (open || n < room || keep.has(i.uid) ? shown : rest).push(i));
  return { shown, rest };
}

/** "+4 more · 3 planned · 1 done" for the folded items. */
export function moreText(rest) {
  const n = (st) => rest.filter((i) => i.status === st).length;
  const parts = [['working', n('working')], ['planned', n('planned')], ['done', n('done')], ['canceled', n('canceled')]].filter(([, c]) => c);
  return S.home.moreItems(rest.length, parts.map(([st, c]) => S.home.moreOf[st](c)));
}

/** An item's second line: "Needs you · in chat", "In progress · 1 worker · 1 PR", "Done 3h ago · in chat". */
export function itemText(i, now) {
  const st = S.activity.status[i.status] ?? i.status;
  const when = closed(i) && i.closedAt ? S.home.itemAgo(st, ago(Math.max(0, now - i.closedAt))) : st;
  return S.home.item(when, i.agents?.length ?? 0, i.prs);
}

/**
 * The card's line under a bot's name when none of its agents is at work (that one comes first, see nowOf): a
 * handoff it got and has not answered ("Working: …"), a request it sent that is not answered ("Waiting on X: …"),
 * its last reply or status ("✓ … · 9m"), its first open item's title, else Idle.
 * @param {string} bot the bot's name as the messages say it
 * @param {object[]} mail every message on the page, paired (callGraph(...).mail)
 * @returns {{ kind: 'working'|'waiting'|'result'|'item'|'idle', text: string }}
 */
export function botState(bot, mail, items = [], now = Date.now()) {
  const newest = (list) => list.reduce((a, m) => (!a || m.at > a.at ? m : a), null);
  const got = newest(mail.filter((m) => m.to === bot && m.type === 'handoff' && m.from !== bot && isPending(m, now)));
  if (got) return { kind: 'working', text: S.home.work.working(shortSubject(got.subject)) };
  const sent = newest(mail.filter((m) => m.from === bot && m.to !== bot && isPending(m, now)));
  if (sent) return { kind: 'waiting', text: S.home.work.waitingOn(sent.to, shortSubject(sent.subject)) };
  const done = newest(mail.filter((m) => m.from === bot && m.to !== bot && (m.type === 'reply' || m.type === 'status')));
  if (done) return { kind: 'result', text: S.home.work.result(shortSubject(done.subject), ago(Math.max(0, now - done.at))) };
  const open = itemOrder(items).find((i) => !closed(i));
  return open ? { kind: 'item', text: open.title } : { kind: 'idle', text: S.home.idleBot };
}
export const botLine = (...a) => botState(...a).text;

/** Line 2 of a bot's Work card and of its Team row (one function, so the two read the same): its agent at work
 *  first (`past`: its turn ended, so an agent still marked running is stale), else botState. */
export function botNow(s, mail, now = Date.now(), past = false) {
  const n = past || s.waiting ? null : nowOf(s.agents ?? []);
  if (n) return { kind: 'running', text: `${n.agent.depth > 0 ? `${n.agent.name} · ` : ''}${n.tool ?? S.home.thinking}${n.since ? ` · ${fmtDuration(now - n.since)}` : ''}` };
  return s.bot ? botState(s.botName ?? s.bot, mail, s.items, now) : null;
}
