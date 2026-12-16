// The panel's data rules in Node (made-up data): the hour window, the bars' sizes at a panel width, paging, the
// sheet's words, the open list, the state boxes, a bot's hour.
import { assert, test } from 'orca/testing'
import { fakeBusy, fakeLanes, fakeSystem, fakeTeam } from './fake'
import type { Request } from './protocol'
import { ago, BAR, boxesOf, edgeAt, type Measure, busyOf, cardOf, CONNECTED_MS, installCard, focusAfter, lastHourOf, laneArgs, laneSizes, laneTop, listAfter, botStates, loadMax, resLine, resPath, resPoints, resValue, liveSince, liveWindow, nameColW, nameIn, nameRows, openAge, openGroups, openParts, openRequests, openStart, stageLine, stageSheet, barState, problemOf, rangeLabel, SPAN, storyOf, waitAt } from './view'
import { barLayout, clearLabels, foldX, homeOf, textW } from './lane-layout.js'
import { mergeParts, stripAxis } from './team-strip.js'
import { countsOf, statusBarText, summary } from './text'

const NOW = 10_000_000_000
const M = 60_000

test('live window: the last hour ARI sent; what closed before it and older dots go', () => {
  const w = liveWindow(fakeLanes(NOW), NOW)
  assert.deepEqual(w.window, { from: NOW - SPAN, to: NOW, live: true })
  assert.equal(SPAN, 60 * M, "the Team view's hour")
  assert.deepEqual(w.requests.map((q) => q.id), ['msg_r1', 'msg_r2', 'msg_r3', 'msg_r4', 'msg_r5', 'msg_r6'])
  assert.deepEqual(liveWindow(fakeLanes(NOW), NOW + 40 * M).requests.map((q) => q.id), ['msg_r1', 'msg_r2', 'msg_r3', 'msg_r4', 'msg_r6'], 'msg_r5 closed 31m before NOW')
  assert.deepEqual(w.dots.map((d) => d.id), ['d1', 'd2', 'd3'])
  assert.equal(liveWindow(fakeLanes(NOW), NOW + 60 * M).dots.length, 0)
})

test('the bars\' sizes follow the panel\'s width: a box 120 px at most at 320, 170 (the Team view\'s) from ~453; drift 30 to 60', () => {
  assert.deepEqual(laneSizes(320), { maxW: 120, drift: 30 })
  assert.deepEqual(laneSizes(453), { maxW: 170, drift: 42 })
  assert.deepEqual(laneSizes(790), { maxW: 170, drift: 60 })
  assert.deepEqual(laneSizes(240), { maxW: 96, drift: 30 }, 'never under 96 and 30')
  assert.deepEqual(laneSizes(2000), { maxW: 170, drift: 60 }, 'never past the Team view\'s')
})

test('the name column is the longest name and its dot (56–110 px), whatever the panel\'s width', () => {
  assert.equal(nameColW(['Lead', 'QA']), 56)
  assert.equal(nameColW(['Lead', 'Reviewer', 'Designer']), 70)
  assert.equal(nameColW(['리뷰어']), 56)
  assert.equal(nameColW(['A very long bot name indeed']), 110)
})

test("the shared layout's arguments: the Team view's, only the sizes differ (8 px words, maxW, drift, minW)", () => {
  const web = { cw: 6.4, maxW: 170, drift: 60, minW: Math.ceil(18 + 4 * 6.4), keep: true } // web/team-view.js
  for (const W of [320, 453, 790]) {
    const a = laneArgs(W)
    assert.deepEqual(Object.keys(a).sort(), [...Object.keys(web), 'measure', 'moreGap'].sort())
    assert.deepEqual([a.cw, a.minW, a.keep, a.maxW, a.drift, a.moreGap, a.measure], [4.5, 38, true, laneSizes(W).maxW, laneSizes(W).drift, 4, undefined])
  }
  // at 790 with the Team view's font the plugin lays out exactly what the Team view would
  const L = fakeBusy(NOW)
  const fx = foldX(L.requests.flatMap((q) => [q.at, q.end ?? q.at]), { from: NOW - SPAN, to: NOW, left: 2, right: 700 })
  const o = { x: fx.x, left: 2, right: 700 }
  assert.deepEqual(barLayout(L.requests, { ...o, ...laneArgs(790), cw: 6.4, minW: web.minW, moreGap: 3 }), barLayout(L.requests, { ...o, ...web }))
})

test('boxes from the shared layout at 320: open or closed, as wide as their words (120 px at most); the text is the work\'s name', () => {
  const w = liveWindow(fakeLanes(NOW), NOW)
  const fx = foldX(w.requests.flatMap((q) => [q.at, q.end ?? q.at]), { from: NOW - SPAN, to: NOW, left: 2, right: 226 })
  const { reqs, open } = boxesOf(w.requests, { x: fx.x, from: NOW - SPAN, to: NOW, right: 226, now: NOW, W: 320, picked: null })
  const { bars } = barLayout(reqs, { x: fx.x, left: 2, right: 226, ...laneArgs(320) })
  const r1 = bars.find((b) => b.id === 'msg_r1')!; const r4 = bars.find((b) => b.id === 'msg_r4')!; const r2 = bars.find((b) => b.id === 'msg_r2')!
  assert.deepEqual([open.has('msg_r2'), r2.text, r2.tail], [true, '? Sidebar spec', ' · 8m'], 'open: its age after its name')
  assert.deepEqual([open.has('msg_r1'), r1.row, r1.x1 - r1.x0, r1.tail], [true, 'demo Dev', 120, ''], 'a long name: 120 px, cut, its age dropped first')
  assert.match(r1.text, /^Fix the empty .*…$/)
  assert.deepEqual([r4.open, r4.text], [false, 'Sidebar spec'])
  assert.ok(r4.x1 - r4.x0 <= 120)
})

test('a busy hour at 320 px: a broadcast is a box on each row, a crowd folds into "+N", idle stretches fold to 28 px', () => {
  const L = fakeBusy(NOW)
  const fx = foldX([...L.requests.flatMap((q) => [q.at, q.end ?? q.at]), ...L.dots.map((d) => d.at)], { from: NOW - SPAN, to: NOW, left: 2, right: 226 })
  assert.ok(fx.folds.length >= 2 && fx.folds.every((f) => f.x1 - f.x0 <= 28))
  const { bars, more } = barLayout(L.requests, { x: fx.x, left: 2, right: 226, ...laneArgs(320) })
  assert.deepEqual(bars.filter((b) => L.requests.find((q) => q.id === b.id)!.work === 'msg_b1').map((b) => b.row).sort(), ['demo Designer', 'demo Dev', 'demo Planner', 'demo QA', 'demo Reviewer'])
  assert.ok(bars.every((b) => b.open || b.x1 - b.x0 <= 120))
  assert.ok(more.some((g) => g.row === 'demo Dev' && g.ids.length >= 3))
  assert.equal(bars.length + more.reduce((n, g) => n + g.ids.length, 0), L.requests.length, 'every request is a box or in "+N"')
  const st = storyOf(L.works!.msg_b1, L.rows, NOW)
  assert.deepEqual(st.steps.map((x) => `${x.fromName} → ${x.tos.map((t) => t.name).join(', ')}${x.rest}`), ['Lead → Planner, Designer, Reviewer, Dev, QA: Load · <1m'])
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

test('an open work\'s header: its latest open step\'s short stage in place of "in progress"; none known: as before', () => {
  const L = fakeLanes(NOW); const w = L.works!.msg_r4; const last = w.steps.at(-1)!
  const at = (stage: Request['stage']) => L.requests.map((q) => (q.id === last.id ? { ...q, stage } : q))
  const st = (kind: string, label: string) => ({ kind, bot: last.to, label, since: NOW, source: 'item' }) as Request['stage']
  assert.deepEqual(storyOf(w, L.rows, NOW, at(st('waiting-bot', 'waiting: merge'))).stage, { kind: 'waiting-bot', text: 'waiting: merge' })
  assert.deepEqual(storyOf(w, L.rows, NOW, at(st('likely-done', 'quiet 42m, no reply'))).stage, { kind: 'likely-done', text: 'likely done' })
  assert.equal(storyOf(w, L.rows, NOW, L.requests).stage, null)
  assert.equal(storyOf(L.works!.msg_r5, L.rows, NOW, at(st('working', 'working'))).stage, null) // a closed work: "done · 9m"
})

test('the header says the visible range: "13:52–now · live", scrolled back "13:52–14:52", the date only on another day', () => {
  const d = new Date(2026, 11, 7, 14, 52).getTime()
  assert.equal(rangeLabel(d - 60 * M, d, true, d), '13:52–now · live')
  assert.equal(rangeLabel(d - 60 * M, d, false, d + 5 * M), '13:52–14:52')
  assert.equal(rangeLabel(d - 60 * M, d, false, d + 24 * 60 * M), 'Dec 7 13:52–14:52')
})

test('an open request is a box as wide as its words: its age after them (warn from an hour), never stretched to now; too near now, it starts earlier', () => {
  const q = fakeLanes(NOW).requests.find((r) => r.id === 'msg_r1')!
  assert.deepEqual(openAge(q, NOW), { tail: ' · 12m', warn: false })
  assert.deepEqual(openAge({ ...q, at: NOW - 4 * 60 * M }, NOW), { tail: ' · 4h', warn: true }, 'the 4.png case: "· 4h" in warn')
  const x = (t: number) => (t - (NOW - SPAN)) / SPAN * 200 // 200 px an hour, now at 200
  assert.equal(openStart(NOW - 30 * M, 50, { x, from: NOW - SPAN, to: NOW, right: 200 }), NOW - 30 * M, 'room: at its send time')
  const s = openStart(NOW - 3 * M, 50, { x, from: NOW - SPAN, to: NOW, right: 200 })
  assert.ok(Math.abs(x(s) + 50 - 200) < 0.01, 'at now: it starts earlier and keeps its 50 px, ending at now')
  // a 4-hour ask in the live hour's model (sent before it) has no box here; its hour brings it
  const { reqs, open } = boxesOf([{ ...q, at: NOW - 4 * 60 * M }], { x, from: NOW - SPAN, to: NOW, right: 200, now: NOW, W: 320, picked: null })
  assert.deepEqual([reqs.length, open.size], [0, 0])
})

test('the live part from the seam: a box answered after the seam stays once ARI\'s hour slid past it (polls merged)', () => {
  const seam = NOW - SPAN
  const sent: Request = { ...fakeLanes(NOW).requests[0], id: 'msg_s1', at: seam + 2 * M, end: seam + 4 * M, reply: { from: 'demo Dev', at: seam + 4 * M } }
  const poll = (t: number, reqs: Request[]) => ({ ...fakeLanes(t), requests: reqs, dots: [] })
  let live = liveSince(null, poll(NOW, [sent]), NOW, seam)
  live = liveSince(live, poll(NOW + 30 * M, []), NOW + 30 * M, seam) // ARI's hour now starts after it was answered
  assert.deepEqual(live.requests.map((q) => q.id), ['msg_s1'], 'still drawn 30 min on')
  const m = mergeParts([live], { from: seam, to: NOW + 30 * M, live: true }, NOW + 30 * M)
  assert.deepEqual(m.requests.map((q) => [q.id, q.end]), [['msg_s1', seam + 4 * M]])
  const open = { ...sent, id: 'msg_s2', end: null, reply: undefined }
  live = liveSince(liveSince(null, poll(NOW, [open]), NOW, seam), poll(NOW + M, [{ ...open, end: NOW + M }]), NOW + M, seam)
  assert.deepEqual(live.requests.map((q) => q.end), [NOW + M], 'the newest poll wins: answered since')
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
  const old = { ...q('msg_r1'), at: NOW - 25 * 60 * M }
  assert.deepEqual([cardOf(old, w, NOW, true).state, cardOf(old, w, NOW, true).expired, cardOf(old, w, NOW, true).sent.edge], ['done', true, 'before'])
})

test('open list: only open requests, the newest first', () => {
  assert.deepEqual(openRequests(fakeTeam(NOW)).map((q) => q.id), ['msg_r3', 'msg_r2', 'msg_r1'])
})

test('open list with stages (ARI 0.33.9+): likely done folds apart; line 2 says who holds it now and where it came from', () => {
  const t = fakeTeam(NOW)
  const at = (id: string, stage: Request['stage']) => t.lanes!.requests.map((q) => (q.id === id ? { ...q, stage } : q))
  t.lanes!.requests = at('msg_r1', { kind: 'waiting-bot', bot: 'demo Reviewer', label: 'waiting: merge', since: NOW - M, source: 'chain', via: 'demo Dev', basis: 'item' })
  t.lanes!.requests = t.lanes!.requests.map((q) => (q.id === 'msg_r2' ? { ...q, stage: { kind: 'likely-done', bot: 'demo Designer', label: 'quiet 42m, no reply', since: NOW - 42 * M, source: 'session' } } : q))
  const { active, likely } = openParts(t)
  assert.deepEqual([active.map((q) => q.id), likely.map((q) => q.id)], [['msg_r3', 'msg_r1'], ['msg_r2']])
  const name = (n: string) => nameIn(t.lanes!.rows, null, n)
  assert.deepEqual(stageLine(active[1], name), { kind: 'waiting-bot', text: 'Reviewer · waiting: merge', tail: ' · via Dev' })
  assert.deepEqual(stageLine(likely[0], name), { kind: 'likely-done', text: 'Designer · quiet 42m, no reply', tail: '' })
  assert.equal(stageLine(active[0], name), null, 'an older ARI: no stage, the row reads as before')
})

test('a bar\'s screen-reader state: its stage, "likely done, no reply yet" (never "sent back"), else as before', () => {
  const q = { ...fakeTeam(NOW).lanes!.requests[0], end: null }
  assert.equal(barState({ ...q, stage: { kind: 'waiting-bot', bot: 'demo Reviewer', label: 'waiting: merge', since: NOW, source: 'chain' } }, 'to answer · 46m'), 'now at demo Reviewer · waiting: merge')
  assert.equal(barState({ ...q, stage: { kind: 'likely-done', bot: 'demo Dev', label: 'quiet 42m, no reply', since: NOW, source: 'session' } }, null), 'likely done, no reply yet')
  assert.equal(barState(q, 'working 3m'), 'working 3m', 'an older ARI: no stage')
  assert.equal(barState({ ...q, end: NOW, closeBy: 'item' }, null), 'done, closed by its item')
  assert.equal(barState({ ...q, end: NOW, reply: { from: q.to, at: NOW } }, null), `done, sent back to ${q.from}`)
})

test('sheet with a stage: "Now at …" and its evidence; likely done says why; closed by an item reads Done', () => {
  const name = (n: string) => n.replace(/^demo /, ''); const clock = (t: number) => (t === NOW - 5 * M ? '17:15' : '?')
  const q = { ...fakeTeam(NOW).lanes!.requests[0], end: null }
  assert.deepEqual(stageSheet({ ...q, stage: { kind: 'waiting-bot', bot: 'demo Reviewer', label: 'waiting: merge', since: NOW - 5 * M, source: 'chain', via: 'demo Dev', basis: 'item', item: { number: 65, title: '#65 merge', status: 'waiting' } } }, name, clock),
    { kind: 'waiting-bot', text: 'Now at Reviewer · waiting: merge', why: 'since 17:15 · Reviewer item “#65 merge” Waiting · via Dev' })
  assert.equal(stageSheet({ ...q, stage: { kind: 'likely-done', bot: 'demo Dev', label: 'quiet 42m, no reply', since: NOW - 5 * M, source: 'session' } }, name, clock)?.text, 'Likely done · no reply')
  assert.equal(stageSheet({ ...q, stage: { kind: 'done', bot: 'demo Dev', label: 'done', since: NOW, source: 'reply' } }, name, clock), null)
  const closed = { ...q, end: NOW - M, closeBy: 'item' as const, stage: { kind: 'done' as const, bot: 'demo Dev', label: 'done', since: NOW - M, source: 'item' as const, item: { number: 3, title: 'T', status: 'done' } } }
  assert.equal(stageSheet(closed, name, clock)?.why, 'Closed by its item · Dev item “T” Done')
  assert.equal(cardOf(closed, { from: NOW - 60 * M, to: NOW, live: true }, NOW, true).state, 'done')
})

test("the state boxes keep v0's words", () => {
  const team = fakeTeam(NOW)
  assert.equal(problemOf({ status: 'off', team }), null, 'off and missing: the install card')
  assert.equal(problemOf({ status: 'missing', team: null }), null)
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

// QA on #163: each point below failed before its fix.
/** fakeBusy laid out as the panel does at panel width `W` (labels as panel.ts gives them), `qa` renaming demo QA, `names` renaming works. */
function busyAt(W: number, qa?: string, names: Record<string, string> = {}) {
  const L = fakeBusy(NOW)
  for (const q of L.requests) if (names[q.work!]) q.workName = names[q.work!]
  if (qa) {
    for (const r of L.rows) if (r.name === 'demo QA') { r.name = qa; r.label = qa }
    for (const q of L.requests) { if (q.to === 'demo QA') q.to = qa; if (q.from === 'demo QA') q.from = qa }
  }
  // the panel's strip (panel.ts layout): px a ms from the view's width, now at its right end
  const nw = nameColW(nameRows(L.rows).map((r) => r.label)); const vw = W - 24 - nw; const k = (vw - 6) / SPAN
  const from = NOW - SPAN; const to = NOW; const times = L.requests.flatMap((q) => [q.at, q.end ?? q.at])
  const left = Math.max(2, vw - 4 - stripAxis(times, { from, to, k }).width)
  const fx = stripAxis(times, { from, to, k, left }); const R = left + fx.width
  const { reqs, open } = boxesOf(L.requests, { x: fx.x, from, to, right: R, now: NOW, W, picked: null })
  return { L, R, left, open, ...barLayout(reqs, { x: fx.x, left, right: R, ...laneArgs(W) }) }
}

test('Esc, ×, Enter or a click after a "+N" pick: focus goes to the "+N" the step folded back into, never the page', () => {
  const plus = { el: '+N' }; const bar = { el: 'bar' }
  const mores = new Map([['m:demo Dev:msg_c1', ['msg_c1', 'msg_c2', 'msg_c3']]])
  const kept = new Map<string, unknown>([['m:demo Dev:msg_c1', plus]]) // the pick cleared: msg_c2's bar is gone
  const home = (id: string) => homeOf(id, mores, kept as Map<string, Element>) as unknown
  assert.equal(focusAfter(home, 'msg_c2', null, false), plus, 'Esc or ×: the sheet\'s request, now in "+N"')
  assert.equal(focusAfter(home, null, 'msg_c2', true), plus, 'Enter or a click on the focused bar, which went')
  kept.set('b:msg_c2', bar)
  assert.equal(focusAfter(home, 'msg_c2', null, false), bar, 'still a bar: the bar')
  assert.equal(focusAfter(home, null, 'msg_c2', false), undefined, 'the focused bar stayed: focus stays')
})

test('every closed box wide enough for words shows them, at 320, 453 and 790 (no box left a dot under "waiting on …")', () => {
  for (const W of [320, 453, 790]) {
    const { bars } = busyAt(W)
    for (const b of bars.filter((x) => !x.open)) assert.ok(b.text || b.x1 - b.x0 < 18 + 4 * 4.5, `${W}: ${b.id} is ${b.x1 - b.x0} px with no words`)
  }
  // "waiting on …" over the lower lane never crosses the upper lane's words, which clearLabels would drop
  const c = 100; const { text } = waitAt(c)
  const upper = { x0: 0, x1: 100, y0: laneTop(c, 0), y1: laneTop(c, 0) + BAR }
  assert.deepEqual(clearLabels([{ x0: 0, x1: 100, y0: text - 10, y1: text + 2, win: true }, upper]), [true, true])
  assert.ok(waitAt(c).line < laneTop(c, 1) + BAR, 'its hairline inside the lower lane')
})

test('a long bot name at 320: the name column is wider, and open work still says its name (cut with …)', () => {
  const { bars, open } = busyAt(320, 'Release-Coordinator')
  for (const b of bars.filter((x) => open.has(x.id))) assert.ok(b.text.length >= 2 && b.place !== 'dot', `${b.id}: ${JSON.stringify(b.text)}`)
  for (const W of [320, 453, 790]) { const a = busyAt(W); for (const b of a.bars.filter((x) => a.open.has(x.id))) assert.ok(b.text, `${W}: ${b.id}`) }
})

test('a "+N" list stays open when the lanes are drawn at another size: it follows its requests to the "+N" holding them', () => {
  const at320 = busyAt(320).more.find((g) => g.row === 'demo Dev')!; const k = `m:${at320.row}:${at320.ids[0]}`
  for (const W of [453, 600, 790]) {
    const mores = new Map(busyAt(W).more.map((g) => [`m:${g.row}:${g.ids[0]}`, g.ids]))
    const now = listAfter(k, at320.ids, mores)
    assert.ok(now && mores.get(now)!.some((id) => at320.ids.includes(id)), `${W}: ${now}`)
  }
  assert.equal(listAfter('m:x:gone', ['gone'], new Map([['m:y:a', ['a']]])), null, 'none holds them: the list closes')
})

test('an open box near now stays inside the panel at its full width (it starts earlier), never squeezed to a sliver', () => {
  for (const [W, qa] of [[320], [453], [790], [320, 'Release-Coordinator']] as [number, string?][]) {
    const { bars, R, open } = busyAt(W, qa)
    const mine = bars.filter((x) => open.has(x.id))
    assert.ok(mine.length >= 1, `${W}: open work is a box (or in a "+N", like any box)`)
    for (const b of mine) assert.ok(b.x1 <= R + 0.01 && b.x1 - b.x0 >= 36, `${W}: ${b.id} ${b.x0}–${b.x1} (edge ${R})`)
  }
})

test('at every panel width (300–800 px), an hour or two scrolled back, estimated or measured: no box over another, a "+N" 4 px from a box, none past now, every open box whole', () => {
  // QA's crowd on top of the busy hour (two "+N" rows more, a superseded ask), and the hours before as the worker sends them
  // (each one's "? Two columns or one?" still open: 1 h old, next to the live hour's open question on its row)
  const live = fakeBusy(NOW); const at = (m: number) => NOW - m * M
  const add = (id: string, from: string, to: string, ago: number, closed: number): Request => ({ ...live.requests[0], id, from, to, at: at(ago), end: at(closed), label: `${from.slice(5)}: Fake task ${id}`, work: id, workName: undefined, step: undefined, reply: { from: to, at: at(closed) } })
  live.requests = [...live.requests, add('c1', 'demo Designer', 'demo QA', 14, 13.6), add('c2', 'demo Reviewer', 'demo QA', 13.4, 13.1), add('c3', 'demo Designer', 'demo QA', 12.9, 12.6),
    add('c4', 'demo Planner', 'demo QA', 12.5, 12.2), add('c5', 'demo Designer', 'demo QA', 12, 11.7), add('e1', 'demo Designer', 'demo Lead', 9, 8.7), add('e2', 'demo Reviewer', 'demo Lead', 8.8, 8.4),
    add('e3', 'demo Dev', 'demo Lead', 8.6, 8.1), add('e4', 'demo Designer', 'demo Lead', 8.4, 8), { ...add('s1', 'demo Lead', 'demo Designer', 4, 3), closeBy: 'superseded', reply: undefined }]
  const lw = liveWindow(live, NOW); const nw = nameColW(nameRows(lw.rows).map((r) => r.label))
  // the panel measures a box's words (canvas); here a fixed table stands in for it: narrow and wide letters, open ones bolder
  const per = (c: string) => (/[il.·:#' ]/.test(c) ? 2.4 : /[mwMW?]/.test(c) ? 6.6 : /[A-Z0-9]/.test(c) ? 5.1 : 4.3)
  const table: Measure = (s, q) => [...s].reduce((n, c) => n + per(c), 0) * (q.win ? 1.08 : 1)
  for (const [measure, hours] of [undefined, table].flatMap((f) => [0, 1, 2].map((h) => [f, h] as const))) {
    const past = [...Array(hours)].map((_, i) => { const to = NOW - (hours - i) * SPAN; return { ...fakeLanes(NOW, to), window: { from: to - SPAN, to, live: false } } })
    const m = mergeParts([...past, lw], { from: NOW - (hours + 1) * SPAN, to: NOW, live: true }, NOW)
    const { from, to } = m.window; const times = m.requests.flatMap((q) => [q.at, q.end ?? q.at])
    for (let W = 300; W <= 800; W++) { // 320, 453 and 790 among them
      const vw = W - 24 - nw; const k = (vw - 6) / SPAN // the panel's layout()
      const left = Math.max(2, vw - 4 - stripAxis(times, { from, to, k }).width); const fx = stripAxis(times, { from, to, k, left }); const R = left + fx.width
      const { reqs, open } = boxesOf(m.requests, { x: fx.x, from, to, right: R, now: NOW, W, picked: null, measure })
      const { bars, more } = barLayout(reqs, { x: fx.x, left, right: R, ...laneArgs(W, measure) })
      const at = `${W} px, ${hours} h back${measure ? ', measured' : ''}`
      for (const g of more) {
        assert.ok(g.x0 >= left - 0.01 && g.x1 <= R + 0.01, `${at}: +${g.ids.length} ${g.x0}–${g.x1} past ${left}–${R}`)
        for (const b of bars) assert.ok(b.row !== g.row || b.lane !== g.lane || b.x1 + 4 <= g.x0 + 0.01 || g.x1 + 4 <= b.x0 + 0.01, `${at}: +${g.ids.length} (${g.row}) ${g.x0}–${g.x1} within 4 px of ${b.id} ${JSON.stringify(b.text)} ${b.x0}–${b.x1}`)
      }
      for (const [i, b] of bars.entries()) for (const o of bars.slice(i + 1)) assert.ok(b.row !== o.row || b.lane !== o.lane || b.x1 <= o.x0 + 0.01 || o.x1 <= b.x0 + 0.01, `${at}: ${b.id} over ${o.id}`)
      for (const id of open.keys()) {
        const b = bars.find((x) => x.id === id); const q = reqs.find((x) => x.id === id)!
        assert.ok(b, `${at}: open ${id} folded into a "+N"`); if (!b) continue
        assert.ok(b.x1 - b.x0 >= Math.min(laneSizes(W).maxW, 18 + textW(q.label + q.tail, 4.5, measure && ((t) => measure(t, q)))) - 0.5, `${at}: open ${id} squeezed to ${b.x1 - b.x0} px`)
      }
    }
  }
})

test('a box cut short keeps its words cut with "…", never only its dot', () => {
  const { bars } = busyAt(320, undefined, { msg_e1: 'Sidebar 60 min spec', msg_e5: 'Axis labels on the strip', msg_l1: 'Version label in the update window' }) // longer than the cover's names
  const text = (id: string) => bars.find((b) => b.id === id)?.text
  assert.match(text('msg_e2') ?? '', /^\? Sidebar.*…$/, "Planner's question to Designer, cut, its age dropped")
  assert.match(text('msg_e5') ?? '', /^Axis.*…$/, "Reviewer's Axis labels to Dev")
  assert.match(text('msg_l1') ?? '', /^\? Version .*…$/, 'an open box too: the age goes before the name')
  for (const b of bars) assert.ok(!b.text.includes('…') || b.text.length >= 3, `${b.id}: ${JSON.stringify(b.text)}`)
  for (const W of [320, 453, 790]) for (const b of busyAt(W).bars.filter((x) => !x.open)) assert.ok(b.text, `${W}: ${b.id} has words`)
})

test('the cover (fakeBusy at 320): both open requests are boxes with their age, every box reads whole but "Axis…" (beside open UI)', () => {
  const { bars } = busyAt(320)
  for (const b of bars) assert.ok(b.text && (!b.text.includes('…') || b.text === 'Axis…'), `${b.id}: ${JSON.stringify(b.text)}`)
  const t = (id: string) => { const b = bars.find((x) => x.id === id)!; return b.text + b.tail }
  assert.deepEqual([t('msg_l1'), t('msg_l2')], ['? Version label · 4m', 'UI · 3m'], 'open work wins: never folded into "+N"')
})

// ---- the "Install ARI" card: the Designer's five states ----
const B = (c: ReturnType<typeof installCard>) => c && { kind: c.kind, title: c.title, button: c.button, commands: c.commands }

test('install card, not running: "Install ARI" and the two commands it would run; faint last data; one command when ari is there', () => {
  const team = fakeTeam(NOW)
  const c = installCard({ status: 'off', team, install: { phase: 'idle', ari: false } }, team.at + 5 * M)!
  assert.deepEqual(B(c), { kind: 'idle', title: "Agent Run Inspector isn't running", button: { text: 'Install ARI', act: 'start', quiet: false },
    commands: ['npm i -g --ignore-scripts agent-run-inspector@0.33.15', 'ari service install --no-open --no-dock'] })
  assert.equal(c.body, 'Install it here, or run these yourself.')
  assert.equal(c.faint, 'Last data 5m ago')
  assert.equal(c.tone, 'neutral')
  // what stays outside Orca and how to remove it, on every card before a press
  for (const w of ['remove this plugin', 'io.github.th-yong.agent-run-inspector.plist', '.login.plist', 'LaunchAgents', '~/Applications/Agent Run Inspector.app',
    '~/.config/agent-run-inspector/service.json', '~/Library/Logs/agent-run-inspector.log', 'ari service uninstall', 'npm uninstall -g agent-run-inspector']) assert.ok([c.note!.lead, ...c.note!.paths, ...c.note!.remove].join(' ').includes(w), w)
  assert.deepEqual(installCard({ status: 'off', team: null, install: { phase: 'idle', ari: true } })!.commands, ['ari service install --no-open --no-dock'])
  assert.equal(installCard({ status: 'missing', team: null })!.title, "Agent Run Inspector isn't installed", 'no service file: the same card')
  for (const status of ['ok', 'signin', 'update', 'loading'] as const) assert.equal(installCard({ status, team }), null, status)
})

test('install card, installing: the step of the two, its half of the bar, 4 output lines, the button locked', () => {
  const one = installCard({ status: 'off', team: null, install: { phase: 'running', ari: false, step: 1, steps: 2, tail: ['a', 'b'] } })!
  assert.deepEqual([one.kind, one.stepOf, one.label, one.progress, one.tail], ['running', '1/2', 'npm i -g --ignore-scripts agent-run-inspector@0.33.15', { from: 0, to: 50 }, ['a', 'b']])
  assert.deepEqual(one.button, { text: 'Installing…', act: null, quiet: false })
  assert.equal(one.commands, undefined, 'no Copy mid-run')
  const two = installCard({ status: 'off', team: null, install: { phase: 'running', ari: false, step: 2, steps: 2, tail: [] } })!
  assert.deepEqual([two.stepOf, two.label, two.progress], ['2/2', 'ari service install --no-open --no-dock', { from: 50, to: 100 }])
  const only = installCard({ status: 'off', team: null, install: { phase: 'running', ari: true, step: 1, steps: 1, tail: [] } })!
  assert.deepEqual([only.stepOf, only.label, only.progress], ['1/1', 'ari service install --no-open --no-dock', { from: 0, to: 100 }])
  assert.equal(installCard({ status: 'ok', team: null, install: { phase: 'running', ari: true, step: 1, steps: 1 } })?.kind, 'running', 'ARI answering mid-run: the run still shows')
})

test('install card, failed: the cause in a line, the output, "Try again" and Copy; a permission error puts Copy first, "Try again" quiet', () => {
  const failed = (cause: string, step = 1, steps = 2) => installCard({ status: 'off', team: null, install: { phase: 'failed', ari: steps === 1, step, steps, tail: ['x'], cause: cause as never } })!
  const p = failed('permission')
  assert.ok(p.note?.remove.includes('ari service uninstall'), 'a failed card says it too')
  assert.deepEqual([p.kind, p.tone, p.title, p.body, p.copyFirst, p.button], ['failed', 'warning', '⚠ Install failed at step 1/2',
    'No permission for global npm installs. Run the commands in your terminal.', true, { text: 'Try again', act: 'start', quiet: true }])
  assert.deepEqual(p.commands, ['npm i -g --ignore-scripts agent-run-inspector@0.33.15', 'ari service install --no-open --no-dock'])
  assert.deepEqual(p.tail, ['x'])
  const n = failed('network')
  assert.deepEqual([n.body, n.copyFirst, n.button?.quiet], ["Couldn't reach the npm registry.", false, false])
  assert.equal(failed('timeout').body, 'Step 1 took more than 3 min.')
  assert.equal(failed('timeout', 2).body, 'Step 2 took more than 1 min.')
  assert.equal(failed('timeout', 1, 1).body, 'Step 1 took more than 1 min.', 'ari there: its one step is the service')
  assert.deepEqual([failed('service', 2).title, failed('service', 2).body], ['⚠ Install failed at step 2/2', 'ari service install failed.'])
  assert.equal(failed('noanswer', 2).body, "Installed, but Agent Run Inspector didn't answer within 30 s.")
  assert.equal(installCard({ status: 'ok', team: null, install: { phase: 'failed', ari: true, step: 1, steps: 1, cause: 'service' } }), null, 'ARI answers after all: no card')
})

test('install card, node/npm missing: neutral, no Install button, the commands with Copy and "Check again"', () => {
  const c = installCard({ status: 'missing', team: null, install: { phase: 'nonode', ari: false } })!
  assert.ok(c.note?.remove.includes('ari service uninstall'), 'and the no-Node card')
  assert.deepEqual([c.kind, c.tone, c.title, c.body, c.button, c.check], ['nonode', 'neutral', "Node.js and npm weren't found",
    'Install Node.js 18+ (nodejs.org, nvm or Homebrew), then run:', undefined, true])
  assert.deepEqual(c.commands, ['npm i -g --ignore-scripts agent-run-inspector@0.33.15', 'ari service install --no-open --no-dock'])
})

test('install card, done: "Connected to Agent Run Inspector" for 1.5 s, then none (the team draws)', () => {
  const s = { status: 'ok' as const, team: null, install: { phase: 'done' as const, ari: true, at: NOW } }
  assert.deepEqual([installCard(s, NOW + 100)?.kind, installCard(s, NOW + 100)?.title], ['done', 'Connected to Agent Run Inspector'])
  assert.equal(CONNECTED_MS, 1_500)
  assert.equal(installCard(s, NOW + CONNECTED_MS), null)
})

test('the left end\'s words: whole or hidden; a focused Retry stays whole, pinned at the view\'s left edge', () => {
  const L = 2; const tw = 90 // "Couldn't load ·" at 6.2 px; Retry after it at L + 4 + tw + 4 = 100
  assert.deepEqual(edgeAt(L, 0, tw, true, false), { text: 6, retry: 100 }, 'in view: both')
  assert.deepEqual(edgeAt(L, 40, tw, true, false), { text: null, retry: null }, 'scrolled 40 px, no focus: both go (no "\'t load ·")')
  assert.deepEqual(edgeAt(L, 40, tw, true, true), { text: null, retry: 100 }, 'focused: Retry alone, where it was')
  for (let sl = 0; sl <= 210; sl += 3) { const e = edgeAt(L, sl, tw, true, true); assert.ok(e.retry! >= sl + 4 - 0.01 || e.text != null, `${sl}: Retry ${e.retry} cut`); assert.ok(e.text == null || e.text >= sl - 0.5, `${sl}: words cut`) }
  assert.deepEqual(edgeAt(L, 7, 30, false, false), { text: null, retry: null }, '"Start" cut: hidden')
})

test('the resource line: Home\'s words ("23%", "8.2", "—" with no reading); LOAD warns from 20', () => {
  const s = fakeSystem(NOW)
  assert.deepEqual(resLine({ ...s, cpu: 0.234, mem: { ...s.mem, used: 0.61 }, load: [8.24, 7, 6] }), { cpu: '23%', mem: '61%', load: '8.2', warn: false })
  assert.equal(resLine({ ...s, load: [19.96, 7, 6] }).warn, false, 'the number says 20.0, but the load is under 20')
  assert.equal(resLine({ ...s, load: [20, 7, 6] }).warn, true)
  assert.deepEqual(resLine({ ...s, cpu: null, mem: { ...s.mem, used: null } }).cpu, '—')
  assert.equal(resValue('load', 9.06), '9.1'); assert.equal(resValue('mem', 0.62), '62%')
})

test('the graphs: the last 15 min to the newest sample, LOAD scaled so its 20 line stays in the plot', () => {
  const s = fakeSystem(NOW)
  assert.equal(loadMax(s), 25, 'a calm 12-core machine: 25')
  assert.equal(loadMax({ ...s, cores: 32 }), 32, 'more cores than that: the cores, as Home')
  assert.ok(loadMax(fakeSystem(NOW, true)) > 24)
  const old = { ...s, history: [{ t: NOW - 16 * M, cpu: 0.5, mem: 0.5, load: 1 }, ...s.history] }
  assert.equal(resPoints(old, 'cpu').length, 60, 'older than 15 min: left out')
  assert.equal(resPoints({ ...s, history: s.history.map((h) => ({ ...h, mem: null })) }, 'mem').length, 0, 'no memory reading: no point')
  const d = resPath([[NOW - 15 * M, 0], [NOW, 1]], NOW, 28, 12)
  assert.equal(d, 'M0.0 11.0 L28.0 1.0')
  assert.equal(resPath([[NOW, 0.5]], NOW, 28, 12, true), 'M28.0 6.0 L28.0 12 L28.0 12 Z')
  assert.equal(resPath([], NOW, 28, 12), '', 'no samples yet: nothing drawn')
})

test('the sheet\'s bots: working only while the agent runs, waiting on whom, the rest idle', () => {
  const t = fakeTeam(NOW)
  const one = { ...t, bots: t.bots.filter((b) => b.team === 'demo') }
  const { groups, counts } = botStates(one)
  assert.deepEqual(counts, { working: 1, waiting: 1, idle: 4 })
  assert.equal(groups.length, 1); assert.equal(groups[0].team, null, 'one team: no header')
  assert.deepEqual(groups[0].bots.map((b) => [b.label, b.state, b.text]), [['Reviewer', 'waiting', 'waiting on Dev'], ['Dev', 'working', 'Bash'], ['Planner', 'idle', 'idle'],
    ['Designer', 'idle', 'idle'], ['Lead', 'idle', 'idle'], ['QA', 'idle', 'idle']])
  const two = botStates(t)
  assert.deepEqual(two.counts, { working: 1, waiting: 2, idle: 5 }, '"To answer" (lineKind working) is not running: idle')
  assert.deepEqual(two.groups.map((g) => [g.team, g.bots.length]), [['demo', 6], ['arena', 2]], 'two teams: a header each')
  assert.deepEqual(two.groups[1].bots.map((b) => [b.label, b.text]), [['Lead', 'waiting on QA'], ['QA', 'idle']], 'short within their team')
})
