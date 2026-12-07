// The panel's data rules in Node (made-up data): the 15-minute window, paging, the sheet's words, the open list,
// the state boxes, a bot's hour.
import { assert, test } from 'orca/testing'
import { fakeBusy, fakeLanes, fakeTeam } from './fake'
import { ago, busyOf, cardOf, lastHourOf, liveWindow, nameIn, nameRows, openGroups, openRequests, openTail, pageTo, problemOf, retryShown, SPAN, storyOf, windowLabel } from './view'
import { barLayout, foldX, timeX } from './lane-layout.js'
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

test('bars from the shared layout: open ones run to now, a closed one is as wide as its words (96 px at most); the text is the work\'s name', () => {
  const w = liveWindow(fakeLanes(NOW), NOW)
  const X = timeX(NOW, 0, 240, SPAN)
  const { bars } = barLayout(w.requests, { x: X, left: 0, right: 240, cw: 6.2, leftMax: 150, maxW: 96, drift: 30, minW: 30 })
  const r1 = bars.find((b) => b.id === 'msg_r1')!; const r4 = bars.find((b) => b.id === 'msg_r4')!; const r2 = bars.find((b) => b.id === 'msg_r2')!
  assert.deepEqual([r1.open, r1.x1, r1.row], [true, 240, 'demo Dev'])
  assert.deepEqual([r4.open, r4.x0, r4.x1 - r4.x0, r4.text], [false, 16, 92.40000000000002, 'Sidebar spec'])
  assert.equal(r2.text, '? Sidebar spec', 'a step of the same work reads the same')
})

test('a busy quarter hour at 320 px: a broadcast is a box on each row, a crowd folds into "+N", an idle stretch folds to 28 px', () => {
  const L = fakeBusy(NOW)
  const fx = foldX([...L.requests.flatMap((q) => [q.at, q.end ?? q.at]), ...L.dots.map((d) => d.at)], { from: NOW - SPAN, to: NOW, left: 0, right: 230 })
  assert.deepEqual(fx.folds.map((f) => [Math.round(f.idle / M), f.x1 - f.x0]), [[8, 28]])
  const { bars, more } = barLayout(L.requests, { x: fx.x, left: 0, right: 230, cw: 6.2, maxW: 96, drift: 30, minW: 30 })
  assert.deepEqual(bars.filter((b) => L.requests.find((q) => q.id === b.id)!.work === 'msg_b1').map((b) => b.row).sort(), ['demo Designer', 'demo Dev', 'demo Planner', 'demo QA', 'demo Reviewer'])
  assert.ok(bars.every((b) => b.open || b.x1 - b.x0 <= 96))
  assert.deepEqual(more.map((g) => [g.row, g.ids.length]), [['demo Dev', 4]])
  assert.equal(bars.length + more[0].ids.length, L.requests.length, 'every request is a box or in "+N"')
  const st = storyOf(L.works!.msg_b1, L.rows, NOW)
  assert.deepEqual(st.steps.map((x) => `${x.fromName} → ${x.tos.map((t) => t.name).join(', ')}${x.rest}`), ['Lead → Planner, Designer, Reviewer, Dev, QA: 부하 기준 다시 변경: 20 · <1m'])
})

test('a picked work\'s story: its state, a line per step, how it ended; open ones say how long so far', () => {
  const L = fakeLanes(NOW)
  const s = storyOf(L.works!.msg_r4, L.rows, NOW)
  assert.equal(s.head, 'Sidebar spec · in progress')
  assert.deepEqual(s.steps.map((x) => [x.step, x.time.length, `${x.fromName} → ${x.tos.map((t) => t.name).join(', ')}${x.rest}`]), [[1, 5, 'Lead → Planner: Sidebar spec · 9m'], [2, 5, 'Planner → Designer: Which width does the panel get? · 8m']])
  assert.equal(s.end, null)
  const done = storyOf(L.works!.msg_r5, L.rows, NOW)
  assert.equal(done.head, 'Run the release checklist · done · 9m')
  assert.ok(done.end!.startsWith('✓ Back to Reviewer, done '))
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
  assert.equal(windowLabel(w, true), "16:00–16:15 ·\u00a0couldn't\u00a0load", 'wrapped, "· couldn\'t load" goes to line 2 whole')
  assert.deepEqual([retryShown(w, true), retryShown(w, false), retryShown({ ...w, live: true }, true), retryShown(null, true)], [true, false, false, false])
})

test('name column: with two teams every team has its name above it and its rows drop it ("demo Lead" under DEMO reads "Lead")', () => {
  const rows = fakeLanes(NOW).rows
  const old = rows.map((r, i) => ({ ...r, divider: i === 6, label: i < 6 ? r.name : r.label })) // ARI 0.27: the first team in full, no header
  assert.deepEqual(nameRows(old).map((r) => [r.label, r.divider]), nameRows(rows).map((r) => [r.label, r.divider]))
  const shown = nameRows(rows)
  assert.deepEqual(shown.map((r) => r.label), ['Lead', 'Planner', 'Designer', 'Reviewer', 'Dev', 'QA', 'Lead', 'QA'])
  assert.deepEqual(shown.map((r) => r.divider), [true, false, false, false, false, false, true, false])
  assert.deepEqual(shown.map((r) => r.name), rows.map((r) => r.name), 'the name stays whole (title, aria-label, the sheet)')
  const odd = nameRows([{ name: 'Solo', label: 'Solo', team: 'solo-bot', divider: false }])
  assert.deepEqual([odd[0].label, odd[0].divider], ['Solo', false], "a name that doesn't start with its team stays; one team: no header")
})

test('open list: under team headers with two teams, short names inside; a pair across teams names the other team\'s bot whole', () => {
  const team = fakeTeam(NOW)
  team.lanes!.requests.push({ ...team.lanes!.requests[2], id: 'msg_x', from: 'arena Lead', to: 'demo Dev', at: NOW - M })
  const g = openGroups(team)
  assert.deepEqual(g.map((x) => [x.team, x.rows.map((r) => `${r.from} → ${r.to}`)]), [
    ['demo', ['arena Lead → Dev', 'Planner → Designer', 'Reviewer → Dev']], ['arena', ['Lead → QA']]])
  const one = { ...team, lanes: { ...team.lanes!, rows: team.lanes!.rows.slice(0, 6) } }
  assert.deepEqual(openGroups(one).map((x) => x.team), [null], 'one team: no header')
  assert.equal(nameIn(team.lanes!.rows, null, 'demo QA'), 'QA')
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
