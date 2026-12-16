// What the panel shows, as data (pure: no DOM), so `orca plugin test` reads it in Node. src/panel.ts draws it.
import type { Install, Lanes, Request, Stage, System, Team, TeamState, Work } from './protocol'
import { ARI_VERSION, COMMANDS, commandsOf, LEAVES, MIN_ARI, STEP_MS } from './text'
import { circled, cleanTitle, textW, type BarIn } from './lane-layout.js'
import { openNow, rangeText, timeAt } from './team-strip.js'

export const SPAN = 60 * 60_000 // the sidebar's window: an hour, as ARI's Team view
export const OPEN_SHOWN = 5 // open-work rows before "Show all N"
export const MAX_DOTS = 100 // faint dots a window draws at most, the newest (the sidebar's element budget)
export const LAST_HOUR = 60 * 60_000
const PENDING_MS = 24 * 60 * 60_000 // ARI's: unanswered this long, a request is expired

/** "now", then 5m, 3h, 2d (ARI's bot-calls.js ago). */
export function ago(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60_000)
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`
}
const two = (n: number) => String(n).padStart(2, '0')
/** 16:20 */
export const hm = (t: number) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}` }

/** The live hour ARI sent, cut to `from` (the last SPAN at `now`, or the strip's seam): what ended before it goes, the
 *  newest MAX_DOTS dots stay. */
export function liveWindow(lanes: Lanes, now: number, from = now - SPAN): Lanes {
  return { ...lanes, window: { from, to: now, live: true }, requests: lanes.requests.filter((q) => q.end == null || q.end >= from),
    dots: lanes.dots.filter((d) => d.at >= from).slice(-MAX_DOTS) }
}

/** The live part once an earlier hour is in (from the seam): the polls since then merged by id, the newest winning,
 *  so a box sent after the seam stays when ARI's hour has slid past it. `prev`: the last one, or null. */
export function liveSince(prev: Lanes | null, lanes: Lanes, now: number, from: number): Lanes {
  const cur = liveWindow(lanes, now, from)
  if (!prev) return cur
  const ids = new Set(cur.requests.map((q) => q.id)); const dots = new Set(cur.dots.map((d) => d.id))
  const keep = (q: Request) => !ids.has(q.id) && q.at >= from
  return { ...cur, requests: [...prev.requests.filter(keep), ...cur.requests].sort((a, b) => a.at - b.at),
    dots: [...prev.dots.filter((d) => !dots.has(d.id) && d.at >= from), ...cur.dots].sort((a, b) => a.at - b.at).slice(-2 * MAX_DOTS),
    works: { ...prev.works, ...cur.works } }
}

/** The header's visible range (ARI's team-strip.js rangeText, short for 320 px: Designer §6): "13:52–now · live",
 *  scrolled back "13:52–14:52" (no "· past"), the date only on another day. */
export const rangeLabel = (a: number, b: number, live: boolean, now: number) => rangeText(a, b, live, now).replace(/ · past$/, '')
/** The loaded range's left end (the Team view's, short for 320 px): loading the hour before, it failed, ARI's first record. */
export const EDGE = { loading: 'Loading…', failed: "Couldn't load ·", retry: 'Retry', start: 'Start' }
/** Where the left end's words and Retry go (x, or null: not drawn), the strip scrolled to `sl`: the words (`tw` px) only
 *  while whole in view (cut, "art" read as a word); Retry after them, or, focused once they are out, pinned whole at the
 *  view's left edge (Enter still works), else gone with them. */
export function edgeAt(L: number, sl: number, tw: number, retry: boolean, focused: boolean): { text: number | null; retry: number | null } {
  const whole = L + 4 >= sl - 0.5; const rx = L + 4 + tw + 4
  return { text: whole ? L + 4 : null, retry: !retry ? null : whole ? rx : focused ? Math.max(rx, sl + 4) : null }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** The bars' sizes at panel width `W` px (the Designer's rule): a closed box at most 120 px at 320, up to the Team
 *  view's 170 (from ~453), never under 96; the push before "+N" 30 px at 320, up to the Team view's 60 (from ~640). */
export const laneSizes = (W: number) => ({ maxW: clamp(Math.round(120 * W / 320), 96, 170), drift: clamp(Math.round(30 * W / 320), 30, 60) })
/** A row's height and its two lanes of bars (px); a lane's top from the row's centre `c`. */
export const ROW = 30; export const BAR = 12; export const LANE_GAP = 4
export const laneTop = (c: number, lane: number) => c - BAR - LANE_GAP / 2 + lane * (BAR + LANE_GAP)
/** "waiting on …" over the lower lane: its hairline near the lane's foot, its words' baseline 3 px above. Their box
 *  (baseline −10 to +2) stays clear of the upper lane's words, which a crossing would drop (clearLabels). */
export const waitAt = (c: number) => { const line = c + LANE_GAP / 2 + BAR - 3; return { line, text: line - 3 } }
/** Where focus goes once the sheet closes and the lanes are drawn again: `want`'s home when asked (its bar, or the
 *  "+N" it folded back into once the pick cleared), else, when the focused bar `on` is gone, its home; never the page. */
export const focusAfter = <T>(home: (id: string) => T | undefined, want: string | null, on: string | null, gone: boolean): T | undefined =>
  want ? home(want) : on && gone ? home(on) : undefined
/** The "+N" whose list stays open once the lanes are drawn at another size: the same one, else the one now holding
 *  any of the requests it listed; null: none holds them (the list closes). */
export const listAfter = (key: string, ids: string[], mores: Map<string, string[]>): string | null =>
  mores.has(key) ? key : [...mores].find(([, m]) => m.some((id) => ids.includes(id)))?.[0] ?? null
export const BCW = 4.5 // px a character of the bars' 8 px words and "+N" (textW; the Team view's 13 px: 6.4)
/** A box's words in their font (panel.ts: canvas measureText; an open box's, `win`, at 650); without one, BCW a character. */
export type Measure = (s: string, q: { win?: boolean }) => number
/** barLayout's options at panel width `W`, past x/left/right: the Team view's (web/team-view.js), only the sizes
 *  differ (8 px words, maxW, drift and minW from them) and a "+N" keeps 4 px from a box (3 read as touching). */
export const laneArgs = (W: number, measure?: Measure) => ({ cw: BCW, ...laneSizes(W), minW: 18 + 20, keep: true, moreGap: 4, measure }) // minW: a box near now keeps 4 measured characters (~4.9 px at 8 px; 4 × BCW cut "#157")

/** Where an open box `w` px wide starts on the axis `x`: its send time, or earlier when that would run past `right`
 *  (now), so it keeps its width (ARI's team-view.js openStart). */
export const openStart = (at: number, w: number, { x, from, to, right }: { x: (t: number) => number; from: number; to: number; right: number }) =>
  (x(at) + w > right ? timeAt(x, from, to, right - w) : at)
/** An open box's tail: its age, " · 4h"; `warn` from an hour (an ask that has waited long). */
export const openAge = (q: Request, now: number) => ({ tail: ` · ${ago(Math.max(0, now - q.at))}`, warn: now - q.at >= LAST_HOUR })
/** A bar's words: its work's name, cleaned here too (an ARI before 0.29 sent it with "[project]" and owner/repo). */
export const labelText = (q: Request) => (q.workName ? `${q.kind === 'question' ? '? ' : ''}${cleanTitle(q.workName)}` : q.label)

/**
 * The requests as barLayout takes them (ARI's team-view.js layout), from `from` on: a closed one with " · 3m" when it
 * took a minute or more; one open now is a box as wide as its words too (at most maxW, its age after them, cut first),
 * from its send time, or earlier when that would run past now (`right`). The picked work's get their step number.
 * @returns reqs for barLayout; open: id -> its age's tail and warn
 */
export function boxesOf(requests: Request[], { x, from, to, right, now, W, picked, measure }: { x: (t: number) => number; from: number; to: number; right: number; now: number; W: number; picked: string | null; measure?: Measure }) {
  const open = new Map<string, { tail: string; warn: boolean }>()
  const { maxW } = laneSizes(W)
  const reqs: BarIn[] = requests.filter((q) => q.at >= from).map((q) => {
    const mine = picked != null && q.work === picked
    const label = mine && q.step ? `${circled(q.step)} ${labelText(q)}` : labelText(q)
    const mark = mine ? { mark: circled(q.step ?? 1) } : {} // in a "+N", its box makes room for the step's number
    if (!openNow(q, now)) return { ...q, label, tail: q.end != null && q.end - q.at >= 60_000 ? ` · ${ago(q.end - q.at)}` : '', ...mark }
    // likely done (ARI 0.33.9+): a closed box's size, up to when its receiver went quiet; panel.ts draws it dashed, unfilled
    if (q.stage?.kind === 'likely-done') return { ...q, label, end: Math.max(q.stage.since, q.at + 60_000), tail: '', ...mark }
    const age = openAge(q, now); open.set(q.id, age)
    const at = openStart(q.at, Math.min(maxW, 18 + textW(label + age.tail, BCW, measure && ((s) => measure(s, { win: true })))), { x, from, to, right })
    return { ...q, label, at, end: at, tail: age.tail, win: true, ...mark } // never folded into "+N": at 320 px a box near now would be
  })
  return { reqs, open }
}
/** The name column: the longest row label (12 px, ~7 px a character, see textW) and its dot, 56–110 px. The time
 *  area gets the rest of the panel. */
export const nameColW = (labels: string[]) => clamp(Math.ceil(Math.max(0, ...labels.map((l) => textW(l, 7)))) + 14, 56, 110)

/** The name column's rows: with two teams or more every team gets its name above it (ARI before 0.28 marked only the
 *  second team on), with one none; a row drops its team's name ("demo Lead" under DEMO reads "Lead") so it fits the
 *  name column. A name that doesn't start with its team's stays as ARI labelled it. */
export const nameRows = (rows: Lanes['rows']): Lanes['rows'] => rows.map((r, i) =>
  ({ ...r, divider: r.divider || (i === 0 && rows.some((x) => x.divider)), label: r.name.startsWith(`${r.team} `) ? r.name.slice(r.team.length + 1) : r.label }))

/** How `name` reads beside `team`: without the team in it, whole from another team (ARI's lane-layout.js nameBeside). */
export function nameIn(rows: Lanes['rows'], team: string | null, name: string): string {
  const r = rows.find((x) => x.name === name)
  return r && (team == null || r.team === team) && name.startsWith(`${r.team} `) ? name.slice(r.team.length + 1) : name
}

/** The open list under team headers when two teams or more show (`team` null: one team, no header). Each row's
 *  receiver reads short; its sender too, unless from another team. */
export function openGroups(team: Team, open: Request[] = openRequests(team)): { team: string | null; rows: { q: Request; from: string; to: string }[] }[] {
  const rows = team.lanes?.rows ?? []
  const teams = [...new Set(rows.map((r) => r.team))]
  const teamOf = (name: string) => rows.find((r) => r.name === name)?.team ?? null
  if (teams.length < 2) return [{ team: null, rows: open.map((q) => ({ q, from: nameIn(rows, null, q.from), to: nameIn(rows, null, q.to) })) }]
  return teams.map((t) => ({ team: t, rows: open.filter((q) => teamOf(q.to) === t).map((q) => ({ q, from: nameIn(rows, t, q.from), to: nameIn(rows, t, q.to) })) }))
    .filter((g) => g.rows.length)
}

const dur = (ms: number) => (ms < 60_000 ? '<1m' : ago(ms))
/** A picked work's story, as the sheet tells it above the card: its name and state, one line per step, and how it
 *  ended ("✓ Back to Lead, done 13:59"). One sender's same step and subject to several bots (a broadcast) is one line,
 *  "② 14:31 · Lead → Planner, Designer, …" (`ids`: its requests; `id`: the first). Names cleaned (cleanTitle), so an
 *  ARI before 0.29 reads the same. `now`: the window's end. */
export function storyOf(w: Work, rows: Lanes['rows'], now: number, requests: Request[] = []) {
  const name = (n: string) => nameIn(rows, null, n)
  const steps: { id: string; ids: string[]; step: number; time: string; from: string; fromName: string; tos: { to: string; name: string }[]; rest: string; subject: string; at: number; end: number | null }[] = []
  for (const s of w.steps) {
    const p = steps.at(-1); const subject = cleanTitle(s.subject)
    if (p && p.step === s.step && p.from === s.from && p.subject === subject) {
      p.ids.push(s.id); p.tos.push({ to: s.to, name: name(s.to) }); p.end = p.end == null || s.end == null ? null : Math.max(p.end, s.end)
    } else steps.push({ id: s.id, ids: [s.id], step: s.step, time: hm(s.at), from: s.from, fromName: name(s.from), tos: [{ to: s.to, name: name(s.to) }], rest: '', subject, at: s.at, end: s.end })
  }
  for (const s of steps) s.rest = `: ${s.subject} · ${dur((s.end ?? now) - s.at)}`
  return {
    head: `${cleanTitle(w.name)}${w.end == null ? ' · in progress' : ` · done · ${dur(w.end - w.at)}`}`,
    name: cleanTitle(w.name),
    stage: w.end == null ? workStage(w, requests) : null, // in place of "in progress" (ARI 0.33.9+)
    steps,
    end: w.end != null && w.steps.some((s) => !s.expired) ? `✓ Back to ${name(w.from)}, done ${hm(w.end)}` : null
  }
}

/** An open work's short stage, its latest open step's: "waiting: merge", "likely done", "working"; null: none known. */
export function workStage(w: Work, requests: Request[]): { kind: Stage['kind']; text: string } | null {
  for (const st of [...w.steps].reverse()) {
    const s = st.end == null ? requests.find((r) => r.id === st.id)?.stage : undefined
    if (s && s.kind !== 'done') return { kind: s.kind, text: s.kind === 'likely-done' ? 'likely done' : s.label }
  }
  return null
}

/** Whether `name`'s agent runs now (its Work line says so): an open handoff to it is worked on, not only "to answer". */
export const busyOf = (team: Team | null, name: string) => team?.bots.find((b) => b.name === name)?.lineKind === 'running'

/**
 * What a bar's sheet says (ARI's web/team-model.js cardOf): the request's whole life, whichever window shows it.
 * state: 'working' (an open handoff its bot's agent is at), 'answer' (one it is not at: "To answer"), 'waiting' (an
 * open question), 'done' (answered, or unanswered for 24 h). `pulse` only while live and working. A time outside
 * the window has `edge` 'before' or 'after' ("· before this window").
 */
export function cardOf(q: Request, { from, to, live }: Lanes['window'], now: number, busy: boolean) {
  const r = q.reply
  const expired = !r && q.closeBy !== 'item' && now - q.at > PENDING_MS
  const state = r || expired || q.closeBy === 'item' ? 'done' : q.kind === 'question' ? 'waiting' : busy ? 'working' : 'answer'
  const edge = (t: number) => (t < from ? 'before' : t > to ? 'after' : null)
  return {
    state, expired, pulse: live && state === 'working', age: state === 'done' ? null : ago(now - q.at),
    sent: { at: q.at, edge: edge(q.at) },
    back: r ? { at: r.at, took: r.at - q.at < 60_000 ? '<1m' : ago(r.at - q.at), edge: edge(r.at), from: r.from, excerpt: r.excerpt ?? null } : null
  }
}
export const STATE_WORDS = { working: (a: string) => `Working · ${a}`, answer: (a: string) => `To answer · ${a}`, waiting: (a: string) => `Waiting · ${a}`, done: () => 'Done' }

/** The requests still open (live), the newest first: the list under the lanes. */
export const openRequests = (team: Team): Request[] =>
  (team.lanes?.requests ?? []).filter((q) => q.end == null).sort((a, b) => b.at - a.at)

/** The open list's two parts: the open ones, and the ones likely done (their receiver quiet 30 min, no reply), folded
 *  under them as "Likely done N". */
export function openParts(team: Team): { active: Request[]; likely: Request[] } {
  const open = openRequests(team)
  return { active: open.filter((q) => q.stage?.kind !== 'likely-done'), likely: open.filter((q) => q.stage?.kind === 'likely-done') }
}

const ITEM_WORD: Record<string, string> = { planned: 'Planned', working: 'In progress', waiting: 'Waiting', needs_you: 'Needs you', done: 'Done', canceled: 'Canceled' }
/** A request's stage in its sheet (ARI 0.33.9+; null: none, or closed by a reply): "Now at Reviewer · waiting: merge"
 *  ("Likely done · no reply"), and the line it was read from, as the Team view's card says them. `hm`: a clock time. */
export function stageSheet(q: Request, name: (n: string) => string, hm: (t: number) => string): { kind: Stage['kind']; text: string; why: string } | null {
  const s = q.stage
  if (!s || (s.kind === 'done' && s.source !== 'item')) return null
  const bot = name(s.bot)
  const item = s.item ? `${bot} item “${s.item.title}” ${ITEM_WORD[s.item.status] ?? s.item.status}` : ''
  if (s.kind === 'done') return { kind: s.kind, text: 'Done', why: `Closed by its item · ${item}` }
  const why = s.item ? [`since ${hm(s.since)}`, item] : s.kind === 'unread' ? [`arrived ${hm(s.since)}, no answer from the agent yet`]
    : s.kind === 'likely-done' ? [`${bot} finished its turn at ${hm(s.since)} · no handoff, no open item`] : [`since ${hm(s.since)}`]
  if (s.via) why.push(`via ${name(s.via)}`)
  return { kind: s.kind, text: s.kind === 'likely-done' ? 'Likely done · no reply' : `Now at ${bot} · ${s.label}`, why: why.join(' · ') }
}

/** A bar's state for a screen reader: its stage as the sheet says it (ARI 0.33.9+), else `open` (working / to
 *  answer and its age, while open), else how it closed. */
export function barState(q: Request, open: string | null): string {
  const s = q.stage
  if (s?.kind === 'likely-done') return 'likely done, no reply yet'
  if (s && s.kind !== 'done') return `now at ${s.bot} · ${s.label}` // full names, as the rest of the bar's label
  return open ?? (q.expired ? 'expired unanswered' : q.closeBy === 'item' ? 'done, closed by its item' : `done, sent back to ${q.from}`)
}

/** An open row's line 2 (ARI 0.33.9+; older: null, the row reads as before): "Reviewer · waiting: merge", then dim
 *  " · via Dev" (a chain) or " · from Planner". `name`: how a bot reads in the list (nameIn). */
export function stageLine(q: Request, name: (n: string) => string): { kind: Stage['kind']; text: string; tail: string } | null {
  const s = q.stage
  if (!s || s.kind === 'done') return null
  return { kind: s.kind, text: `${name(s.bot)} · ${s.label}`, tail: s.via ? ` · via ${name(s.via)}` : s.kind === 'likely-done' ? '' : ` · from ${name(q.from)}` }
}

/** `mono`: the part of `body` set in mono. */
export type Problem = { tone: 'neutral' | 'warning'; title: string; body: string; mono?: string }
/** The box over the lanes when ARI refuses the token or is too old (v0's words); off and missing: installCard. */
export function problemOf(s: TeamState): Problem | null {
  switch (s.status) {
    case 'signin':
      return { tone: 'warning', title: "⚠ Can't sign in to Agent Run Inspector", body: 'Its token changed. Run ari service install again, then wait a few seconds.', mono: 'ari service install' }
    case 'update':
      return { tone: 'neutral', title: `Update Agent Run Inspector to ${MIN_ARI}+`, body: `Team view needs ${MIN_ARI}${s.ariVersion ? ` · you have ${s.ariVersion}` : ''}` }
    default:
      return null
  }
}

/** Semver order of two versions: <0, 0 or >0; null when either is not one ("", "latest", "1.2"). A prerelease comes
 *  before its release (0.33.6-rc.1 < 0.33.6); build metadata does not count. */
export function compareVersions(a: string, b: string): number | null {
  const re = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
  const x = re.exec(a.trim()); const y = re.exec(b.trim())
  if (!x || !y) return null
  for (let i = 1; i <= 3; i++) if (+x[i] !== +y[i]) return +x[i] - +y[i]
  if (!x[4] || !y[4]) return x[4] ? -1 : y[4] ? 1 : 0
  const p = x[4].split('.'); const q = y[4].split('.')
  for (let i = 0; i < Math.min(p.length, q.length); i++) {
    if (p[i] === q[i]) continue
    const n = /^\d+$/.test(p[i]); const m = /^\d+$/.test(q[i])
    return n && m ? +p[i] - +q[i] : n ? -1 : m ? 1 : p[i] < q[i] ? -1 : 1
  }
  return p.length - q.length
}

/** The quiet "Update available" strip over a working team: ARI is MIN_ARI or newer (else problemOf's box) but older
 *  than the one this plugin pairs with. No button runs it: the two commands, to copy. */
export type UpdateNotice = { from: string; to: string; commands: string[] }
export function updateNotice(s: TeamState): UpdateNotice | null {
  const v = s.status === 'ok' ? s.team?.version : null
  if (typeof v !== 'string' || s.dismissed === ARI_VERSION) return null
  const min = compareVersions(v, MIN_ARI); const paired = compareVersions(v, ARI_VERSION)
  return min != null && min >= 0 && paired != null && paired < 0 ? { from: v, to: ARI_VERSION, commands: [COMMANDS.npm, COMMANDS.service] } : null
}

export const CONNECTED_MS = 1_500 // "✓ Connected" shows this long, then the card fades and the team draws
const lastData = (s: TeamState, now: number) => (s.team ? `Last data ${ago(now - s.team.at) === 'now' ? 'just now' : `${ago(now - s.team.at)} ago`}` : '')
/** The "Install ARI" card (the Designer's five states, one card where the "isn't running" box was). `button`: its
 *  solid or quiet (outline) action; `commands`: the block with Copy; `tail`: output, 4 lines; `check`: "Check again";
 *  `note`: what the install leaves outside Orca and how to remove it, under the commands. */
export type Card = {
  kind: 'idle' | 'running' | 'failed' | 'nonode' | 'done'; tone: 'neutral' | 'warning'; title: string; stepOf?: string
  body?: string; faint?: string; label?: string; progress?: { from: number; to: number }; tail?: string[]
  button?: { text: string; act: 'start' | null; quiet: boolean }; commands?: string[]; copyFirst?: boolean; check?: boolean; note?: typeof LEAVES
}
/** The card for this state, or null (ARI answers: the team, or problemOf's box for sign-in and update). */
export function installCard(s: TeamState, now = Date.now()): Card | null {
  const i: Install = s.install ?? { phase: 'idle', ari: false }
  const commands = commandsOf(i.ari)
  const of = `${i.step ?? 1}/${i.steps ?? commands.length}`
  if (i.phase === 'running') {
    const two = i.steps === 2
    return { kind: 'running', tone: 'neutral', title: 'Installing Agent Run Inspector', stepOf: of,
      label: i.step === 1 && two ? COMMANDS.npm : COMMANDS.service, // the exact command, as it runs
      progress: two ? (i.step === 1 ? { from: 0, to: 50 } : { from: 50, to: 100 }) : { from: 0, to: 100 }, tail: i.tail ?? [],
      button: { text: 'Installing…', act: null, quiet: false } }
  }
  if (i.phase === 'done' && i.at != null && now - i.at < CONNECTED_MS) return { kind: 'done', tone: 'neutral', title: 'Connected to Agent Run Inspector' }
  if (s.status !== 'off' && s.status !== 'missing') return null
  if (i.phase === 'failed') {
    const perm = i.cause === 'permission'
    const words: Record<string, string> = {
      permission: 'No permission for global npm installs. Run the commands in your terminal.',
      network: "Couldn't reach the npm registry.",
      timeout: `Step ${of.split('/')[0]} took more than ${Math.round((i.step === 1 && i.steps === 2 ? STEP_MS.npm : STEP_MS.service) / 60_000)} min.`,
      npm: `${COMMANDS.npm} failed.`,
      service: 'ari service install failed.',
      noanswer: "Installed, but Agent Run Inspector didn't answer within 30 s."
    }
    return { kind: 'failed', tone: 'warning', title: `⚠ Install failed at step ${of}`, body: words[i.cause ?? 'npm'], tail: i.tail ?? [],
      button: { text: 'Try again', act: 'start', quiet: perm }, commands, copyFirst: perm, note: LEAVES }
  }
  if (i.phase === 'nonode') return { kind: 'nonode', tone: 'neutral', title: "Node.js and npm weren't found", body: 'Install Node.js 18+ (nodejs.org, nvm or Homebrew), then run:', commands, check: true, note: LEAVES }
  return { kind: 'idle', tone: 'neutral', title: s.status === 'missing' ? "Agent Run Inspector isn't installed" : "Agent Run Inspector isn't running",
    body: 'Install it here, or run these yourself.', faint: lastData(s, now) || undefined, button: { text: 'Install ARI', act: 'start', quiet: false }, commands, note: LEAVES }
}

/** A bot's last hour, for its detail: what it sent and got, the newest first. `request`: a bar's id its sheet opens. */
export function lastHourOf(team: Team, name: string, now = Date.now()) {
  const bars = new Set((team.lanes?.requests ?? []).map((q) => q.id))
  return team.mail
    .filter((m) => (m.from === name || m.to === name) && now - m.at <= LAST_HOUR)
    .sort((a, b) => b.at - a.at)
    .map((m) => {
      const out = m.from === name
      const kind = m.kind === 'reply' ? 'done' : m.kind
      return { kind: m.kind, other: out ? m.to : m.from, text: `${out ? 'To' : 'From'} ${out ? m.to : m.from} · ${kind}`, subject: m.subject, age: ago(now - m.at),
        request: m.id && bars.has(m.id) ? m.id : null }
    })
}

/** The status mark of a work item, as the Work view marks it. */
export const ITEM_STATUS: Record<string, string> = { needs_you: 'Needs you', working: 'In progress', planned: 'Planned', done: 'Done', canceled: 'Canceled' }

// ---- this computer's load (GET /api/system): one line under the summary, a sheet of three 15 min graphs ----
export const RES_SPAN = 15 * 60_000 // ARI keeps 15 minutes
export const LOAD_WARN = 20 // the owner's line: from a 1 min load of 20, no new worker or measurement
const pctText = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`) // no reading: "—", as Home
/** The line's three values, as ARI Home's sticky bar writes them; `warn`: LOAD in the warn colour. */
export function resLine(s: System) {
  return { cpu: pctText(s.cpu), mem: pctText(s.mem.used), load: s.load[0].toFixed(1), warn: s.load[0] >= LOAD_WARN }
}
/** The LOAD graphs' top: the cores or the peak (as Home), but never under 25, so the dashed 20 stays in the plot. */
export const loadMax = (s: System) => Math.max(25, s.cores, Math.ceil(Math.max(0, ...s.history.map((h) => h.load)) * 1.15))
export type ResKey = 'cpu' | 'mem' | 'load'
/** The 15 min series of one value: [t, v] with v a fraction of the graph's top (0..1); a reading of null is left out. */
export function resPoints(s: System, k: ResKey): [number, number][] {
  const max = k === 'load' ? loadMax(s) : 1
  return s.history.filter((h) => h.t > s.t - RES_SPAN && h[k] != null).map((h) => [h.t, Math.min(1, h[k]! / max)])
}
/** An SVG path of `pts` in a w × h box over the 15 min to `end` (no axis, no grid); `area`: closed to the bottom for a fill. */
export function resPath(pts: [number, number][], end: number, w: number, h: number, area = false): string {
  if (!pts.length) return ''
  const x = (t: number) => (((t - (end - RES_SPAN)) / RES_SPAN) * w).toFixed(1)
  const y = (v: number) => (h - 1 - v * (h - 2)).toFixed(1)
  const d = pts.map(([t, v], i) => `${i ? 'L' : 'M'}${x(t)} ${y(v)}`).join(' ')
  return area ? `${d} L${x(pts.at(-1)![0])} ${h} L${x(pts[0][0])} ${h} Z` : d
}
/** A value as its graph's label says it: "41%", "9.1". */
export const resValue = (k: ResKey, v: number | null) => (k === 'load' ? (v ?? 0).toFixed(1) : pctText(v))

export type BotState = { name: string; label: string; color: number; state: 'working' | 'waiting' | 'idle'; text: string }
/** The sheet's bot list: working (its agent runs: the tool it is in), waiting (on whom), idle (anything else: a result,
 *  an item, "To answer"), in /api/team's order; `counts` for the header. Names as the open list says them (openGroups):
 *  under team headers when two teams or more (`team` null: one, no header), short within their team. */
export function botStates(team: Team) {
  const rows = team.lanes?.rows ?? []
  const teams = [...new Set(team.bots.map((b) => b.team))]
  const many = teams.length > 1
  const state = (b: Team['bots'][number]): BotState => {
    const t = many ? b.team : null
    const base = { name: b.name, label: nameIn(rows, t, b.name), color: b.color }
    if (b.lineKind === 'running') return { ...base, state: 'working', text: b.line }
    if (b.lineKind === 'waiting') {
      const on = /^Waiting on (.+?):/.exec(b.line)?.[1]
      return { ...base, state: 'waiting', text: on ? `waiting on ${nameIn(rows, t, on)}` : 'waiting' }
    }
    return { ...base, state: 'idle', text: 'idle' }
  }
  const groups = many ? teams.map((t) => ({ team: t as string | null, bots: team.bots.filter((b) => b.team === t).map(state) })) : [{ team: null, bots: team.bots.map(state) }]
  const all = groups.flatMap((g) => g.bots)
  const n = (k: BotState['state']) => all.filter((b) => b.state === k).length
  return { groups, counts: { working: n('working'), waiting: n('waiting'), idle: n('idle') } }
}
