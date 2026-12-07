// The panel's data rules in Node (made-up data): the 15-minute window, paging, the sheet's words, the open list,
// the state boxes, a bot's hour.
import { assert, test } from 'orca/testing'
import { fakeLanes, fakeTeam } from './fake'
import { ago, busyOf, cardOf, lastHourOf, liveWindow, nameRows, openRequests, openTail, pageTo, problemOf, retryShown, SPAN, windowLabel } from './view'
import { barLayout, timeX } from './lane-layout.js'
import { countsOf, statusBarText, summary } from './text'

const NOW = 10_000_000_000
const M = 60_000

test('live window: the last 15 minutes of the hour ARI sent; what closed before them and older dots go', () => {
  const w = liveWindow(fakeLanes(NOW), NOW)
  assert.deepEqual(w.window, { from: NOW - SPAN, to: NOW, live: true })
  assert.deepEqual(w.requests.map((q) => q.id), ['msg_r1', 'msg_r2', 'msg_r3', 'msg_r4', 'msg_r6'], 'msg_r5 closed 31m ago')
  assert.deepEqual(w.dots.map((d) => d.id), ['d1', 'd2', 'd3'])
  assert.equal(liveWindow(fakeLanes(NOW), NOW + 20 * M).dots.length, 0)
})

test('bars from the shared layout: open ones run to now, a closed one ends where it was answered and says "↩ Sender"', () => {
  const w = liveWindow(fakeLanes(NOW), NOW)
  const X = timeX(NOW, 0, 240, SPAN)
  const bars = barLayout(w.requests, { x: X, left: 0, right: 240, cw: 6.2, leftMax: 150, back: 30 })
  const r1 = bars.find((b) => b.id === 'msg_r1')!; const r4 = bars.find((b) => b.id === 'msg_r4')!
  assert.deepEqual([r1.open, r1.x1, r1.row], [true, 240, 'demo Dev'])
  assert.deepEqual([r4.open, r4.x1, r4.back], [false, 160, '↩ demo Lead'])
})

test('paging: 15 minutes a turn; a turn that would still overlap the live window is live; Now is live', () => {
  assert.equal(pageTo(NOW, 1, NOW), NOW - SPAN)
  assert.equal(pageTo(NOW - SPAN, 1, NOW), NOW - 2 * SPAN)
  assert.equal(pageTo(NOW - SPAN, -1, NOW), Infinity)
  assert.equal(pageTo(NOW - 3 * SPAN, -1, NOW), NOW - 2 * SPAN)
  assert.equal(pageTo(NOW - 3 * SPAN, 0, NOW), Infinity)
  const d = new Date(2026, 11, 7, 16, 15).getTime()
  assert.equal(windowLabel({ from: d - SPAN, to: d, live: false }), '16:00–16:15 · past')
  assert.equal(windowLabel({ from: d - SPAN, to: d, live: true }), 'Last 15 min · live')
})

test("a past window that couldn't load says so and offers Retry; a read one, or live, doesn't", () => {
  const d = new Date(2026, 11, 7, 16, 15).getTime()
  const w = { from: d - SPAN, to: d, live: false }
  assert.equal(windowLabel(w, true), "16:00–16:15 · couldn't\u00a0load")
  assert.deepEqual([retryShown(w, true), retryShown(w, false), retryShown({ ...w, live: true }, true), retryShown(null, true)], [true, false, false, false])
})

test('name column: every team has its name above it and its rows drop it ("demo Lead" under DEMO reads "Lead")', () => {
  const rows = fakeLanes(NOW).rows
  assert.deepEqual(rows.slice(0, 2).map((r) => r.label), ['demo Lead', 'demo Planner'], 'ARI labels the first team in full')
  const shown = nameRows(rows)
  assert.deepEqual(shown.map((r) => r.label), ['Lead', 'Planner', 'Designer', 'Reviewer', 'Dev', 'QA', 'Lead', 'QA'])
  assert.deepEqual(shown.map((r) => r.divider), [true, false, false, false, false, false, true, false])
  assert.deepEqual(shown.map((r) => r.name), rows.map((r) => r.name), 'the name stays whole (title, aria-label, the sheet)')
  const odd = nameRows([{ name: 'Solo', label: 'Solo', team: 'solo-bot', divider: false }])
  assert.deepEqual([odd[0].label, odd[0].divider], ['Solo', true], "a name that doesn't start with its team stays")
})

test('sheet: Working only while the bot is at it, else "To answer"; Waiting for a question; Done with the reply', () => {
  const team = fakeTeam(NOW)
  const w = liveWindow(team.lanes!, NOW).window
  const q = (id: string) => team.lanes!.requests.find((r) => r.id === id)!
  assert.equal(busyOf(team, 'demo Dev'), true)
  assert.equal(busyOf(team, 'arena QA'), false, 'its line says "To answer": no agent running')
  const dev = cardOf(q('msg_r1'), w, NOW, busyOf(team, 'demo Dev'))
  assert.deepEqual([dev.state, dev.age, dev.pulse], ['working', '12m', true])
  const qa = cardOf(q('msg_r3'), w, NOW, busyOf(team, 'arena QA'))
  assert.deepEqual([qa.state, qa.age, qa.pulse], ['answer', '6m', false])
  assert.equal(cardOf(q('msg_r2'), w, NOW, false).state, 'waiting')
  const done = cardOf(q('msg_r4'), w, NOW, false)
  assert.deepEqual([done.state, done.back?.took, done.back?.excerpt, done.sent.edge], ['done', '9m', 'Spec ready: 15-minute window, bars with words.', null])
  const past = { from: NOW - 20 * M, to: NOW - 10 * M, live: false }
  const p = cardOf(q('msg_r4'), past, NOW, true)
  assert.deepEqual([p.sent.edge, p.back?.edge, p.pulse], [null, 'after', false], 'answered after that window; nothing pulses in the past')
  assert.equal(cardOf(q('msg_r1'), past, NOW, true).pulse, false)
  assert.equal(openTail(q('msg_r1'), w), '12m')
  assert.match(openTail(q('msg_r1'), past), /^open at \d\d:\d\d$/)
  const old = { ...q('msg_r1'), at: NOW - 25 * 60 * M }
  assert.deepEqual([cardOf(old, w, NOW, true).state, cardOf(old, w, NOW, true).expired, cardOf(old, w, NOW, true).sent.edge], ['done', true, 'before'])
})

test('open list: only open requests, the newest first', () => {
  assert.deepEqual(openRequests(fakeTeam(NOW)).map((q) => q.id), ['msg_r3', 'msg_r2', 'msg_r1'])
})

test("the state boxes keep v0's words", () => {
  const team = fakeTeam(NOW)
  assert.deepEqual(problemOf({ status: 'off', team }, team.at + 3 * M), { tone: 'neutral', title: "Agent Run Inspector isn't running", body: 'Last data 3m ago' })
  assert.equal(problemOf({ status: 'signin', team })?.tone, 'warning')
  assert.equal(problemOf({ status: 'update', team: null, ariVersion: '0.26.1' })?.body, 'Team view needs 0.27.0 · you have 0.26.1')
  assert.equal(problemOf({ status: 'ok', team }), null)
})

test("a bot's last hour: sent and got, newest first, a reply reads done; a message that is a bar opens its sheet", () => {
  const team = fakeTeam(NOW, 4)
  team.mail[0].id = 'msg_r1' // as if that message were the open request's
  const hour = lastHourOf(team, 'demo Dev', NOW)
  assert.deepEqual(hour.map((m) => m.text), ['From demo Lead · handoff', 'To demo Reviewer · question', 'From demo Lead · status', 'To demo Reviewer · done'])
  assert.deepEqual(hour.map((m) => m.request), ['msg_r1', null, null, null])
  assert.equal(ago(59 * M), '59m')
})

test('the header counts what the lanes show: an idle bot\'s bar is to answer, a superseded or closed one counts nowhere', () => {
  const team = fakeTeam(NOW) // open: Dev's handoff (Dev runs), a question, arena QA's handoff (its agent not running)
  assert.deepEqual(countsOf(team), { working: 1, pending: 3, needsYou: 1 })
  // Lead's agent runs but no bar is open to anyone at work (the owner's "1 working" over OPEN · 0)
  const quiet = { ...team, counts: { working: 1, pending: 0, needsYou: 0 }, // pending: ARI's, superseded ones not counted bots: team.bots.map((b) => ({ ...b, running: b.name === 'demo Lead', lineKind: b.name === 'demo Lead' ? 'running' : 'idle' })),
    lanes: { ...team.lanes!, requests: team.lanes!.requests.map((q) => ({ ...q, end: q.end ?? NOW - M, closeBy: 'superseded' as const })) } }
  assert.equal(summary(countsOf(quiet)), 'Team idle')
  assert.equal(statusBarText({ status: 'ok', team: quiet }), 'Team idle')
  // the open handoff to Dev, Dev idle: to answer (pending), not working
  const idle = { ...team, counts: { ...team.counts, working: 1 }, bots: team.bots.map((b) => ({ ...b, running: false, lineKind: 'idle' })) }
  assert.equal(countsOf(idle).working, 0)
  assert.deepEqual(countsOf({ ...team, lanes: undefined }), team.counts, 'no lanes (an older ARI): its own counts')
})
