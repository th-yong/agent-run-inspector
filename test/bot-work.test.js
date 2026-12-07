// A bot's Work card: its items in order and folded, and the line under its name (web/bot-work.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botLine, botState, cardItems, itemText, moreText } from '../web/bot-work.js';

const H = 3600e3; const now = 100 * H;
const it = (uid, status, extra = {}) => ({ uid, title: uid, status, prs: 0, agents: [], ...extra });

test('cardItems: Needs you, In progress, Planned (newest activity first), then done; a day-old done item goes; Needs you never folds', () => {
  const items = [it('p1', 'planned', { activityAt: 1 }), it('w', 'working', { activityAt: 1 }), it('d', 'done', { closedAt: now - H }),
    it('p2', 'planned', { activityAt: 5 }), it('old', 'canceled', { closedAt: now - 25 * H }), it('q', 'needs_you', { activityAt: 0 })];
  const { shown, rest } = cardItems(items, { now });
  assert.deepEqual(shown.map((i) => i.uid), ['q', 'w', 'p2', 'p1']);
  assert.deepEqual(rest.map((i) => i.uid), ['d']);
  const asks = Array.from({ length: 6 }, (_, n) => it(`q${n}`, 'needs_you', { activityAt: n }));
  assert.equal(cardItems([...asks, it('w', 'working')], { now }).shown.length, 6, 'every Needs you shows');
  assert.deepEqual(cardItems([it('old', 'done', { closedAt: 0 })], { now, keep: new Set(['old']) }).shown.map((i) => i.uid), ['old'], 'a worker on the card did it');
});

test('item texts: in chat or workers, PRs, "Done 3h ago"; the fold pill counts by status', () => {
  assert.equal(itemText(it('a', 'needs_you'), now), 'Needs you · in chat');
  assert.equal(itemText(it('a', 'working', { agents: ['w'], prs: 1 }), now), 'In progress · 1 worker · 1 PR');
  assert.equal(itemText(it('a', 'done', { closedAt: now - 3 * H, prs: 1 }), now), 'Done 3h ago · in chat · 1 PR');
  assert.equal(moreText([it('a', 'planned'), it('b', 'planned'), it('c', 'planned'), it('d', 'done')]), '+4 more · 3 planned · 1 done');
});

test('botLine: an open handoff it got, then a request it waits on, then its last result, then an open item, else Idle', () => {
  const m = (type, from, to, subject, at, extra = {}) => ({ type, from, to, subject, at, id: `${from}${at}`, ...extra });
  const got = m('handoff', 'Lead', 'Dev', 'Re: [ari] memory fix #141', now - H);
  const sent = m('question', 'Dev', 'Designer', 'Work view rules', now - 2 * H);
  const reply = m('reply', 'Dev', 'Lead', 'Re: release done', now - 9 * 60e3);
  const items = [it('Plan the release', 'planned'), it('Finish the spec', 'working')];
  assert.equal(botLine('Dev', [got, sent, reply], items, now), 'To answer: [ari] memory fix #141');
  assert.equal(botLine('Dev', [{ ...got, answer: reply }, sent, reply], items, now), 'Waiting on Designer: Work view rules');
  assert.equal(botLine('Dev', [{ ...sent, answer: reply }, reply], items, now), '✓ release done · 9m');
  assert.equal(botLine('Dev', [], items, now), 'Finish the spec');
  assert.equal(botLine('Dev', [m('handoff', 'Lead', 'Dev', 'old', now - 30 * H)], [], now), 'Idle', 'a request older than a day is not waited on');
  // the card hides an Idle line (the line below says it) and drops "Idle ·" below a Working or Waiting one: it needs the kind
  assert.deepEqual([[got], [sent], [reply], [], []].map((mail, n) => botState('Dev', mail, n === 3 ? items : [], now).kind),
    ['working', 'waiting', 'result', 'item', 'idle']);
});
