// The Team panel: a summary line, the Team view's swimlanes shrunk to the sidebar (the last hour, now at the right),
// the requests still open, and detail screens for a bot and a work item. Each request is a bar on the row of the bot
// it went to, labelled with its work's name (every bar of one work reads the same; the sender is the dot at its
// start): open, filled in that bot's colour and running to now; closed, grey. The asker's row says "waiting on …".
// Other messages are not drawn (the Team view dots them). No legend.
// A tap on a bar (or Enter) picks its work: its bars get ①②… and elbow lines, the rest dim, and the sheet under the
// lanes lists its steps over the tapped bar's card (a step's row swaps the card). The same bar again, ×, or Esc
// clears it; paging keeps it while the work is in the window. All from what the window brought (no request).
// Earlier time: ‹ ›, dragging the lanes right, or a sideways swipe; only the window landed on is fetched and drawn.
// One that could not be read says so, with Retry.
// Real traffic (as in ARI's Team view, the same lane-layout.js with `keep`): a closed request is a box as wide as its
// 8 px words (at most 120 px at a 320 px panel, up to 170 wider: view.ts laneSizes), only an open one runs to now; idle stretches of 6 min fold to 28 px ("⋯8m"); a row's crowd folds into "+N", a tap lists it in the sheet. The name column puts each team's name over its rows, which drop it.
// Data comes from the worker (src/worker.ts), which asks Agent Run Inspector; what to show is src/view.ts, the bar
// geometry ARI's own lane-layout.js. Motion: live, the lanes are drawn again every 5 s and an open bar's tip pulses
// while its bot is at it; a past window, reduced motion and a hidden page are still.
// CSP rule as in ARI: no style attributes, only CSSOM (el.style.x).
import type { Lanes, Request, Team, TeamState, TeamWindow } from './protocol'
import { countsOf, summary } from './text'
import { axisKeep, barLayout, chainPaths, circled, cleanTitle, clearLabels, fitText, foldX, homeOf, keepFocus, laneRows, laneTaken, textW, waitLayout } from './lane-layout.js'
import { ago, BAR, CONNECTED_MS, installCard, type Card, BCW, busyOf, cardOf, focusAfter, hm, ITEM_STATUS, LANE_GAP, laneArgs, laneTop, lastHourOf, listAfter, liveWindow, nameColW, nameIn, nameRows, OPEN_SHOWN, openGroups, openRequests, openTail, pageTo, problemOf, retryShown, ROW, SPAN, STATE_WORDS, storyOf, waitAt, windowLabel } from './view'

const SVG = 'http://www.w3.org/2000/svg'
const HEAD = 18; const DIVIDER = 14 // px (the Designer's rules; a row, its bars and lanes: view.ts ROW, BAR, LANE_GAP)
const CW = 6.2 // px a character of the axis and "waiting on …" (textW; a bar's 8 px words: view.ts BCW)
const RESIZE_MS = 120 // a panel being resized is drawn again once it rests
const PAINT_MS = 5_000
const WHEEL = 120 // sideways scroll that turns a page
const MARK: Record<string, string> = { handoff: '▸', question: '?', status: '·', reply: '↩' }
const KIND: Record<string, string> = { handoff: 'Handoff', question: 'Question' }

type El = HTMLElement
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n
}
const svgEl = (tag: string, attrs: Record<string, string | number> = {}, parent?: Element): SVGElement => {
  const n = document.createElementNS(SVG, tag) as SVGElement
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v))
  parent?.append(n)
  return n
}
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const hueOf = (name: string) => state.team?.bots.find((b) => b.name === name)?.color ?? 0
const dot = (name: string) => { const d = el('span', `dot c-${hueOf(name)}`); d.setAttribute('aria-hidden', 'true'); return d }
const labelOf = (lanes: Lanes | null, name: string) => lanes?.rows.find((r) => r.name === name)?.label ?? name
const who = (lanes: Lanes | null, name: string) => [dot(name), labelOf(lanes, name)] as const

let state: TeamState = { status: 'loading', team: null }
const root = (document.getElementById('root') ?? document.body) as El
const main = el('div', 'main'); const detail = el('div', 'detail'); detail.hidden = true
root.append(main, detail)

// ---- open in ARI (a press: the frame lets openExternal run only inside one) ----
async function openAri(s?: string): Promise<void> {
  try {
    const { url } = await orca.plugin.request('ari.openUrl', s ? { s } : {})
    if (url) await orca.shell?.openExternal(url)
  } catch {
    // ponytail: a refused or failed open stays silent, as in v0
  }
}
const openButton = (s?: string) => {
  const b = el('button', 'ari', 'Open in Agent Run Inspector ↗'); b.type = 'button'
  b.addEventListener('click', () => void openAri(s))
  return b
}

// ---- main screen: problem box, summary, pager, lanes, sheet, open list ----
const box = el('div', 'box'); const boxTitle = el('b'); const boxBody = el('span'); box.append(boxTitle, boxBody)
const empty = el('div', 'empty')

// ---- the "Install ARI" card (view.ts installCard): one card, its parts kept so focus stays on them ----
const card = el('div', 'box card'); card.hidden = true
const cardHead = el('b'); const cardTitle = el('span'); const cardStep = el('i'); cardHead.append(cardTitle, cardStep)
const cardOk = el('div', 'ok'); const okMark = el('em', '', '✓'); const okText = el('span'); cardOk.append(okMark, okText)
const cardBody = el('div', 's'); const cardFaint = el('span', 'f')
const pbar = el('div', 'pbar'); const pDone = el('span', 'pd'); const pSeg = el('span', 'ps'); pbar.append(pDone, pSeg)
const cardLabel = el('div', 'lbl')
const tail = el('div', 'cmd out')
const cardBtn = el('button', 'btn'); cardBtn.type = 'button'
const cmds = el('div', 'cmd'); const copy = el('button', 'cp', 'Copy'); copy.type = 'button'; const cmdLines = el('div')
cmds.append(copy, cmdLines)
const check = el('button', 'link lk', 'Check again'); check.type = 'button'
const say = el('div', 'sr'); say.setAttribute('role', 'status'); say.setAttribute('aria-live', 'polite') // the step and the result only
let shown: Card | null = null
let fading: ReturnType<typeof setTimeout> | undefined
let doneTimer: ReturnType<typeof setTimeout> | undefined
let copied: ReturnType<typeof setTimeout> | undefined
cardBtn.addEventListener('click', () => {
  if (cardBtn.getAttribute('aria-disabled') === 'true' || shown?.button?.act !== 'start') return
  cardBtn.setAttribute('aria-disabled', 'true') // the worker runs it once anyway
  void orca.plugin.request('install.start').catch(() => {})
})
copy.addEventListener('click', async () => {
  let ok = false
  try { ok = (await orca.plugin.request('install.copy', { ari: Boolean(state.install?.ari) })).ok } catch { /* below */ }
  if (!ok) { getSelection()?.selectAllChildren(cmdLines); return } // ponytail: no clipboard: the lines selected, for ⌘C
  copy.textContent = 'Copied'; clearTimeout(copied)
  copied = setTimeout(() => { copy.textContent = 'Copy' }, 1_500)
})
check.addEventListener('click', () => void orca.plugin.request('install.check').catch(() => {}))

function paintCard(s: TeamState): void {
  const c = installCard(s)
  const was = shown; shown = c
  clearTimeout(doneTimer)
  if (c?.kind === 'done') doneTimer = setTimeout(() => paint(), Math.max(0, (s.install?.at ?? 0) + CONNECTED_MS - Date.now()))
  if (!c) {
    if (was?.kind === 'done' && !card.hidden && !reduced()) { card.classList.add('fade'); fading = setTimeout(() => { card.hidden = true; card.classList.remove('fade') }, 150) }
    else if (!fading) card.hidden = true
    if (was && was.kind !== 'done') say.textContent = ''
    return
  }
  clearTimeout(fading); fading = undefined; card.classList.remove('fade')
  card.hidden = false
  card.className = `box card ${c.tone}`
  cardTitle.textContent = c.title; cardStep.textContent = c.stepOf ?? ''
  okText.textContent = c.title
  cardBody.replaceChildren(c.body ?? '', ...(c.faint ? [' ', cardFaint] : [])); cardFaint.textContent = c.faint ? `· ${c.faint}` : ''
  if (c.progress) {
    pDone.style.width = `${c.progress.from}%`; pSeg.style.left = `${c.progress.from}%`; pSeg.style.width = `${c.progress.to - c.progress.from}%`
  }
  cardLabel.textContent = c.label ?? ''
  tail.replaceChildren(...(c.tail ?? []).map((l) => el('div', '', l)))
  if (c.button) {
    cardBtn.textContent = c.button.text
    cardBtn.classList.toggle('q', c.button.quiet)
    if (c.button.act) cardBtn.removeAttribute('aria-disabled'); else cardBtn.setAttribute('aria-disabled', 'true')
  }
  if (c.commands) {
    cmdLines.replaceChildren(...c.commands.map((l) => { const d = el('div'); d.append(el('span', 'd', '$ '), l); return d }))
  }
  const parts: El[] = c.kind === 'done' ? [cardOk]
    : c.kind === 'running' ? [cardHead, pbar, cardLabel, tail, cardBtn]
    : c.kind === 'failed' ? [cardHead, cardBody, tail, ...(c.copyFirst ? [cmds, cardBtn] : [cardBtn, cmds])]
    : c.kind === 'nonode' ? [cardHead, cardBody, cmds, check]
    : [cardHead, cardBody, cardBtn, cmds]
  if (parts.length !== card.children.length - 1 || parts.some((p, i) => card.children[i] !== p)) card.replaceChildren(...parts, say)
  // what a screen reader hears: the step and the result, never each output line
  const words = c.kind === 'running' ? `Installing, step ${c.stepOf}` : c.kind === 'idle' ? '' : c.kind === 'failed' ? `${c.title.slice(2)}. ${c.body}` : c.title
  if (say.textContent !== words) say.textContent = words
  if (was?.kind !== c.kind) { // the new primary control (none while running: the button keeps focus, locked)
    if (c.kind === 'failed') (c.copyFirst ? copy : cardBtn).focus()
  }
}
const live = el('div', 'live') // what goes .45 and still when the data is old
const sum = el('div', 'sum'); const sumText = el('b'); const sumAge = el('span'); sum.append(sumText, sumAge)
const pager = el('div', 'pager')
const earlier = el('button', 'page', '‹'); earlier.type = 'button'; earlier.setAttribute('aria-label', 'Earlier hour')
const winLabel = el('span', 'win'); winLabel.tabIndex = -1 // where focus goes when Retry, having worked, hides
const retry = el('button', 'now', 'Retry'); retry.type = 'button'; retry.hidden = true
const toNow = el('button', 'now', 'Now →'); toNow.type = 'button'
const later = el('button', 'page', '›'); later.type = 'button'; later.setAttribute('aria-label', 'Later hour')
pager.append(earlier, winLabel, retry, toNow, later)
const lanes = el('div', 'lanes')
const names = el('div', 'names')
const time = el('div', 'time'); const stage = el('div', 'stage') // stage: what a drag moves
const svg = svgEl('svg', { class: 'svg' }) as SVGSVGElement
const hide = { 'aria-hidden': 'true' } // only the bars are for a screen reader: buttons that open their sheet
const gFold = svgEl('g', hide, svg); const gAxis = svgEl('g', hide, svg); const gWait = svgEl('g', hide, svg)
const gChain = svgEl('g', hide, svg); const gBars = svgEl('g', {}, svg) // the picked work's connectors, under its bars
const gLeft = svgEl('g', hide, svg) // an open bar's words left of it: over any box they cross (the bar's own label says them)
const gWaitText = svgEl('g', hide, svg)
const glow = el('div', 'glow') // the pulsing tips: HTML boxes (an animated SVG element repaints its whole SVG)
stage.append(svg, glow); time.append(stage); lanes.append(names, time)
const noneText = el('div', 'none-lanes')
const sheet = el('div', 'sheet'); sheet.id = 'sheet'; sheet.hidden = true
sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Request detail')
const openHead = el('h4'); const openList = el('div', 'list'); const showAll = el('button', 'more'); showAll.type = 'button'
const nothing = el('div', 'none', 'Nothing open')
live.append(sum, pager, lanes, noneText, sheet, openHead, openList, showAll, nothing, openButton())
main.append(box, card, empty, live)

let all = false // "Show all N" pressed
showAll.addEventListener('click', () => { all = true; paint() })

// ---- the window shown: live (the newest team's last hour) or one earlier window, fetched once ----
let past: { from: number; to: number } | null = null
let pastLanes: Lanes | null = null // the past window's data: dropped on leaving it
let failed = false // the past window could not be read
let first: number | null = null // the oldest time ARI has a record for (a past window's answer says)
let busyFetch = false
const still = () => state.status !== 'ok' // off or sign-in: the last data, dimmed and frozen at its own time
function model(): Lanes | null {
  if (past) return pastLanes ?? { window: { ...past, live: false }, rows: state.team?.lanes?.rows ?? [], requests: [], dots: [], external: [] }
  const L = state.team?.lanes
  if (!L) return null
  const m = liveWindow(L, still() ? state.team!.at : Date.now())
  return still() ? { ...m, window: { ...m.window, live: false } } : m
}

// a list row pointed at or focused lights its request in the lanes, the rest go to .15
let hl: string | null = null
function setHl(id: string | null): void {
  hl = id
  lanes.classList.toggle('hl', Boolean(id))
  lanes.querySelectorAll('[data-l]').forEach((n) => n.classList.toggle('on', n.getAttribute('data-l') === id))
}
openList.addEventListener('pointerover', (e) => { const r = (e.target as Element).closest<El>('[data-l]'); if (r) setHl(r.dataset.l ?? null) })
openList.addEventListener('pointerleave', () => { if (!openList.contains(document.activeElement)) setHl(null) })
openList.addEventListener('focusin', (e) => setHl((e.target as Element).closest<El>('[data-l]')?.dataset.l ?? null))
openList.addEventListener('focusout', (e) => { if (!openList.contains(e.relatedTarget as Node | null)) setHl(null) })

// The SVG keeps its elements by key and only moves what moved: a 5 s repaint rebuilds nothing that stayed
const kept = new Map<string, Element>(); let used = new Set<string>()
function at(layer: Element, key: string, tag: string, attrs: Record<string, string | number>, text?: string): Element {
  let n = kept.get(key)
  if (!n) { n = svgEl(tag, {}, layer); kept.set(key, n) }
  used.add(key)
  for (const [k, v] of Object.entries(attrs)) { const s = String(v); if (n.getAttribute(k) !== s) n.setAttribute(k, s) }
  if (text !== undefined && n.textContent !== text) n.textContent = text
  return n
}
const nameButtons = new Map<string, HTMLButtonElement>()
const tipBoxes = new Map<string, El>()
let axisKey = ''
function dropLanes(): void { // a window left: nothing of it stays but the pick (its sheet comes back if the work is there)
  reopen = picked != null
  closeSheet(false, false)
  for (const n of kept.values()) n.remove()
  kept.clear(); axisKey = ''
  for (const t of tipBoxes.values()) t.remove()
  tipBoxes.clear()
}

function paintNames(rows: Lanes['rows'], ys: number[]): void {
  const kids: El[] = []
  rows.forEach((r, i) => {
    let b = nameButtons.get(r.name)
    if (!b) {
      b = el('button', 'name'); b.type = 'button'
      b.append(el('span', 'dot'), el('span', 'label'))
      b.addEventListener('click', () => show({ kind: 'bot', name: r.name }, b!))
      nameButtons.set(r.name, b)
    }
    b.firstElementChild!.className = `dot c-${hueOf(r.name)}`
    b.lastElementChild!.textContent = r.label
    b.title = r.name; b.setAttribute('aria-label', r.name) // the label may drop the team's name; a screen reader gets it whole
    b.style.top = `${ys[i] - ROW / 2}px`
    kids.push(b)
    if (r.divider) {
      const t = el('div', 'team', r.team); t.style.top = `${ys[i] - ROW / 2 - DIVIDER}px`; kids.push(t)
    }
  })
  if (names.children.length !== kids.length || kids.some((k, i) => names.children[i] !== k)) names.replaceChildren(...kids)
}

function paintLanes(m: Lanes): void {
  const loading = Boolean(past) && !pastLanes && !failed // a page turn's window not here yet: the pick waits for it
  const rows = nameRows(m.rows)
  const { ys, height } = laneRows(rows, { row: ROW, head: HEAD, divider: DIVIDER })
  lanes.style.height = `${height}px`
  const nw = nameColW(rows.map((r) => r.label)) // the longest name, not the panel's width: the time gets the rest
  names.style.width = `${nw - 2}px`; time.style.marginLeft = `${nw}px`
  paintNames(rows, ys)
  const w = time.clientWidth
  if (!w) return
  const { from, to, live: isLive } = m.window
  const L = 2; const R = w - 4
  // time to x, idle stretches folded (ARI's lane-layout.js): every x below comes from this one
  const fx = foldX([...m.requests.flatMap((q) => [q.at, q.end ?? q.at]), ...m.dots.map((d) => d.at)], { from, to, left: L, right: R })
  const X = fx.x
  const y = new Map(m.rows.map((r, i) => [r.name, ys[i]]))
  const key = `${w} ${height} ${ys.join()}`
  if (key !== axisKey) { // the hairlines change with the size and the rows
    axisKey = key
    svg.setAttribute('width', String(w)); svg.setAttribute('height', String(height)); svg.setAttribute('viewBox', `0 0 ${w} ${height}`)
    gAxis.replaceChildren()
    m.rows.forEach((_, i) => svgEl('line', { x1: L, x2: R, y1: ys[i] + ROW / 2, y2: ys[i] + ROW / 2, class: 'base' }, gAxis))
  }
  used = new Set()
  // the axis: a band with "⋯8m" for each fold, a line and the time at each active stretch's start, now at the end
  const last = fx.folds.at(-1)?.b === to ? fx.folds.at(-1) : null // idle up to the end: its "⋯8m" goes left of the band, clear of now
  fx.folds.forEach((f, i) => {
    at(gFold, `f:${i}`, 'rect', { x: f.x0 + 2, y: HEAD - 4, width: Math.max(0, f.x1 - f.x0 - 4), height: height - HEAD + 2, rx: 3, class: 'fold' })
  })
  // the texts over the axis: "now" always, a time 40 px after the last one, a fold's "⋯8m" only where nothing else is
  type Tick = { kind: 'end' | 'time' | 'fold'; x0: number; x1: number; key: string; x: number; anchor: string; cls: string; text: string }
  const endT = isLive ? 'now' : hm(to); const ticks: Tick[] = [{ kind: 'end', x0: R - textW(endT, CW), x1: R, key: 'end', x: R, anchor: 'end', cls: 'axis', text: endT }]
  fx.starts.forEach((st, i) => {
    if (st.x > L + 1) at(gFold, `g:${i}`, 'line', { x1: st.x, x2: st.x, y1: HEAD - 4, y2: height - 2, class: 'grid' })
    const x = Math.max(L, st.x); const text = hm(st.t); const tw = textW(text, CW)
    ticks.push({ kind: 'time', x0: x, x1: x + tw, key: `s:${i}`, x, anchor: 'start', cls: 'axis', text })
  })
  fx.folds.forEach((f, i) => {
    const text = `⋯${Math.round(f.idle / 60_000)}m`; const tw = textW(text, CW); const end = f === last // idle up to the end: left of the band
    const x = end ? f.x0 - 2 : (f.x0 + f.x1) / 2
    ticks.push({ kind: 'fold', x0: end ? x - tw : x - tw / 2, x1: end ? x : x + tw / 2, key: `f:${i}:t`, x, anchor: end ? 'end' : 'middle', cls: 'axis fold-t', text })
  })
  axisKeep(ticks).forEach((k, i) => { const t = ticks[i]; if (k) at(gFold, t.key, 'text', { x: t.x, y: HEAD - 7, class: t.cls, 'text-anchor': t.anchor }, t.text) })
  const rm = reduced() || !isLive
  // ponytail: no faint dots for other messages (ARI's Team view has them): at 36 px a row they fell in the lower bar
  // lane and read as stray bar ends; a dot under the lanes is the Designer's alternative if they are missed
  const byId = new Map(m.requests.map((q) => [q.id, q]))
  const inWork = (q: { work?: string }) => picked != null && q.work === picked
  const shownReqs = m.requests.filter((q) => (q.end == null || q.end >= from) && y.has(q.to) && y.has(q.from)).map((q) => {
    const name = labelText(q)
    const label = inWork(q) && q.step ? `${circled(q.step)} ${name}` : name
    return { ...q, label: q.end == null ? `${label} · ${openTail(q, m.window)}` : label, tail: q.end != null && q.end - q.at >= 60_000 ? ` · ${ago(q.end - q.at)}` : '',
      ...(inWork(q) ? { mark: circled(q.step ?? 1) } : {}) } // in a "+N", its box makes room for the step's number
  })
  // the Team view's layout and rules (`keep`); only the sizes differ: 8 px words, maxW and drift from the panel's width
  const laid = barLayout(shownReqs, { x: X, left: L, right: R, ...laneArgs(document.documentElement.clientWidth) })
  const bars = laid.bars.map((b) => (b.text || !inWork(byId.get(b.id)!) ? b : { ...b, text: circled(byId.get(b.id)!.step ?? 1), place: 'left' as const })) // a picked step keeps its number
  // labels that would cross: open work and "waiting on …" win, a closed bar's words give way (its sheet says them)
  const boxes: { x0: number; x1: number; y0: number; y1: number; win: boolean; what?: string }[] = []
  const waits = waitLayout(m.requests, { x: X, left: L }).filter((wt) => y.has(wt.row)).map((wt) => {
    const { line: yw, text: ywt } = waitAt(y.get(wt.row)!) // its words under the upper lane's, never over them
    let text = fitText(`waiting on ${wt.names.map((n) => nameIn(m.rows, m.rows.find((r) => r.name === wt.row)?.team ?? null, n)).join(', ')}`, Math.min(R - L - 4, Math.max(R - Math.min(...wt.lines.map((l) => l.x0)) - 6, 150)), CW) // at least 150 px: it may run left of its first send
    // the text sits over the lower lane: with a bar there it goes to the upper lane, or (a bar there too) is left out;
    // the open list says it
    const x0 = R - 4 - textW(text, CW); const x1 = R - 4
    const lane = (n: number) => laneTaken([...bars, ...laid.more], wt.row, n, x0, x1)
    let yt = ywt
    if (text && lane(1)) { if (lane(0)) text = ''; else yt = y.get(wt.row)! - LANE_GAP / 2 - BAR / 2 + 3.5 }
    if (text) boxes.push({ x0, x1, y0: yt - 10, y1: yt + 2, win: true })
    return { wt, yw, yt, text }
  })
  const topOf = (row: string, lane: number) => laneTop(y.get(row)!, lane)
  const geo = bars.map((b) => {
    const top = topOf(b.row, b.lane)
    if (b.open) boxes.push({ x0: b.x0, x1: b.x1, y0: top, y1: top + BAR, win: true })
    const tw = textW(b.text + b.tail, BCW)
    if (b.text) boxes.push({ x0: b.place === 'left' ? b.x0 - 5 - tw : b.x0 + 13, x1: b.place === 'left' ? b.x0 - 5 : b.x0 + 13 + tw, y0: top, y1: top + BAR, win: b.open || inWork(byId.get(b.id)!), what: `${b.id}:text` })
    return top
  })
  const drop = new Set<string>()
  clearLabels(boxes).forEach((k, i) => { if (!k && boxes[i].what) drop.add(boxes[i].what!) })
  for (const { wt, yw, yt, text } of waits) {
    for (const l of wt.lines) at(gWait, `w:${l.id}`, 'line', { x1: l.x0, x2: R, y1: yw, y2: yw, class: 'wait', 'data-l': l.id })
    if (text) {
      at(gWaitText, `wt:${wt.row}`, 'text', { x: R - 4, y: yt, class: 'wt halo', 'text-anchor': 'end' }, text) // a --bg stroke behind its letters: bands and a connector show around them
    }
  }
  const tips = new Set<string>()
  bars.forEach((b, i) => {
    const q = byId.get(b.id)!
    const top = geo[i]; const mid = BAR / 2; const k = `b:${q.id}`
    const busy = busyOf(state.team, q.to)
    const st = b.open ? (isLive ? `${busy ? 'working' : 'to answer ·'} ${openTail(q, m.window)}` : openTail(q, m.window)) : null
    const g = at(gBars, k, 'g', { class: `bar k-${q.kind} c-${hueOf(q.to)}${b.open ? ' open' : ''}${q.id === sheetId ? ' hot' : ''}${inWork(q) ? ' in' : ''}`, 'data-l': q.id, role: 'button', tabindex: 0,
      'aria-label': `${q.label} · ${q.from} → ${q.to} · ${KIND[q.kind] ?? q.kind} · ${q.subject} · ${hm(q.at)} · ${st ?? (q.expired ? 'expired unanswered' : `done, sent back to ${q.from}`)}`,
      'aria-controls': 'sheet', 'aria-pressed': String(inWork(q)), transform: `translate(${b.x0} ${top})` }) // a tick moves it by its transform
    at(g, `${k}:t`, 'title', {}, `${q.label} · ${q.from} → ${q.to} · ${KIND[q.kind] ?? q.kind} · ${q.subject} · ${hm(q.at)}`)
    at(g, `${k}:u`, 'rect', { width: b.x1 - b.x0, height: BAR, rx: 3.5, class: 'back' }) // opaque: a connector passes behind
    at(g, `${k}:r`, 'rect', { width: b.x1 - b.x0, height: BAR, rx: 3.5 })
    if (b.dot) at(g, `${k}:d`, 'circle', { cx: 6, cy: mid, r: 2.6, class: `c-${hueOf(q.from)}` })
    const tk = `${k}:l`
    if (b.text && !drop.has(`${b.id}:text`)) {
      if (b.place === 'left') { const lw = textW(b.text, BCW); at(gLeft, `${k}:Lb`, 'rect', { x: b.x0 - 7 - lw, y: top, width: lw + 4, height: BAR, class: 'left-back' }) } // a connector passes behind
      const t = b.place === 'left' ? at(gLeft, `${k}:L`, 'text', { x: b.x0 - 5, y: top + mid + 3, 'text-anchor': 'end', class: `bt on halo${inWork(q) ? ' in' : ''}`, 'data-l': q.id })
        : at(g, tk, 'text', { x: 13, y: mid + 3, class: `bt${b.open ? ' on' : ''}` })
      if (t.firstChild?.nodeValue !== b.text || t.childNodes.length !== (b.tail ? 2 : 1)) { // the label, then " · 3m" faint
        t.replaceChildren(b.text)
        if (b.tail) svgEl('tspan', { class: 'tail' }, t).textContent = b.tail
      }
    }
    if (b.open && isLive && busy && !rm) { // the tip at now, while its bot is at it; none for an idle bot or in the past
      tips.add(q.id)
      let t = tipBoxes.get(q.id)
      if (!t) { t = el('span', `tip c-${hueOf(q.to)}`); t.dataset.l = q.id; tipBoxes.set(q.id, t); glow.append(t) }
      t.style.left = `${R - 3}px`; t.style.top = `${top}px`
    }
  })
  // a row's crowd: one "+N" box, a tap lists them in the sheet
  mores.clear()
  const crowdSteps: { id: string; step: number; from: string; to: string; x0: number; x1: number; y: number; y0: number; y1: number }[] = [] // its connector ends there
  for (const g of laid.more) {
    const k = `m:${g.row}:${g.ids[0]}`; mores.set(k, g.ids)
    const step = g.ids.map((id) => byId.get(id)!).find(inWork) // a picked step in it: full strength, "+4 ③"
    const text = step ? `+${g.ids.length} ${circled(step.step ?? 1)}` : `+${g.ids.length}`
    const gw = Math.max(g.x1 - g.x0, textW(text, BCW) + 10); const top = topOf(g.row, g.lane)
    if (step) crowdSteps.push({ id: step.id, step: step.step ?? 1, from: step.from, to: step.to, x0: g.x0, x1: g.x0 + gw, y: top + BAR / 2, y0: top, y1: top + BAR })
    const box = at(gBars, k, 'g', { class: `crowd${k === listing ? ' hot' : ''}${step ? ' in' : ''}`, 'data-m': k, role: 'button', tabindex: 0, 'aria-controls': 'sheet',
      'aria-label': `${g.ids.length} more request${g.ids.length === 1 ? '' : 's'} here`, transform: `translate(${g.x0} ${top})` })
    at(box, `${k}:r`, 'rect', { width: gw, height: BAR, rx: 3.5 })
    at(box, `${k}:l`, 'text', { x: gw / 2, y: BAR / 2 + 3, 'text-anchor': 'middle' }, text)
  }
  svg.classList.toggle('picking', picked != null)
  if (picked != null) {
    const mine = bars.flatMap((b, i) => { const q = byId.get(b.id)!; return inWork(q) ? [{ ...b, step: q.step ?? 1, from: q.from, to: q.to, y: geo[i] + BAR / 2, y0: geo[i], y1: geo[i] + BAR }] : [] })
    for (const c of chainPaths([...mine, ...crowdSteps])) at(gChain, `c:${c.id}`, 'path', { d: c.d, class: 'chain' })
    if (reopen && !sheetId) { const first = mine.sort((a, b) => a.x0 - b.x0)[0]; if (first) openSheet(first.id) }
  }
  if (!loading) reopen = false
  for (const [k, n] of kept) if (!used.has(k)) { n.remove(); kept.delete(k) }
  for (const [id, t] of tipBoxes) if (!tips.has(id)) { t.remove(); tipBoxes.delete(id) }
  noneText.hidden = !failed && m.requests.length + m.dots.length > 0
  noneText.textContent = failed ? "Couldn't load this window" : isLive ? 'No bot-to-bot messages in the last hour' : 'No bot-to-bot messages in this window'
  setHl(hl)
  if (picked != null && !loading && !m.requests.some((q) => q.work === picked)) { picked = null; reopen = false; closeSheet(); paintLanes(m); return } // the work left the window
  if (listing && !mores.has(listing)) { // drawn at another size: the "+N" now holding its requests, its list kept open
    const k = listAfter(listing, listIds, mores)
    if (k) { listing = k; kept.get(k)?.classList.add('hot') }
  }
  if (listing) { if (mores.has(listing)) fillList(); else { const inside = sheet.contains(document.activeElement); const id = listIds[0]; closeSheet(); if (inside && id) (homeOf(id, mores, kept) as El | undefined)?.focus() } } else if (sheetId) { if (m.requests.some((q) => q.id === sheetId)) fillSheet(); else closeSheet() }
}
/** A bar's words: its work's name, cleaned here too (an ARI before 0.29 sent it with "[project]" and owner/repo). */
const labelText = (q: Request) => (q.workName ? `${q.kind === 'question' ? '? ' : ''}${cleanTitle(q.workName)}` : q.label)

// ---- the sheet: the picked work's steps over one request's whole life, under the lanes; another bar or a step's row
// swaps the card, × or Esc closes it and clears the pick ----
let sheetId: string | null = null; let sheetKey = ''
let picked: string | null = null // the picked work's id
let reopen = false // a page turn closed the sheet of a picked work: open it again where the work is
const mores = new Map<string, string[]>() // a "+N" box's key -> the requests in it
let listing: string | null = null // the "+N" box whose list the sheet shows
let listIds: string[] = [] // the requests that list shows
const barOf = (id: string | null) => (id ? kept.get(`b:${id}`) as SVGGElement | undefined : undefined)
function fillSheet(): void {
  const m = model()
  const q = m?.requests.find((r) => r.id === sheetId)
  if (!m || !q) { closeSheet(); return }
  const c = cardOf(q, m.window, still() ? state.team!.at : Date.now(), busyOf(state.team, q.to))
  const w = picked != null ? m.works?.[picked] : undefined
  const key = JSON.stringify([q, c, w ?? null, w ? Math.floor(m.window.to / 60_000) : 0])
  if (key === sheetKey) return // the age ticks once a minute: the sheet is built again only when what it says changed
  sheetKey = key
  const dim = (edge: string | null) => (edge ? [el('span', 'edge', ` · ${edge} this window`)] : [])
  const x = el('button', 'x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.dataset.f = 'x'; x.addEventListener('click', () => closeSheet(true))
  const head = el('div', 'hd'); head.append(...who(m, q.from), ' → ', ...who(m, q.to), el('span', 'kd', KIND[q.kind] ?? q.kind))
  const st = el('div', `st ${c.state}${c.pulse && !reduced() ? ' beat' : ''}`); st.append(el('i'), c.state === 'done' ? 'Done' : STATE_WORDS[c.state as 'working'](c.age!))
  const kids: Node[] = [x]
  if (w) { // the story: a row per step, the card's own bold; a row's tap swaps the card
    const story = storyOf(w, m.rows, m.window.to)
    const box = el('div', 'story'); box.setAttribute('aria-live', 'polite')
    const list = el('div', 'steps'); list.setAttribute('aria-label', 'Steps')
    for (const s of story.steps) {
      const on = s.ids.includes(q.id); const id = s.ids.find((x) => m.requests.some((r) => r.id === x)); const bar = id != null
      const r = el(bar ? 'button' : 'div', `step${on ? ' on' : ''}`)
      if (r instanceof HTMLButtonElement) { r.type = 'button'; r.dataset.f = id!; r.addEventListener('click', () => openSheet(id!)) }
      if (on) r.setAttribute('aria-current', 'step')
      r.append(el('span', 'n', circled(s.step)), el('span', 'mono', s.time), ' · ', dot(s.from), s.fromName, ' → ', ...s.tos.flatMap((t, i) => [i ? ', ' : '', dot(t.to), t.name]), s.rest)
      list.append(r)
    }
    box.append(el('div', 'sh', story.head), list, ...(story.end ? [el('div', 'se', story.end)] : []))
    kids.push(box)
  }
  kids.push(head, st, el('div', 'ti', q.subject))
  if (q.body) kids.push(el('div', 'bd', q.body))
  const tm = el('div', 'tm'); tm.append('Sent ', el('b', '', hm(q.at)), ...dim(c.sent.edge))
  if (c.back) tm.append(' → back ', el('b', '', hm(c.back.at)), ` · ${c.back.took}`)
  else tm.append(c.expired ? ' · no reply' : ' · no reply yet')
  kids.push(tm)
  if (c.back) {
    const rp = el('div', 'rp'); const h = el('div', 'rh', `↩ ${labelOf(m, c.back.from)} replied ${hm(c.back.at)}`); h.append(...dim(c.back.edge)); rp.append(h)
    if (c.back.excerpt) rp.append(el('div', 'rx', c.back.excerpt))
    kids.push(rp)
  }
  kids.push(openButton(q.sid))
  keepFocus(sheet, () => sheet.replaceChildren(...kids)) // a tapped step, ×: still focused after the sheet is built again
}
/** A "+N" box's list: a row per request in it; a row's tap picks its work and shows its card. */
function fillList(): void {
  const m = model(); const ids = (listing && mores.get(listing)) || []
  const qs = ids.map((id) => m?.requests.find((r) => r.id === id)).filter((q): q is Request => Boolean(q)).sort((a, b) => Number(b.work === picked) - Number(a.work === picked))
  const key = JSON.stringify(['list', listing, picked, qs.map((q) => [q.id, q.end])])
  if (key === sheetKey) return
  sheetKey = key; listIds = ids
  const x = el('button', 'x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.dataset.f = 'x'; x.addEventListener('click', () => closeSheet(true))
  const list = el('div', 'steps')
  for (const q of qs) {
    // its own subject, as the story says it; the work's name after it, faint, only when it differs; the picked step first, bold
    const mine = picked != null && q.work === picked; const own = cleanTitle(q.subject); const work = q.workName ? cleanTitle(q.workName) : ''
    const r = el('button', `step${mine ? ' on' : ''}`); r.type = 'button'; r.dataset.f = q.id
    r.append(el('span', 'mono', hm(q.at)), ' · ', ...who(m, q.from), ' → ', ...who(m, q.to), `: ${mine ? `${circled(q.step ?? 1)} ` : ''}${own}`)
    if (work && work !== own) r.append(el('span', 'wk', ` · ${work}`))
    r.addEventListener('click', () => { closeSheet(false, false); showRequest(q.id); (homeOf(q.id, mores, kept) as El | undefined)?.focus() }) // the list is gone: focus to its bar or "+N"
    list.append(r)
  }
  const box = el('div', 'story'); box.append(el('div', 'sh', `${qs.length} more request${qs.length === 1 ? '' : 's'} here`), list)
  const inside = sheet.contains(document.activeElement)
  keepFocus(sheet, () => sheet.replaceChildren(x, box))
  if (inside && !sheet.contains(document.activeElement)) x.focus() // its row went to another "+N": focus stays in the list
}
function openCrowd(k: string): void {
  if (listing === k) { closeSheet(true); return }
  closeSheet(false, false); listing = k; kept.get(k)?.classList.add('hot'); sheet.hidden = false // the pick stays: its step leads the list
  fillList()
}
function openSheet(id: string): void {
  if (listing) { kept.get(listing)?.classList.remove('hot'); listing = null; sheetKey = '' }
  if (sheetId !== id) { barOf(sheetId)?.classList.remove('hot'); sheetId = id; sheetKey = ''; barOf(id)?.classList.add('hot') }
  sheet.hidden = false
  fillSheet()
}
/** `unpick`: the pick goes too (×, Esc, the same bar again); a page turn keeps it. */
function closeSheet(refocus = false, unpick = true): void {
  const id = sheetId; const k = listing
  const home = () => (id ? homeOf(id, mores, kept) : k ? kept.get(k) : undefined) as SVGGElement | undefined
  home()?.classList.remove('hot')
  const a = document.activeElement; const on = barAt(a) // a focused bar may fold back into "+N" below
  sheetId = null; listing = null; listIds = []; sheetKey = ''; sheet.hidden = true; sheet.replaceChildren()
  if (unpick && picked != null) { picked = null; const m = model(); if (m) paintLanes(m) }
  // its bar, or the "+N" it folded back into once the pick cleared (Esc, ×, Enter or a click on the bar again)
  if (refocus) home()?.focus()
  else (focusAfter((x) => homeOf(x, mores, kept) as El | undefined, null, on, Boolean(a && !a.isConnected)))?.focus()
}
/** A request's card with its own work picked (the open list, a bot's last hour): never another work's steps over it. */
function showRequest(id: string): void {
  const was = picked; picked = model()?.requests.find((r) => r.id === id)?.work ?? null
  openSheet(id)
  if (picked !== was) { const m = model(); if (m) paintLanes(m) }
}
/** A tap or Enter on a bar: picks its work and shows its card; the bar whose card shows, again: clears both. */
function pickBar(id: string): void {
  const q = model()?.requests.find((r) => r.id === id)
  if (!q) return
  if (sheetId === id && (picked == null || picked === q.work)) { closeSheet(); return }
  const was = picked; picked = q.work ?? null
  openSheet(id)
  if (picked !== was) { const m = model(); if (m) paintLanes(m) }
}
const barAt = (n: EventTarget | null) => (n as Element | null)?.closest?.('.bar')?.getAttribute('data-l') ?? null
const moreAt = (n: EventTarget | null) => (n as Element | null)?.closest?.('.crowd')?.getAttribute('data-m') ?? null
gBars.addEventListener('click', (e) => { const id = barAt(e.target); const k = moreAt(e.target); if (dragged) return; if (id) pickBar(id); else if (k) openCrowd(k) })
gBars.addEventListener('keydown', (e) => {
  const id = barAt(e.target); const k = moreAt(e.target)
  if ((id || k) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (id) pickBar(id); else openCrowd(k!) }
})

// ---- paging: ‹ ›, Now →, drag (half speed, a sixth of the width turns), sideways swipe ----
function paintPager(m: Lanes | null): void {
  winLabel.textContent = m ? windowLabel(m.window, failed) : ''
  retry.hidden = !retryShown(m?.window ?? null, failed)
  winLabel.classList.toggle('failed', !retry.hidden) // with Retry beside it, "16:00–16:15 · couldn't load" takes two lines at 320 px
  toNow.hidden = !past; later.disabled = !past
  earlier.disabled = still() || (first != null && (past?.from ?? Date.now() - SPAN) <= first)
  live.classList.toggle('past', Boolean(past))
}
async function go(d: number): Promise<void> {
  if (d > 0 && earlier.disabled) return
  const now = Date.now()
  const to = pageTo(past?.to ?? now, d, now)
  dropLanes(); pastLanes = null; failed = false
  if (!Number.isFinite(to)) { past = null; paint(); run(); return }
  // ponytail: a past window is fetched again each time it is landed on; no cache, as the spec asks
  past = { from: to - SPAN, to }
  stop(); paint()
  await load()
}
/** Asks for the past window shown. Fast turns: the fetch under way finishes, then only the window landed on last is asked for. */
async function load(): Promise<void> {
  if (busyFetch) return
  busyFetch = true
  try {
    let want: { from: number; to: number } | null = past
    while (want) {
      const w: { from: number; to: number } = want
      let got: TeamWindow | null = null
      try { got = await orca.plugin.request('team.window', w) } catch { /* drawn as a failed window below */ }
      if (past !== w) { want = past; continue } // moved on (or back to now) meanwhile: ask only where it landed
      want = null
      first = got?.first ?? first
      pastLanes = got?.lanes ? { ...got.lanes, window: { ...w, live: false } } : null
      failed = !got
      paint()
    }
  } finally { busyFetch = false }
}
earlier.addEventListener('click', () => void go(1))
later.addEventListener('click', () => void go(-1))
toNow.addEventListener('click', () => void go(0))
retry.addEventListener('click', async () => { // the same window again; "couldn't load" and Retry stay until it answers
  if (!past || busyFetch) return
  await load()
  // it worked, so Retry is gone: focus would fall to the page; ‹ (or the window's label) keeps the place
  const f = document.activeElement
  if (!failed && (!f || f === document.body || f === retry)) (earlier.disabled ? winLabel : earlier).focus()
})
let drag: { x: number; dx: number } | null = null; let dragged = false
time.addEventListener('pointerdown', (e) => { if (e.button === 0 && !still()) { drag = { x: e.clientX, dx: 0 }; dragged = false } })
time.addEventListener('pointermove', (e) => {
  if (!drag) return
  drag.dx = e.clientX - drag.x
  if (Math.abs(drag.dx) > 3 && !dragged) { dragged = true; time.setPointerCapture?.(e.pointerId) }
  stage.style.transform = dragged ? `translateX(${drag.dx * 0.5}px)` : ''
})
const endDrag = () => {
  if (!drag) return
  const { dx } = drag; drag = null; stage.style.transform = ''
  const turn = time.clientWidth / 6
  if (dx > turn) void go(1); else if (dx < -turn && past) void go(-1)
  setTimeout(() => { dragged = false }) // the click that ends a drag opens no sheet
}
time.addEventListener('pointerup', endDrag); time.addEventListener('pointercancel', endDrag)
let wheel = 0
time.addEventListener('wheel', (e) => {
  if (still() || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return
  e.preventDefault(); wheel += e.deltaX
  if (wheel < -WHEEL) { wheel = 0; void go(1) } else if (wheel > WHEEL) { wheel = 0; if (past) void go(-1) }
}, { passive: false })

// ---- the open list (live): one row per request, a press opens its sheet ----
const listRows = new Map<string, HTMLButtonElement>()
function paintList(team: Team, now: number): void {
  const open = openRequests(team)
  openHead.textContent = `Open · ${open.length}`
  const shown = new Set((all ? open : open.slice(0, OPEN_SHOWN)).map((q) => q.id))
  const rows: El[] = []
  for (const g of openGroups(team)) {
    const mine = g.rows.filter((x) => shown.has(x.q.id))
    if (!mine.length) continue
    if (g.team != null) rows.push(teamHead(g.team))
    rows.push(...mine.map(({ q, from, to }) => listRow(q, from, to, now)))
  }
  for (const id of [...listRows.keys()]) if (!shown.has(id)) listRows.delete(id)
  if (openList.children.length !== rows.length || rows.some((r, i) => openList.children[i] !== r)) openList.replaceChildren(...rows)
  showAll.hidden = all || open.length <= OPEN_SHOWN
  showAll.textContent = `Show all ${open.length}`
  nothing.hidden = open.length > 0
}
const teamHeads = new Map<string, El>()
const teamHead = (t: string) => { let h = teamHeads.get(t); if (!h) { h = el('div', 'team-h', t); teamHeads.set(t, h) } return h }
function listRow(q: Request, from: string, to: string, now: number): HTMLButtonElement {
  let r = listRows.get(q.id)
  if (!r) {
    r = el('button', `row k-${q.kind}`); r.type = 'button'
    r.dataset.l = q.id
    r.setAttribute('aria-controls', 'sheet')
    r.addEventListener('click', () => { if (past) void go(0); showRequest(q.id) })
    listRows.set(q.id, r)
  }
  const t = el('span', 't'); t.append(dot(q.from), from, ' → ', dot(q.to), to)
  r.replaceChildren(el('i', '', MARK[q.kind]), t, el('span', 'a', ago(now - q.at)), el('span', 's', q.subject))
  r.title = `${q.from} → ${q.to} · ${q.kind}: ${q.subject}`
  return r
}

function paint(): void {
  const s = state
  paintCard(s)
  const p = problemOf(s)
  box.hidden = !p
  if (p) {
    box.className = `box ${p.tone}`
    boxTitle.textContent = p.title
    const [before, after] = p.mono ? p.body.split(p.mono) : [p.body]
    boxBody.replaceChildren(before, ...(p.mono ? [el('code', '', p.mono), after] : []))
    boxBody.hidden = !p.body
  }
  empty.hidden = !(s.status === 'loading' && !s.team)
  if (s.status === 'loading') empty.replaceChildren(el('div', '', 'Loading the team…'))
  const team = s.team
  live.hidden = !team?.lanes || s.status === 'missing' || s.status === 'update'
  if (live.hidden || !team) return
  live.classList.toggle('frozen', still())
  sumText.textContent = still() ? `Last known: ${summary(countsOf(team))}` : summary(countsOf(team))
  sumAge.textContent = `updated ${ago(Date.now() - team.at) === 'now' ? 'just now' : `${ago(Date.now() - team.at)} ago`}`
  const m = model()
  paintPager(m)
  if (m) paintLanes(m)
  paintList(team, still() ? team.at : Date.now())
}

function update(next: TeamState): void {
  state = next
  if (still() && past) { past = null; pastLanes = null; failed = false; dropLanes() } // ARI went away: back to its last live data
  paint() // a past window keeps its own lanes; the summary and the open list follow
  if (screen) paintDetail() // a bot's detail follows the data
}

// ---- detail screens: a bot, a work item; ← and Esc go back, to the row that opened it ----
type Screen = { kind: 'bot'; name: string } | { kind: 'item'; bot: string; number: number | null; title: string }
let screen: Screen | null = null
let opener: El | null = null
const back: { screen: Screen; opener: El | null }[] = []

function show(next: Screen, from: El): void {
  if (screen) back.push({ screen, opener })
  screen = next; opener = from
  main.hidden = true; detail.hidden = false
  paintDetail()
  detail.querySelector<El>('.back')?.focus()
}
function goBack(): void {
  const prev = back.pop()
  const to = opener
  screen = prev?.screen ?? null; opener = prev?.opener ?? null
  main.hidden = Boolean(screen); detail.hidden = !screen
  if (screen) paintDetail(); else paint()
  if (to?.isConnected) to.focus()
}
/** From a bot's last hour back to the lanes, with that request's sheet open. */
function toSheet(id: string): void {
  screen = null; opener = null; back.length = 0
  main.hidden = false; detail.hidden = true
  if (past) void go(0)
  paint(); showRequest(id); sheet.querySelector<El>('.x')?.focus()
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  if (screen) { e.preventDefault(); goBack() } else if (sheetId || listing || picked != null) { e.preventDefault(); closeSheet(sheet.contains(document.activeElement) || barAt(document.activeElement) === sheetId || (listing != null && moreAt(document.activeElement) === listing)) }
})

function bar(title: string | (string | Node)[]): El {
  const b = el('div', 'top'); const btn = el('button', 'back', '←'); btn.type = 'button'
  btn.setAttribute('aria-label', 'Back'); btn.addEventListener('click', goBack)
  const t = el('b'); t.append(...(Array.isArray(title) ? title : [title]))
  b.append(btn, t)
  return b
}
const h4 = (t: string) => el('h4', '', t)
function kv(pairs: [string, (string | Node)[] | string, string?][]): El {
  const dl = el('dl', 'kv')
  for (const [k, v, cls] of pairs) { const dd = el('dd', cls ?? ''); dd.append(...(Array.isArray(v) ? v : [v])); dl.append(el('dt', '', k), dd) }
  return dl
}

function paintDetail(): void {
  const team = state.team
  if (!screen) return
  const L = team?.lanes ?? null
  const name = screen.kind === 'bot' ? screen.name : screen.bot
  const b = team?.bots.find((x) => x.name === name)
  if (screen.kind === 'item') {
    const n = screen.number
    const it = b?.work?.find((i) => i.number === n) ?? { number: n, title: screen.title, status: '', text: '' }
    detail.replaceChildren(bar('Item'), el('div', 'subj', `${it.number != null ? `#${it.number} ` : ''}${it.title}`),
      kv([['Status', [el('span', `st-i st-${it.status}`), ITEM_STATUS[it.status] ?? it.status]], ['Bot', [...who(L, name)]], ...(it.text ? [['', it.text, 'muted'] as [string, string, string]] : [])]),
      openButton(b?.sid))
    return
  }
  const kids: Node[] = [bar([...who(L, name)])]
  if (b) {
    const line = el('div', 'line2'); if (b.lineKind === 'running') line.append(el('span', 'pulse')); line.append(b.line); kids.push(line)
    const work = b.work ?? []
    kids.push(h4(`Items · ${b.items.open} open`))
    if (!work.length) kids.push(el('div', 'muted', 'None'))
    for (const i of work) {
      const r = el('button', 'item'); r.type = 'button'
      r.append(el('span', `st-i st-${i.status}`), el('span', '', `${i.number != null ? `#${i.number} ` : ''}${i.title}`), el('span', 's', i.text))
      r.addEventListener('click', () => show({ kind: 'item', bot: name, number: i.number, title: i.title }, r))
      kids.push(r)
    }
    kids.push(h4('Last hour'))
    const hour = team ? lastHourOf(team, name) : []
    if (!hour.length) kids.push(el('div', 'muted', 'No messages'))
    for (const m of hour) {
      const r = el(m.request ? 'button' : 'div', `row k-${m.kind}`)
      if (r instanceof HTMLButtonElement) { r.type = 'button'; r.addEventListener('click', () => toSheet(m.request!)) }
      r.append(el('i', '', MARK[m.kind] ?? '·'), el('span', 't', m.text), el('span', 'a', m.age), el('span', 's', m.subject))
      kids.push(r)
    }
  }
  kids.push(openButton(b?.sid))
  detail.replaceChildren(...kids)
}

// ---- data and the clock: a live window is drawn again every 5 s; a past one, a hidden page: nothing runs ----
let timer: ReturnType<typeof setInterval> | undefined
function run(): void { if (!timer && !past && !document.hidden) timer = setInterval(() => { if (!screen) paint() }, PAINT_MS) }
function stop(): void { clearInterval(timer); timer = undefined }
document.addEventListener('visibilitychange', () => {
  document.documentElement.classList.toggle('paused', document.hidden)
  if (document.hidden) stop(); else { run(); if (!screen) paint() }
})
// the panel resized: its sizes (view.ts laneSizes, the name column) once it rests; live and past windows alike
let resting: ReturnType<typeof setTimeout> | undefined
new ResizeObserver(() => { clearTimeout(resting); resting = setTimeout(() => { axisKey = ''; if (!screen) paint() }, RESIZE_MS) }).observe(lanes)

orca.plugin.on('team.changed', update)
void orca.plugin.request('team.get').then(update, () => {})
void (async () => { // while this page is open the worker asks ARI every 15 s: keep one watch request open
  for (;;) {
    let pause = 1_000
    try { await orca.plugin.request('team.watch', undefined, { timeoutMs: 110_000 }) } catch { pause = 5_000 } // the worker is restarting
    await new Promise((r) => setTimeout(r, pause))
  }
})()
run()
