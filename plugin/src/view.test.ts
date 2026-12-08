// The panel's data rules in Node (made-up data): the hour window, the bars' sizes at a panel width, paging, the
// sheet's words, the open list, the state boxes, a bot's hour.
import { assert, test } from 'orca/testing'
import { fakeBusy, fakeLanes, fakeTeam } from './fake'
import { ago, BAR, busyOf, cardOf, CONNECTED_MS, installCard, focusAfter, OPEN_W, lastHourOf, laneArgs, laneSizes, laneTop, listAfter, liveWindow, nameColW, nameIn, nameRows, openGroups, openRequests, openTail, pageTo, problemOf, retryShown, SPAN, storyOf, waitAt, windowLabel } from './view'
import { barLayout, clearLabels, cleanTitle, foldX, homeOf } from './lane-layout.js'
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
    assert.deepEqual(Object.keys(a).sort(), [...Object.keys(web), 'openW'].sort())
    assert.deepEqual([a.cw, a.minW, a.openW, a.keep, a.maxW, a.drift], [4.5, 36, 10, true, laneSizes(W).maxW, laneSizes(W).drift])
  }
  // at 790 with the Team view's font the plugin lays out exactly what the Team view would
  const L = fakeBusy(NOW)
  const fx = foldX(L.requests.flatMap((q) => [q.at, q.end ?? q.at]), { from: NOW - SPAN, to: NOW, left: 2, right: 700 })
  const o = { x: fx.x, left: 2, right: 700 }
  assert.deepEqual(barLayout(L.requests, { ...o, ...laneArgs(790), cw: 6.4, minW: web.minW, openW: 3 }), barLayout(L.requests, { ...o, ...web }))
})

test('bars from the shared layout at 320: open ones run to now, a closed one is as wide as its words (120 px at most); the text is the work\'s name', () => {
  const w = liveWindow(fakeLanes(NOW), NOW)
  const fx = foldX(w.requests.flatMap((q) => [q.at, q.end ?? q.at]), { from: NOW - SPAN, to: NOW, left: 2, right: 226 })
  const { bars } = barLayout(w.requests, { x: fx.x, left: 2, right: 226, ...laneArgs(320) })
  const r1 = bars.find((b) => b.id === 'msg_r1')!; const r4 = bars.find((b) => b.id === 'msg_r4')!; const r2 = bars.find((b) => b.id === 'msg_r2')!
  assert.deepEqual([r1.open, r1.x1, r1.row], [true, 226, 'demo Dev'])
  assert.deepEqual([r4.open, r4.text], [false, 'Sidebar spec'])
  assert.ok(r4.x1 - r4.x0 <= 120)
  assert.equal(r2.text.startsWith('? Sidebar spec') || r2.place !== 'in', true, 'a step of the same work reads the same')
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

test('paging: an hour a turn; a turn that would still overlap the live window is live; Now is live', () => {
  assert.equal(pageTo(NOW, 1, NOW), NOW - SPAN)
  assert.equal(pageTo(NOW - SPAN, 1, NOW), NOW - 2 * SPAN)
  assert.equal(pageTo(NOW - SPAN, -1, NOW), Infinity)
  assert.equal(pageTo(NOW - 3 * SPAN, -1, NOW), NOW - 2 * SPAN)
  assert.equal(pageTo(NOW - 3 * SPAN, 0, NOW), Infinity)
  const d = new Date(2026, 11, 7, 16, 15).getTime()
  assert.equal(windowLabel({ from: d - SPAN, to: d, live: false }), '15:15–16:15 · past')
  assert.equal(windowLabel({ from: d - SPAN, to: d, live: true }), 'Last 60 min · live')
})

test("a past window that couldn't load says so and offers Retry; a read one, or live, doesn't", () => {
  const d = new Date(2026, 11, 7, 16, 15).getTime()
  const w = { from: d - SPAN, to: d, live: false }
  assert.equal(windowLabel(w, true), "15:15–16:15 ·\u00a0couldn't\u00a0load", 'wrapped, "· couldn\'t load" goes to line 2 whole')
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
  const nw = nameColW(nameRows(L.rows).map((r) => r.label)); const R = W - 24 - nw - 4
  const fx = foldX(L.requests.flatMap((q) => [q.at, q.end ?? q.at]), { from: NOW - SPAN, to: NOW, left: 2, right: R })
  const reqs = L.requests.map((q) => {
    const n = q.workName ? `${q.kind === 'question' ? '? ' : ''}${cleanTitle(q.workName)}` : q.label
    return { ...q, label: q.end == null ? `${n} · ${ago(NOW - q.at)}` : n, tail: q.end != null && q.end - q.at >= M ? ` · ${ago(q.end - q.at)}` : '' }
  })
  return { L, R, ...barLayout(reqs, { x: fx.x, left: 2, right: R, ...laneArgs(W) }) }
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
  const { bars } = busyAt(320, 'Release-Coordinator')
  for (const b of bars.filter((x) => x.open)) assert.ok(b.text.length >= 2 && b.place !== 'dot', `${b.id}: ${JSON.stringify(b.text)}`)
  for (const W of [320, 453, 790]) for (const b of busyAt(W).bars.filter((x) => x.open)) assert.ok(b.text, `${W}: ${b.id}`)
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

test('an open bar at now stays inside the panel: at least its dot and 4 px wide, ending at the edge (its dot too)', () => {
  for (const [W, qa] of [[320], [453], [790], [320, 'Release-Coordinator']] as [number, string?][]) {
    const { bars, R } = busyAt(W, qa)
    for (const b of bars.filter((x) => x.open)) {
      assert.ok(b.x1 <= R + 0.01 && b.x1 - b.x0 >= OPEN_W - 0.01, `${W}: ${b.id} ${b.x0}–${b.x1} (edge ${R})`)
      assert.ok(b.x0 + 6 + 2.6 <= R, `${W}: ${b.id}'s dot`)
    }
  }
})

test('a closed box cut short keeps its words cut with "…" ("? Si…", "#15…"), never only its dot', () => {
  const { bars } = busyAt(320, undefined, { msg_e1: 'Sidebar 60 min spec', msg_l3: '#157 new head 6ce00d9' }) // longer than the cover's names
  const text = (id: string) => bars.find((b) => b.id === id)?.text
  assert.equal(text('msg_e2'), '? Si…', "Planner's question to Designer, cut before its first word ends")
  assert.match(text('msg_l3') ?? '', /^#15.*…$/, "Dev's #157 to Reviewer at now")
  for (const W of [320, 453, 790]) for (const b of busyAt(W).bars.filter((x) => !x.open)) assert.ok(b.text, `${W}: ${b.id} has words`)
})

test('the cover (fakeBusy at 320): every box reads whole but "Axis labe…" (one letter, beside "UI · 3m")', () => {
  for (const b of busyAt(320).bars) assert.ok(b.text && (!b.text.includes('…') || b.text === 'Axis labe…'), `${b.id}: ${JSON.stringify(b.text)}`)
  assert.equal(busyAt(320).bars.find((b) => b.id === 'msg_l2')?.text, 'UI · 3m')
})

// ---- the "Install ARI" card: the Designer's five states ----
const B = (c: ReturnType<typeof installCard>) => c && { kind: c.kind, title: c.title, button: c.button, commands: c.commands }

test('install card, not running: "Install ARI" and the two commands it would run; faint last data; one command when ari is there', () => {
  const team = fakeTeam(NOW)
  const c = installCard({ status: 'off', team, install: { phase: 'idle', ari: false } }, team.at + 5 * M)!
  assert.deepEqual(B(c), { kind: 'idle', title: "Agent Run Inspector isn't running", button: { text: 'Install ARI', act: 'start', quiet: false },
    commands: ['npm i -g agent-run-inspector', 'ari service install --no-open'] })
  assert.equal(c.body, 'Install it here, or run these yourself.')
  assert.equal(c.faint, 'Last data 5m ago')
  assert.equal(c.tone, 'neutral')
  assert.deepEqual(installCard({ status: 'off', team: null, install: { phase: 'idle', ari: true } })!.commands, ['ari service install --no-open'])
  assert.equal(installCard({ status: 'missing', team: null })!.title, "Agent Run Inspector isn't installed", 'no service file: the same card')
  for (const status of ['ok', 'signin', 'update', 'loading'] as const) assert.equal(installCard({ status, team }), null, status)
})

test('install card, installing: the step of the two, its half of the bar, 4 output lines, the button locked', () => {
  const one = installCard({ status: 'off', team: null, install: { phase: 'running', ari: false, step: 1, steps: 2, tail: ['a', 'b'] } })!
  assert.deepEqual([one.kind, one.stepOf, one.label, one.progress, one.tail], ['running', '1/2', 'npm i -g agent-run-inspector', { from: 0, to: 50 }, ['a', 'b']])
  assert.deepEqual(one.button, { text: 'Installing…', act: null, quiet: false })
  assert.equal(one.commands, undefined, 'no Copy mid-run')
  const two = installCard({ status: 'off', team: null, install: { phase: 'running', ari: false, step: 2, steps: 2, tail: [] } })!
  assert.deepEqual([two.stepOf, two.label, two.progress], ['2/2', 'ari service install', { from: 50, to: 100 }])
  const only = installCard({ status: 'off', team: null, install: { phase: 'running', ari: true, step: 1, steps: 1, tail: [] } })!
  assert.deepEqual([only.stepOf, only.label, only.progress], ['1/1', 'ari service install', { from: 0, to: 100 }])
  assert.equal(installCard({ status: 'ok', team: null, install: { phase: 'running', ari: true, step: 1, steps: 1 } })?.kind, 'running', 'ARI answering mid-run: the run still shows')
})

test('install card, failed: the cause in a line, the output, "Try again" and Copy; a permission error puts Copy first, "Try again" quiet', () => {
  const failed = (cause: string, step = 1, steps = 2) => installCard({ status: 'off', team: null, install: { phase: 'failed', ari: steps === 1, step, steps, tail: ['x'], cause: cause as never } })!
  const p = failed('permission')
  assert.deepEqual([p.kind, p.tone, p.title, p.body, p.copyFirst, p.button], ['failed', 'warning', '⚠ Install failed at step 1/2',
    'No permission for global npm installs. Run the commands in your terminal.', true, { text: 'Try again', act: 'start', quiet: true }])
  assert.deepEqual(p.commands, ['npm i -g agent-run-inspector', 'ari service install --no-open'])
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
  assert.deepEqual([c.kind, c.tone, c.title, c.body, c.button, c.check], ['nonode', 'neutral', "Node.js and npm weren't found",
    'Install Node.js 18+ (nodejs.org, nvm or Homebrew), then run:', undefined, true])
  assert.deepEqual(c.commands, ['npm i -g agent-run-inspector', 'ari service install --no-open'])
})

test('install card, done: "Connected to Agent Run Inspector" for 1.5 s, then none (the team draws)', () => {
  const s = { status: 'ok' as const, team: null, install: { phase: 'done' as const, ari: true, at: NOW } }
  assert.deepEqual([installCard(s, NOW + 100)?.kind, installCard(s, NOW + 100)?.title], ['done', 'Connected to Agent Run Inspector'])
  assert.equal(CONNECTED_MS, 1_500)
  assert.equal(installCard(s, NOW + CONNECTED_MS), null)
})
