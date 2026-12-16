// The Team panel: a summary line, the Team view's swimlanes shrunk to the sidebar (one continuous strip, now at its
// right end), the requests still open, and detail screens for a bot and a work item. Each request is a box on the row
// of the bot it went to, labelled with its work's name (every box of one work reads the same; the sender is the dot at
// its start), as wide as its 8 px words whether it is open or closed (at most 120 px at a 320 px panel, up to 170 wider:
// view.ts laneSizes). Open, it is tinted in that bot's colour with a border, a tick inside its right end (pulsing while
// its bot is at it) and its age (" · 4h", warn from an hour); closed, grey. The asker's row says "waiting on …" while
// now is in view (a tap picks that work and scrolls to its box). Other messages are not drawn (the Team view dots them).
// A tap on a box (or Enter) picks its work: its boxes get ①②… and elbow lines, the rest dim, and the sheet under the
// lanes lists its steps over the tapped box's card (a step's row swaps the card). The same box again, ×, or Esc
// clears it. All from what the loaded hours brought (no request).
// Earlier time: scroll sideways (trackpad, a mouse drag, ‹ ›, ← →); End or "Now →" goes back. Only at the right end is
// it live (it follows now); scrolled back, nothing moves. Hours come an hour at a time (ARI's team-strip.js, copied):
// the one before is asked for once the scroll nears the loaded range's left end, at most 3 are kept, and only boxes
// near the view are drawn. The left end says "Loading…", "Couldn't load · Retry" or "Start".
// Real traffic (as in ARI's Team view, the same lane-layout.js with `keep`): idle stretches of 6 min fold to 28 px
// ("⋯8m"), across hours too; a row's crowd folds into "+N", a tap lists it in the sheet. The name column puts each
// team's name over its rows, which drop it.
// Data comes from the worker (src/worker.ts), which asks Agent Run Inspector; what to show is src/view.ts, the bar
// geometry ARI's own lane-layout.js. Motion: live, the strip is laid out again every 5 s; scrolled back, reduced
// motion and a hidden page are still.
// CSP rule as in ARI: no style attributes, only CSSOM (el.style.x).
import type { Lanes, Request, System, Team, TeamState, TeamWindow } from './protocol'
import { ARI_VERSION, countsOf, summary } from './text'
import { axisKeep, barLayout, chainPaths, circled, cleanTitle, clearLabels, fitText, homeOf, keepFocus, laneRows, laneTaken, openTitle, textW, waitLayout, type Bar, type More } from './lane-layout.js'
import { addLive, addSlot, atStart, clock, day, liveFrom, liveOnly, mergeParts, openNow, range, roundTimes, stripAxis, tickStep, timeAt, trim, trimLive, wantEarlier, wantLater, type Strip } from './team-strip.js'
import { ago, BAR, boxesOf, CONNECTED_MS, EDGE, edgeAt, installCard, type Card, BCW, botStates, LOAD_WARN, loadMax, RES_SPAN, resLine, resPath, resPoints, resValue, type ResKey, type Measure, busyOf, cardOf, focusAfter, hm, ITEM_STATUS, labelText, LANE_GAP, laneArgs, laneTop, lastHourOf, listAfter, liveSince, liveWindow, nameColW, nameIn, nameRows, OPEN_SHOWN, openGroups, openParts, openRequests, stageLine, stageSheet, barState, problemOf, rangeLabel, ROW, updateNotice, SPAN, STATE_WORDS, storyOf, waitAt } from './view'

const SVG = 'http://www.w3.org/2000/svg'
import { workerBoxes, workerDescription, workerRows, workerSuffix } from './team-strip.js'
const HEAD = 18; const DIVIDER = 14 // px (the Designer's rules; a row, its bars and lanes: view.ts ROW, BAR, LANE_GAP)
const CW = 6.2 // px a character of the axis and "waiting on …" (textW; a bar's 8 px words: view.ts BCW)
const RESIZE_MS = 120 // a panel being resized is drawn again once it rests
const PAINT_MS = 5_000
const WAIT_W = 150 // px: "waiting on …" at most, then cut with …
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
/** A box's words measured in their font (canvas measureText, cached), as the Team view does: panel.css .bt, 8 px,
 *  500, an open box's (.on) 650. Without a canvas, BCW a character. */
let ctx: CanvasRenderingContext2D | null | undefined; const widths = new Map<string, number>()
function measurer(): Measure | undefined {
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return undefined
  const family = getComputedStyle(document.body).getPropertyValue('--orca-font-sans').trim() || 'system-ui, sans-serif'
  return (s, q) => {
    const font = `${q.win ? 650 : 500} 8px ${family}`; const k = `${font}\n${s}`
    let w = widths.get(k)
    if (w === undefined) { if (widths.size > 5000) widths.clear(); ctx!.font = font; w = ctx!.measureText(s).width; widths.set(k, w) }
    return w
  }
}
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
const cardNote = el('div', 'nt')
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
/** Copy: the worker puts the commands on the clipboard (`ari`: only the service step). */
async function copyCommands(btn: HTMLButtonElement, lines: El, ari: boolean) {
  let ok = false
  try { ok = (await orca.plugin.request('install.copy', { ari })).ok } catch { /* below */ }
  if (!ok) { getSelection()?.selectAllChildren(lines); return } // ponytail: no clipboard: the lines selected, for ⌘C
  btn.textContent = 'Copied'; clearTimeout(copied)
  copied = setTimeout(() => { btn.textContent = 'Copy' }, 1_500)
}
copy.addEventListener('click', () => void copyCommands(copy, cmdLines, Boolean(state.install?.ari)))
check.addEventListener('click', () => void orca.plugin.request('install.check').catch(() => {}))

// ---- the "Update available" strip (view.ts updateNotice): one quiet line, the commands behind Show, × per paired version ----
let gone = '' // the ARI_VERSION × hid in this panel, before the worker's state says so (no browser storage: an opaque-origin frame throws on it)
const upd = el('div', 'upd'); upd.hidden = true
const updLine = el('div', 'ul'); const updText = el('span', 'ut')
const updShow = el('button', 'link us', 'Show'); updShow.type = 'button'; updShow.setAttribute('aria-expanded', 'false')
const updX = el('button', 'ux', '×'); updX.type = 'button'; updX.setAttribute('aria-label', 'Dismiss update notice')
const updCmds = el('div', 'cmd'); updCmds.id = 'upd-cmds'; updCmds.hidden = true; updShow.setAttribute('aria-controls', updCmds.id)
const updCopy = el('button', 'cp', 'Copy'); updCopy.type = 'button'; const updLines = el('div')
updCmds.append(updCopy, updLines); updLine.append(updText, updShow, updX); upd.append(updLine, updCmds)
let updKey = ''
updShow.addEventListener('click', () => {
  const open = updCmds.hidden
  updCmds.hidden = !open; updShow.textContent = open ? 'Hide' : 'Show'; updShow.setAttribute('aria-expanded', String(open))
})
updX.addEventListener('click', () => { // no animation: nothing under it jumps twice
  gone = ARI_VERSION; upd.hidden = true
  sum.focus() // not the page body: the summary right under where it was
  void orca.plugin.request('update.dismiss').catch(() => {}) // the worker keeps it (storage:own)
})
updCopy.addEventListener('click', () => void copyCommands(updCopy, updLines, false))
/** "available" goes when the line overflows, measured: version strings vary ("0.33.6-rc.1"). */
function fitUpd() {
  if (upd.hidden) return
  upd.classList.remove('short')
  if (updText.scrollWidth > updText.clientWidth) upd.classList.add('short')
}
new ResizeObserver(fitUpd).observe(upd)

/** A command's words, each kept whole when it wraps: never "agent-" / "inspector". */
/** The note: its lead, one path a line (a break only after a / or a .), then how to remove it. */
function paintNote(n: Card['note']) {
  if (!n) { cardNote.replaceChildren(); return }
  const path = (p: string) => {
    const bits = p.split(/(?<=[/.])/)
    if (bits.length > 1 && bits.at(-2)!.endsWith('.')) bits.push(bits.pop()!.replace(/^/, bits.pop()!)) // "service.json" whole, never ".json" alone
    const d = el('div', 'p'); d.append(...bits.flatMap((x, i) => [...(i ? [el('wbr')] : []), el('span', 'w', x)])); return d
  }
  const rm = el('div', 'rm', 'To remove: '); rm.append(el('code', '', n.remove[0]), ', then ', el('code', '', n.remove[1]))
  cardNote.replaceChildren(el('div', '', n.lead), ...n.paths.map(path), rm)
}
function whole(l: string) { return l.split(' ').flatMap((w, i) => [...(i ? [' '] : []), el('span', 'w', w)]) }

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
  cardLabel.replaceChildren(...whole(c.label ?? '')); paintNote(c.note)
  tail.replaceChildren(...(c.tail ?? []).map((l) => el('div', '', l)))
  if (c.button) {
    cardBtn.textContent = c.button.text
    cardBtn.classList.toggle('q', c.button.quiet)
    if (c.button.act) cardBtn.removeAttribute('aria-disabled'); else cardBtn.setAttribute('aria-disabled', 'true')
  }
  if (c.commands) {
    cmdLines.replaceChildren(...c.commands.map((l) => { const d = el('div'); d.append(el('span', 'd', '$ '), ...whole(l)); return d }))
  }
  const parts: El[] = c.kind === 'done' ? [cardOk]
    : c.kind === 'running' ? [cardHead, pbar, cardLabel, tail, cardBtn]
    : c.kind === 'failed' ? [cardHead, cardBody, tail, ...(c.copyFirst ? [cmds, cardBtn] : [cardBtn, cmds]), cardNote]
    : c.kind === 'nonode' ? [cardHead, cardBody, cmds, check, cardNote]
    : [cardHead, cardBody, cardBtn, cmds, cardNote]
  if (parts.length !== card.children.length - 1 || parts.some((p, i) => card.children[i] !== p)) card.replaceChildren(...parts, say)
  // what a screen reader hears: the step and the result, never each output line
  const words = c.kind === 'running' ? `Installing, step ${c.stepOf}` : c.kind === 'idle' ? '' : c.kind === 'failed' ? `${c.title.slice(2)}. ${c.body}` : c.title
  if (say.textContent !== words) say.textContent = words
  if (was?.kind !== c.kind) { // the new primary control (none while running: the button keeps focus, locked)
    if (c.kind === 'failed') (c.copyFirst ? copy : cardBtn).focus()
  }
}
const live = el('div', 'live') // what goes .45 and still when the data is old
const sum = el('div', 'sum'); sum.tabIndex = -1; const sumText = el('b'); const sumAge = el('span'); sum.append(sumText, sumAge) // focusable from script: where × leaves focus
// ---- this computer's load (ARI 0.33.7+, only while this panel shows): three tiles, a tap opens three 15 min graphs ----
const SPARK = { w: 100, h: 16 } // the tile graph's viewBox: stretched to the tile (preserveAspectRatio none), 16 px tall
const RES_NARROW = 180 // px of tiles (a panel of about 200): MEM goes, two columns
const res = el('button', 'res'); res.type = 'button'; res.hidden = true; res.setAttribute('aria-haspopup', 'dialog')
const resParts = (['cpu', 'mem', 'load'] as const).map((k) => {
  const g = el('span', `rg r-${k}`); const v = el('b')
  const sp = svgEl('svg', { class: 'sp', viewBox: `0 0 ${SPARK.w} ${SPARK.h}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }) as SVGSVGElement
  const ref = k === 'load' ? svgEl('line', { class: 'ref', x1: 0, x2: SPARK.w }, sp) : null // the dashed 20, from a load of 20
  const line = svgEl('path', {}, sp)
  g.append(el('span', 'k', k === 'mem' ? 'MEM' : k.toUpperCase()), v, sp)
  res.append(g)
  return { k, g, v, line, ref }
})
res.addEventListener('click', () => openRes())
res.addEventListener('blur', () => res.classList.remove('quiet')) // .quiet: back from a sheet closed by a pointer, no ring
res.addEventListener('keydown', () => res.classList.remove('quiet'))
function fitRes(): void { // tiles shrink with the panel and keep their graphs; below about 200 px MEM goes (CPU and LOAD stay)
  if (!res.hidden) res.classList.toggle('nm', res.clientWidth < RES_NARROW)
}
new ResizeObserver(fitRes).observe(res)
function paintRes(sys: System | undefined): void {
  res.hidden = !sys
  if (!sys) { if (!rsheet.hidden) closeRes(); return }
  const l = resLine(sys)
  for (const p of resParts) {
    p.v.textContent = l[p.k]
    p.line.setAttribute('d', resPath(resPoints(sys, p.k), sys.t, SPARK.w, SPARK.h))
  }
  resParts[2].g.classList.toggle('warn', l.warn)
  const ry = (SPARK.h - 1 - Math.min(1, LOAD_WARN / loadMax(sys)) * (SPARK.h - 2)).toFixed(1)
  resParts[2].ref?.setAttribute('y1', ry); resParts[2].ref?.setAttribute('y2', ry)
  res.setAttribute('aria-label', `This computer: CPU ${l.cpu}, memory ${l.mem}, load ${l.load}. Show the last 15 minutes`)
  fitRes()
  if (!rsheet.hidden) fillRes()
}

// the sheet: over the panel, a 55% scrim; × or Esc closes it, focus back on the line
const scrim = el('div', 'scrim'); scrim.hidden = true; scrim.addEventListener('click', () => closeRes(true, true))
const rsheet = el('div', 'rsheet'); rsheet.hidden = true; rsheet.id = 'res-sheet'
rsheet.setAttribute('role', 'dialog'); rsheet.setAttribute('aria-modal', 'true'); rsheet.setAttribute('aria-label', 'This computer, last 15 min')
res.setAttribute('aria-controls', 'res-sheet')
const rsX = el('button', 'x', '×'); rsX.type = 'button'; rsX.setAttribute('aria-label', 'Close'); rsX.addEventListener('click', (e) => closeRes(true, e.detail > 0)) // detail 0: Enter or Space
const rsHead = el('div', 'rh'); rsHead.append(el('b', '', 'This computer'), el('span', 'mono', 'last 15 min'), rsX)
const GH = 46 // px a graph's height
const graphs = el('div', 'graphs'); graphs.tabIndex = 0; graphs.setAttribute('aria-label', 'CPU, memory and load, last 15 minutes: ← → move the pointer')
const charts = (['cpu', 'mem', 'load'] as const).map((k) => {
  const box = el('div', `gr r-${k}`)
  const lab = el('div', 'gl'); const at = el('span', 'mono'); lab.append(el('span', 'mono', k === 'cpu' ? 'CPU' : k === 'mem' ? 'MEM' : 'LOAD (1 min)'), at)
  const svg = svgEl('svg', { class: 'gs', height: GH, 'aria-hidden': 'true' }) as SVGSVGElement
  const area = svgEl('path', { class: 'ga' }, svg); const line = svgEl('path', { class: 'gline' }, svg)
  const ref = k === 'load' ? svgEl('line', { class: 'gref' }, svg) : null
  const ptr = svgEl('line', { class: 'gp', y1: 0, y2: GH }, svg); const knob = svgEl('circle', { class: 'gk', r: 3 }, svg)
  box.append(lab, svg)
  return { k: k as ResKey, box, at, svg, area, line, ref, ptr, knob }
})
const axis = el('div', 'gx mono'); const ax0 = el('span'); const ax1 = el('span'); axis.append(ax0, ax1, el('span', '', 'now'))
graphs.append(...charts.map((c) => c.box), axis)
const botsHead = el('div', 'bh'); const botsList = el('div', 'bl')
rsheet.append(rsHead, graphs, botsHead, botsList)
root.append(scrim, rsheet)
let resAt: number | null = null // the pointer's time; null: the newest sample
function fillRes(): void {
  const sys = state.system
  if (!sys) { closeRes(); return }
  const W = Math.max(100, graphs.clientWidth); const end = sys.t
  const hist = sys.history.filter((h) => h.t > end - RES_SPAN)
  const near = resAt == null ? hist.at(-1) : hist.reduce((a, h) => (Math.abs(h.t - resAt!) < Math.abs(a.t - resAt!) ? h : a), hist[0])
  const x = (t: number) => ((t - (end - RES_SPAN)) / RES_SPAN) * W
  for (const c of charts) {
    c.svg.setAttribute('width', String(W)); c.svg.setAttribute('viewBox', `0 0 ${W} ${GH}`)
    const pts = resPoints(sys, c.k)
    c.line.setAttribute('d', resPath(pts, end, W, GH)); c.area.setAttribute('d', resPath(pts, end, W, GH, true))
    const max = c.k === 'load' ? loadMax(sys) : 1
    const y = (v: number) => GH - 1 - Math.min(1, v / max) * (GH - 2)
    if (c.ref) { const ry = y(LOAD_WARN).toFixed(1); for (const [a, v] of [['x1', 0], ['x2', W], ['y1', ry], ['y2', ry]]) c.ref.setAttribute(String(a), String(v)) }
    if (c.k === 'load') c.box.classList.toggle('warn', sys.load[0] >= LOAD_WARN)
    const v = near ? near[c.k] : null
    if (near && v != null) {
      const px = x(near.t).toFixed(1); c.ptr.setAttribute('x1', px); c.ptr.setAttribute('x2', px)
      c.knob.setAttribute('cx', px); c.knob.setAttribute('cy', y(v).toFixed(1)); c.ptr.removeAttribute('display'); c.knob.removeAttribute('display')
    } else { c.ptr.setAttribute('display', 'none'); c.knob.setAttribute('display', 'none') }
    const shown = near ? v : c.k === 'cpu' ? sys.cpu : c.k === 'mem' ? sys.mem.used : sys.load[0]
    c.at.textContent = near ? `${hm(near.t)} · ${resValue(c.k, v)}` : resValue(c.k, shown)
    c.at.classList.toggle('warn', c.k === 'load' && (shown ?? 0) >= LOAD_WARN) // the value it reads, as the LOAD tile
  }
  ax0.textContent = hm(end - RES_SPAN); ax1.textContent = hm(end - RES_SPAN / 2)
  const team = state.team
  const b = team ? botStates(team) : null
  botsHead.textContent = b ? `Bots · ${b.counts.working} working · ${b.counts.waiting} waiting · ${b.counts.idle} idle` : 'Bots'
  const key = JSON.stringify(b?.groups ?? [])
  if (botsList.dataset.k === key) return
  botsList.dataset.k = key
  keepFocus(botsList, () => botsList.replaceChildren(...(b?.groups ?? []).flatMap((g) => [...(g.team ? [el('div', 'bt-team', g.team)] : []), ...g.bots.map((x) => {
    const r = el('button', 'br'); r.type = 'button'; r.dataset.f = x.name
    const n = el('span', 'n'); const d = el('span', `dot c-${x.color}`); d.setAttribute('aria-hidden', 'true'); n.append(d, x.label)
    r.append(n, el('span', `s mono ${x.state}`, x.text))
    r.addEventListener('click', () => { closeRes(false); show({ kind: 'bot', name: x.name }, res) })
    return r
  })])))
}
function resPointer(t: number | null): void { resAt = t; fillRes() }
graphs.addEventListener('pointermove', (e) => {
  const sys = state.system; if (!sys) return
  const r = graphs.getBoundingClientRect()
  resPointer(sys.t - RES_SPAN + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * RES_SPAN)
})
graphs.addEventListener('pointerleave', () => resPointer(null))
graphs.addEventListener('keydown', (e) => {
  const sys = state.system; if (!sys || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
  e.preventDefault()
  const ts = sys.history.filter((h) => h.t > sys.t - RES_SPAN).map((h) => h.t); if (!ts.length) return
  const i = resAt == null ? ts.length - 1 : ts.findIndex((t) => t >= resAt!)
  const j = Math.min(ts.length - 1, Math.max(0, (i < 0 ? ts.length - 1 : i) + (e.key === 'ArrowLeft' ? -1 : 1)))
  resPointer(j === ts.length - 1 ? null : ts[j])
})
function openRes(): void {
  if (!state.system) return
  resAt = null; scrim.hidden = false; rsheet.hidden = false; main.inert = true; detail.inert = true; res.setAttribute('aria-expanded', 'true')
  fillRes(); rsX.focus()
}
function closeRes(refocus = true, pointer = false): void {
  if (rsheet.hidden) return
  scrim.hidden = true; rsheet.hidden = true; main.inert = false; detail.inert = false; res.setAttribute('aria-expanded', 'false'); resAt = null
  if (refocus && !res.hidden) { res.classList.toggle('quiet', pointer); res.focus() }
}
new ResizeObserver(() => { if (!rsheet.hidden) fillRes() }).observe(rsheet)

// the header: ‹ range [Now →] › (the Team view's, "Now →" for space)
const pager = el('div', 'pager')
const earlier = el('button', 'page', '‹'); earlier.type = 'button'; earlier.setAttribute('aria-label', 'Earlier')
const winLabel = el('span', 'win')
const toNow = el('button', 'now', 'Now →'); toNow.type = 'button'
const later = el('button', 'page', '›'); later.type = 'button'; later.setAttribute('aria-label', 'Later')
pager.append(earlier, winLabel, toNow, later)
const lanes = el('div', 'lanes')
const names = el('div', 'names')
const time = el('div', 'time'); time.tabIndex = 0; time.setAttribute('aria-label', 'Team lanes: ← → scroll, End back to now')
const stage = el('div', 'stage') // as wide as the loaded hours: what scrolls
const svg = svgEl('svg', { class: 'svg' }) as SVGSVGElement
const hide = { 'aria-hidden': 'true' } // only the bars, "waiting on …" and Retry are for a screen reader: buttons
const gFold = svgEl('g', hide, svg); const gAxis = svgEl('g', hide, svg)
const gChain = svgEl('g', hide, svg); const gBars = svgEl('g', {}, svg) // the picked work's connectors, under its bars
const gLeft = svgEl('g', hide, svg) // a picked step's number left of its box when its words didn't fit
const gWaitText = svgEl('g', {}, svg) // "waiting on …": a button over any bar it crosses
const gEdge = svgEl('g', {}, svg) // the loaded range's left end: loading, Retry, the start of ARI's records
const glow = el('div', 'glow') // the open boxes' ticks: HTML boxes (an animated SVG element repaints its whole SVG)
stage.append(svg, glow); time.append(stage); lanes.append(names, time)
const noneText = el('div', 'none-lanes')
const sheet = el('div', 'sheet'); sheet.id = 'sheet'; sheet.hidden = true
sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Request detail')
const openHead = el('h4'); const openList = el('div', 'list'); const showAll = el('button', 'more'); showAll.type = 'button'
const nothing = el('div', 'none', 'Nothing open')
// "Likely done N": the open requests whose receiver went quiet 30 min with no reply, folded under the list
const likelyBtn = el('button', 'likely-h'); likelyBtn.type = 'button'; likelyBtn.setAttribute('aria-expanded', 'false'); likelyBtn.setAttribute('aria-controls', 'likely')
const likelyList = el('div', 'list likely'); likelyList.id = 'likely'; likelyList.hidden = true
live.append(sum, res, pager, lanes, noneText, sheet, openHead, openList, showAll, nothing, likelyBtn, likelyList, openButton())
main.append(upd, box, card, empty, live)

let all = false // "Show all N" pressed
showAll.addEventListener('click', () => { all = true; paint() })
let likelyOpen = false
likelyBtn.addEventListener('click', () => { likelyOpen = !likelyOpen; paint() })

// ---- the loaded hours (team-strip.js): the live part (ARI's polls, from the seam once an earlier hour is in) and at
// most CAP hours in all, each fetched once by team.window ----
type Win = { from: number; to: number }
let strip: Strip = liveOnly()
let liveM: Lanes | null = null // the live part
let follow = true // at the right end while live: follows now
let busyFetch = false; let loading: Win | null = null; let failed: Win | null = null; let retrying = false
const still = () => state.status !== 'ok' // off or sign-in: the last data, dimmed and frozen at its own time
const nowT = () => (still() ? state.team!.at : Date.now())
/** The live part again from the newest poll: the last hour, or every poll since the seam merged (view.ts liveSince). */
function liveModel(now: number): void {
  const L = state.team?.lanes
  liveM = L ? (strip.seam == null ? liveWindow(L, now) : liveSince(liveM, L, now, liveFrom(strip, now))) : null
}
/** The loaded hours merged (the live part slid to `now`): what is drawn. Past CAP, the far ones a view or more out of
 *  view go (twice the prefetch's half view: no back and forth). */
function model(): Lanes | null {
  const now = nowT()
  if (follow && !still()) { const t = trimLive(strip, now); if (t !== strip) { strip = t; dropLanes() } }
  liveModel(now)
  if (!liveM) return null
  if (lay && time.clientWidth === lay.vw) { // laid out at another width (a resize): the scroll says nothing yet
    const sl = time.scrollLeft; const vw = lay.vw
    const a = sl - vw > lay.L ? timeAt(lay.X, lay.from, lay.to, sl - vw) : -Infinity; const b = !follow && sl + 2 * vw < lay.R ? timeAt(lay.X, lay.from, lay.to, sl + 2 * vw) : Infinity // following: the live part stays
    strip = trim(strip, a, b, now)
  }
  if (!strip.live) follow = false
  const { from, to } = range(strip, now)
  const m = mergeParts([...strip.past.map((p) => p.model), ...(strip.live ? [liveM] : [])], { from, to, live: strip.live && !still() }, now)
  return { ...m, rows: liveM.rows }
}
let shownModel: Lanes | null = null // the last one drawn: the sheet and the lists read it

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

// The SVG keeps its elements by key and only moves what moved: a 5 s repaint or a scroll rebuilds nothing that stayed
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
function dropLanes(): void { // the hours left: nothing of them stays (the sheet closes when its request went)
  for (const n of kept.values()) n.remove()
  kept.clear(); lay = null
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
    b.firstElementChild!.className = `dot c-${hueOf(r.name)}${busyOf(state.team, r.name) ? ' working' : ''}`
    b.lastElementChild!.textContent = r.label
    const suffix = workerSuffix(r.workerCount, document.documentElement.clientWidth)
    if (suffix) b.lastElementChild!.append(el('span', 'worker-count', suffix))
    b.title = r.name + workerSuffix(r.workerCount, 320); b.setAttribute('aria-label', b.title)
    b.style.top = `${ys[i] - ROW / 2}px`
    kids.push(b)
    if (r.divider) {
      const t = el('div', 'team', r.team); t.style.top = `${ys[i] - ROW / 2 - DIVIDER}px`; kids.push(t)
    }
  })
  if (names.children.length !== kids.length || kids.some((k, i) => names.children[i] !== k)) names.replaceChildren(...kids)
}

type Wait = { row: string; id: string; yt: number; text: string }
type Lay = {
  from: number; to: number; k: number; L: number; R: number; W: number; vw: number; X: (t: number) => number; fx: ReturnType<typeof stripAxis>
  ys: number[]; height: number; y: Map<string, number>; byId: Map<string, Request>; bars: Bar[]; more: More[]; geo: number[]
  drop: Set<string>; open: Map<string, { tail: string; warn: boolean }>; waits: Wait[]; mw: (s: string, win: boolean) => number; live: boolean; none: boolean
}
let lay: Lay | null = null
const inWork = (q: { work?: string }) => picked != null && q.work === picked

/** The names, then the strip laid out (`lay`) and what is near the view drawn. */
function paintLanes(m: Lanes): void {
  const rows = nameRows(m.rows).map(row => ({ ...row, workerHeight: workerRows((m.workers ?? []).filter(worker => worker.bot === row.name)).height }))
  const { ys, height } = laneRows(rows, { row: ROW, head: HEAD, divider: DIVIDER })
  lanes.style.height = `${height}px`
  const nw = nameColW(rows.map((row) => row.label + workerSuffix(row.workerCount, document.documentElement.clientWidth)))
  names.style.width = `${nw - 2}px`; time.style.marginLeft = `${nw}px`
  paintNames(rows, ys)
  shownModel = m
  layout(m, ys, height); draw()
  if (picked != null && !m.requests.some((q) => q.work === picked)) { picked = null; closeSheet(); paintLanes(m); return } // the work left the loaded hours
  if (listing && !mores.has(listing)) { // drawn at another size: the "+N" now holding its requests, its list kept open
    const k = listAfter(listing, listIds, mores)
    if (k) { listing = k; kept.get(k)?.classList.add('hot') }
  }
  if (listing) { if (mores.has(listing)) fillList(); else { const inside = sheet.contains(document.activeElement); const id = listIds[0]; closeSheet(); if (inside && id) (homeOf(id, mores, kept) as El | undefined)?.focus() } } else if (sheetId) { if (m.requests.some((q) => q.id === sheetId)) fillSheet(); else closeSheet() }
}

/** The strip laid out: its axis at a fixed px a ms (the view's width an hour of activity, ARI's team-strip.js
 *  stripAxis), every box and "+N". The scroll keeps its place by a time: what was in the middle stays there (or the
 *  right end, following). */
function layout(m: Lanes, ys: number[], height: number): void {
  const vw = time.clientWidth
  if (!vw) { lay = null; return }
  const anchor = lay && !follow ? timeAt(lay.X, lay.from, lay.to, time.scrollLeft + vw / 2) : null
  const now = nowT(); const { from, to } = m.window
  const k = (vw - 6) / SPAN
  const times = [...m.requests.flatMap((q) => [q.at, q.end ?? q.at]), ...m.dots.map((d) => d.at), ...(m.workers ?? []).flatMap(worker => [worker.at, worker.end])]
  const L = Math.max(2, vw - 4 - stripAxis(times, { from, to, k }).width) // less than a view's worth: kept at the right, now at its edge
  const fx = stripAxis(times, { from, to, k, left: L })
  const X = fx.x; const R = L + fx.width; const W = R + 4
  const y = new Map(m.rows.map((r, i) => [r.name, ys[i]]))
  const byId = new Map(m.requests.map((q) => [q.id, q]))
  const PW = document.documentElement.clientWidth
  // ponytail: no faint dots for other messages (ARI's Team view has them): at 30 px a row they fell in the lower bar
  // lane and read as stray bar ends; a dot under the lanes is the Designer's alternative if they are missed
  // the Team view's layout and rules (`keep`); only the sizes differ: 8 px words, maxW and drift from the panel's width.
  // An open request is a box as wide as its words too (view.ts boxesOf), never stretched to now.
  const measure = measurer(); const mw = (s: string, win: boolean) => textW(s, BCW, measure && ((t) => measure(t, { win })))
  const { reqs, open } = boxesOf(m.requests.filter((q) => y.has(q.to) && y.has(q.from)), { x: X, from, to, right: R, now, W: PW, picked, measure })
  const laid = barLayout(reqs, { x: X, left: L, right: R, ...laneArgs(PW, measure) })
  const bars = laid.bars.map((b) => (b.text || !inWork(byId.get(b.id)!) ? b : { ...b, text: circled(byId.get(b.id)!.step ?? 1), place: 'left' as const })) // a picked step keeps its number
  // "waiting on …" at the asker's row's right end (now), text only, live; over the lower lane, or the upper one when a
  // bar is there, or left out (the open list says it)
  const waits: Wait[] = []
  const boxes: { x0: number; x1: number; y0: number; y1: number; win: boolean; what?: string }[] = []
  if (m.window.live) {
    for (const wt of waitLayout(m.requests.filter((q) => openNow(q, now) && q.stage?.kind !== 'likely-done'), { x: X, left: L })) {
      if (!y.has(wt.row)) continue
      let text = fitText(`waiting on ${wt.names.map((n) => nameIn(m.rows, m.rows.find((r) => r.name === wt.row)?.team ?? null, n)).join(', ')}`, Math.min(R - L - 4, WAIT_W), CW)
      const x0 = R - 4 - textW(text, CW); const x1 = R - 4
      const lane = (n: number) => laneTaken([...bars, ...laid.more], wt.row, n, x0, x1)
      let yt = waitAt(y.get(wt.row)!).text // its words under the upper lane's, never over them
      if (text && lane(1)) { if (lane(0)) text = ''; else yt = y.get(wt.row)! - LANE_GAP / 2 - BAR / 2 + 3.5 }
      if (text) { waits.push({ row: wt.row, id: wt.lines.at(-1)!.id, yt, text }); boxes.push({ x0, x1, y0: yt - 10, y1: yt + 2, win: true }) }
    }
  }
  // labels that would cross: "waiting on …", open work and the picked work's win, a closed box's words give way (its sheet says them)
  const geo = bars.map((b) => {
    const top = laneTop(y.get(b.row)!, b.lane)
    const tw = mw(b.text + b.tail, open.has(b.id))
    if (b.text) boxes.push({ x0: b.place === 'left' ? b.x0 - 5 - tw : b.x0 + 13, x1: b.place === 'left' ? b.x0 - 5 : b.x0 + 13 + tw, y0: top, y1: top + BAR, win: open.has(b.id) || inWork(byId.get(b.id)!), what: `${b.id}:text` })
    return top
  })
  const drop = new Set<string>()
  clearLabels(boxes).forEach((kp, i) => { if (!kp && boxes[i].what) drop.add(boxes[i].what!) })
  mores.clear(); for (const g of laid.more) mores.set(`m:${g.row}:${g.ids[0]}`, g.ids)
  lay = { from, to, k, L, R, W, vw, X, fx, ys, height, y, byId, bars, more: laid.more, geo, drop, open, waits, mw, live: m.window.live, none: !m.requests.length && !m.dots.length && !m.workers?.length }
  svg.setAttribute('width', String(W)); svg.setAttribute('height', String(height)); svg.setAttribute('viewBox', `0 0 ${W} ${height}`)
  stage.style.width = `${W}px`; stage.style.height = `${height}px`
  const want = follow ? W - vw : anchor != null ? X(anchor) - vw / 2 : time.scrollLeft
  if (Math.abs(want - time.scrollLeft) > 0.5) { time.scrollLeft = want; if (aim != null) glide(aim) } // a smooth scroll under way goes on to its time
}

// Draw what is near the visible range (a quarter view each side) from `lay`: a scroll moves no box, it only adds the
// ones coming into view and drops the ones gone far out of it.
function draw(): void {
  const m = shownModel
  if (!lay || !m) return
  const { L, R, X, fx, ys, height, y, byId, bars, geo, drop, open, from, to, mw } = lay
  const sl = time.scrollLeft; const vw = time.clientWidth
  const near = (x0: number, x1: number) => x1 >= sl - vw / 4 && x0 <= sl + 1.25 * vw
  const seen = (x0: number, x1: number) => x1 >= sl && x0 <= sl + vw
  const isLive = lay.live; const now = nowT()
  used = new Set()
  ys.forEach((center, index) => {
    const bottom = center + ROW / 2 + workerRows((m.workers ?? []).filter(worker => worker.bot === m.rows[index].name)).height
    at(gAxis, `h:${index}`, 'line', { x1: 0, x2: R, y1: bottom, y2: bottom, class: 'base' })
  })
  workerDetails.clear()
  for (const box of workerBoxes(m, y, X, ROW, true)) {
    const { key, left, top, width, height, more, active, details } = box
    workerDetails.set(key, details.map(workerDescription))
    const group = at(gBars, key, 'g', { class: `worker c-${hueOf(box.bot)}${more ? ' overflow' : active ? ' active' : ''}`, 'data-worker': key,
      transform: `translate(${left} ${top})`, tabindex: 0, role: 'button', 'aria-label': more ? `${box.bot} workers` : workerDescription(details[0]) })
    at(group, `${key}:box`, 'rect', { width, height, rx: 3 })
    if (active) at(group, `${key}:tick`, 'rect', { class: 'tick', x: width - 2, width: 2, height })
    if (box.text) at(group, `${key}:label`, 'text', { x: 3, y: 7 }, box.text)
  }
  if (workerKey) fillWorkers(workerKey)
  // the axis: a band with "⋯8m" for each fold, a line and the time at each round time, now (or the end) at the end
  fx.folds.forEach((f, i) => { if (near(f.x0, f.x1)) at(gFold, `f:${i}:${f.a}`, 'rect', { x: f.x0 + 2, y: HEAD - 4, width: Math.max(0, f.x1 - f.x0 - 4), height: height - HEAD + 2, rx: 3, class: 'fold' }) })
  type Tick = { kind: 'end' | 'time' | 'fold'; x0: number; x1: number; key: string; x?: number; anchor?: string; cls?: string; text?: string; skip?: boolean }
  const endT = isLive ? 'now' : clock(to)
  const tk: Tick[] = [{ kind: 'end', x0: R - textW(endT, CW), x1: R, key: 'end', x: R, anchor: 'end', cls: 'axis', text: endT }]
  // the loaded range's left end: loading the hour before (dashed), it failed (Retry), or ARI's first record (solid)
  const edge = loading && loading.to <= from ? 'load' : failed && failed.to <= from ? 'fail' : atStart(strip, now) ? 'start' : null
  if (edge) {
    const text = edge === 'load' ? EDGE.loading : edge === 'fail' ? EDGE.failed : EDGE.start
    at(gEdge, 'e:l', 'line', { x1: L, x2: L, y1: 2, y2: height - 2, class: `ledge ${edge}` })
    const tw = textW(text, CW); const retryShown = edge === 'fail' || (edge === 'load' && retrying) // pressed, Retry stays (busy) while the hour loads: focus stays on it
    // its words only when whole in view ("art" read as a word); a focused Retry stays whole, pinned at the view's left edge
    const e = edgeAt(L, sl, tw, retryShown, retryShown && document.activeElement === kept.get('e:r'))
    const rw = textW(EDGE.retry, CW)
    if (e.text != null || e.retry != null) tk.push({ kind: 'end', x0: e.text != null ? L : e.retry! - 2, x1: (e.retry != null ? e.retry + rw : L + 4 + tw) + 2, key: 'e:t', skip: true })
    if (e.text != null) at(gEdge, 'e:t', 'text', { x: e.text, y: HEAD - 7, class: `ledge-t ${edge}` }, text)
    if (e.retry != null) {
      const rx = e.retry
      at(gEdge, 'e:r', 'text', { x: rx, y: HEAD - 7, class: `ledge-r${loading ? ' busy' : ''}`, role: 'button', tabindex: 0, 'aria-disabled': String(Boolean(loading)), 'aria-label': 'Retry the hour before' }, EDGE.retry)
      at(gEdge, 'e:rr', 'rect', { x: rx - 2, y: HEAD - 16, width: textW(EDGE.retry, CW) + 4, height: 12, rx: 2, class: 'ledge-ring' }) // after Retry: its focus ring (CSS +)
    }
  }
  for (const r of roundTimes(from, to, tickStep(lay.k))) {
    const f = fx.folds.find((g) => g.a < r.t && r.t < g.b)
    if (f && !r.midnight) continue // inside a fold: its band, no time
    const x = f ? f.x1 : X(r.t)
    if (!near(x - 40, x + 40)) continue
    if (r.midnight) { // a full-height line and the date, the only bold label
      at(gFold, `m:${r.t}`, 'line', { x1: x, x2: x, y1: 2, y2: height - 2, class: 'midnight' })
      const text = day(r.t); tk.push({ kind: 'end', x0: x + 2, x1: x + 2 + textW(text, CW), key: `t:${r.t}`, x: x + 2, anchor: 'start', cls: 'axis date', text })
    } else {
      if (x > L + 1) at(gFold, `g:${r.t}`, 'line', { x1: x, x2: x, y1: HEAD - 4, y2: height - 2, class: 'grid' })
      const text = clock(r.t); tk.push({ kind: 'time', x0: x + 2, x1: x + 2 + textW(text, CW), key: `t:${r.t}`, x: x + 2, anchor: 'start', cls: 'axis', text })
    }
  }
  fx.folds.forEach((f, i) => {
    if (!near(f.x0, f.x1)) return
    const text = `⋯${Math.round(f.idle / 60_000)}m`; const tw = textW(text, CW); const end = f.b === to // idle up to the end: left of the band, clear of now
    const x = end ? f.x0 - 2 : (f.x0 + f.x1) / 2
    tk.push({ kind: 'fold', x0: end ? x - tw : x - tw / 2, x1: end ? x : x + tw / 2, key: `f:${i}:${f.a}:t`, x, anchor: end ? 'end' : 'middle', cls: 'axis fold-t', text })
  })
  tk.sort((a, b) => a.x0 - b.x0)
  // a label cut by the view's left edge is not drawn ("⋯41m" read "m"); axisKeep still spaces the rest from it
  axisKeep(tk, 40, 40).forEach((kp, i) => { const t = tk[i]; if (kp && !t.skip && t.x0 >= sl - 0.5) at(gFold, t.key, 'text', { x: t.x!, y: HEAD - 7, class: t.cls!, 'text-anchor': t.anchor! }, t.text) })
  const rm = reduced()
  const tips = new Set<string>()
  bars.forEach((b, i) => {
    if (!near(b.x0, b.x1)) return
    const q = byId.get(b.id)!; const o = open.get(b.id)
    const top = geo[i]; const mid = BAR / 2; const k = `b:${q.id}`
    const busy = busyOf(state.team, q.to)
    const st = o ? (isLive ? `${busy ? 'working' : 'to answer ·'} ${o.tail.slice(3)}` : `open · ${o.tail.slice(3)}`) : null
    const g = at(gBars, k, 'g', { class: `bar k-${q.kind} c-${hueOf(q.to)}${o ? ' open' : ''}${!o && q.stage?.kind === 'likely-done' ? ' likely' : ''}${q.id === sheetId ? ' hot' : ''}${inWork(q) ? ' in' : ''}`, 'data-l': q.id, role: 'button', tabindex: 0,
      'aria-label': `${labelText(q)} · ${q.from} → ${q.to} · ${KIND[q.kind] ?? q.kind} · ${q.subject} · ${hm(q.at)} · ${barState(q, st)}`,
      'aria-controls': 'sheet', 'aria-pressed': String(inWork(q)), transform: `translate(${b.x0} ${top})` }) // a tick moves it by its transform
    at(g, `${k}:t`, 'title', {}, `${labelText(q)} · ${q.from} → ${q.to} · ${KIND[q.kind] ?? q.kind} · ${q.subject} · ${hm(q.at)}`)
    at(g, `${k}:u`, 'rect', { width: b.x1 - b.x0, height: BAR, rx: 3.5, class: 'back' }) // opaque: a connector passes behind
    at(g, `${k}:r`, 'rect', { width: b.x1 - b.x0, height: BAR, rx: 3.5 })
    if (b.dot) at(g, `${k}:d`, 'circle', { cx: 6, cy: mid, r: 2.6, class: `c-${hueOf(q.from)}` })
    if (b.text && !drop.has(`${b.id}:text`)) {
      if (b.place === 'left') { const lw = mw(b.text, Boolean(o)); at(gLeft, `${k}:Lb`, 'rect', { x: b.x0 - 7 - lw, y: top, width: lw + 4, height: BAR, class: 'left-back' }) } // a connector passes behind
      const t = b.place === 'left' ? at(gLeft, `${k}:L`, 'text', { x: b.x0 - 5, y: top + mid + 3, 'text-anchor': 'end', class: `bt on halo${inWork(q) ? ' in' : ''}`, 'data-l': q.id })
        : at(g, `${k}:l`, 'text', { x: 13, y: mid + 3, class: `bt${o ? ' on' : ''}` })
      const tc = `tail${o?.warn ? ' warn' : ''}` // an open box's age: warn from an hour
      if (t.firstChild?.nodeValue !== b.text || t.childNodes.length !== (b.tail ? 2 : 1) || (b.tail && (t.lastChild!.textContent !== b.tail || (t.lastChild as Element).getAttribute('class') !== tc))) { // the label, then " · 3m" faint
        t.replaceChildren(b.text)
        if (b.tail) svgEl('tspan', { class: tc }, t).textContent = b.tail
      }
    }
    if (o) { // the tick inside its right end: pulsing while its bot is at it (live), else still
      tips.add(q.id)
      let t = tipBoxes.get(q.id)
      if (!t) { t = el('span', `tip c-${hueOf(q.to)}`); t.dataset.l = q.id; tipBoxes.set(q.id, t); glow.append(t) }
      t.style.left = `${b.x1 - 3.5}px`; t.style.top = `${top + (BAR - 9) / 2}px`
      t.classList.toggle('pulsing', isLive && busy && !rm)
    }
  })
  // a row's crowd: one "+N" box, a tap lists them in the sheet
  const crowdSteps: { id: string; step: number; from: string; to: string; x0: number; x1: number; y: number; y0: number; y1: number }[] = [] // its connector ends there
  for (const g of lay.more) {
    if (!near(g.x0, g.x1)) continue
    const k = `m:${g.row}:${g.ids[0]}`
    const step = g.ids.map((id) => byId.get(id)!).find(inWork) // a picked step in it: full strength, "+4 ③"
    const text = step ? `+${g.ids.length} ${circled(step.step ?? 1)}` : `+${g.ids.length}`
    const gw = Math.max(g.x1 - g.x0, textW(text, BCW) + 10); const top = laneTop(y.get(g.row)!, g.lane)
    const gx = Math.max(L, Math.min(g.x0, R - gw)) // never past now (one made of a box left its dot there may start too near it)
    if (step) crowdSteps.push({ id: step.id, step: step.step ?? 1, from: step.from, to: step.to, x0: gx, x1: gx + gw, y: top + BAR / 2, y0: top, y1: top + BAR })
    const box = at(gBars, k, 'g', { class: `crowd${k === listing ? ' hot' : ''}${step ? ' in' : ''}`, 'data-m': k, role: 'button', tabindex: 0, 'aria-controls': 'sheet',
      'aria-label': `${g.ids.length} more request${g.ids.length === 1 ? '' : 's'} here`, transform: `translate(${gx} ${top})` })
    at(box, `${k}:r`, 'rect', { width: gw, height: BAR, rx: 3.5 })
    at(box, `${k}:l`, 'text', { x: gw / 2, y: BAR / 2 + 3, 'text-anchor': 'middle' }, text)
  }
  // "waiting on …" only while now is in view: a "now" fact over past time misleads (the open list still says it)
  if (seen(R - 1, R)) {
    for (const w of lay.waits) at(gWaitText, `wt:${w.row}`, 'text', { x: R - 4, y: w.yt, class: 'wt halo', 'text-anchor': 'end', role: 'button', tabindex: 0, 'data-w': w.id, 'aria-label': w.text }, w.text) // a --bg stroke behind its letters
  }
  svg.classList.toggle('picking', picked != null)
  if (picked != null) {
    const mine = bars.flatMap((b, i) => { const q = byId.get(b.id)!; return inWork(q) && near(b.x0, b.x1) ? [{ ...b, step: q.step ?? 1, from: q.from, to: q.to, y: geo[i] + BAR / 2, y0: geo[i], y1: geo[i] + BAR }] : [] })
    for (const c of chainPaths([...mine, ...crowdSteps])) at(gChain, `c:${c.id}`, 'path', { d: c.d, class: 'chain' })
  }
  for (const [k, n] of kept) if (!used.has(k)) { n.remove(); kept.delete(k) }
  for (const [id, t] of tipBoxes) if (!tips.has(id)) { t.remove(); tipBoxes.delete(id) }
  noneText.hidden = !lay.none
  noneText.textContent = isLive && !strip.past.length ? 'No bot-to-bot messages in the last hour' : 'No bot-to-bot messages in these hours'
  setHl(hl)
}

// ---- the sheet: the picked work's steps over one request's whole life, under the lanes; another bar or a step's row
// swaps the card, × or Esc closes it and clears the pick ----
let sheetId: string | null = null; let sheetKey = ''
let workerKey: string | null = null
const workerDetails = new Map<string, string[]>()
function fillWorkers(key: string): void {
  const details = workerDetails.get(key)
  if (!details) { closeSheet(); return }
  const next = JSON.stringify([key, details])
  if (next === sheetKey) return
  sheetKey = next; sheet.hidden = false; sheet.setAttribute('aria-label', 'Worker detail')
  const close = el('button', 'x', '×'); close.type = 'button'; close.dataset.f = 'x'; close.setAttribute('aria-label', 'Close')
  close.addEventListener('click', () => closeSheet(true))
  keepFocus(sheet, () => sheet.replaceChildren(close, ...details.map(text => el('div', 'worker-info', text))))
}
function pickWorker(event: MouseEvent | KeyboardEvent): void {
  const key = (event.target as Element).closest('[data-worker]')?.getAttribute('data-worker')
  if (!key || moved || ('key' in event && !['Enter', ' '].includes(event.key))) return
  event.preventDefault()
  const toggle = workerKey === key
  closeSheet()
  if (!toggle) { workerKey = key; fillWorkers(key) }
}
gBars.addEventListener('click', pickWorker)
gBars.addEventListener('keydown', pickWorker)
let picked: string | null = null // the picked work's id
const mores = new Map<string, string[]>() // a "+N" box's key -> the requests in it
let listing: string | null = null // the "+N" box whose list the sheet shows
let listIds: string[] = [] // the requests that list shows
const barOf = (id: string | null) => (id ? kept.get(`b:${id}`) as SVGGElement | undefined : undefined)
function fillSheet(): void {
  const m = shownModel
  const q = m?.requests.find((r) => r.id === sheetId)
  if (!m || !q) { closeSheet(); return }
  const c = cardOf(q, m.window, still() ? state.team!.at : Date.now(), busyOf(state.team, q.to))
  const w = picked != null ? m.works?.[picked] : undefined
  const key = JSON.stringify([q, c, w ?? null, w ? Math.floor(nowT() / 60_000) : 0])
  if (key === sheetKey) return // the age ticks once a minute: the sheet is built again only when what it says changed
  sheetKey = key
  const dim = (edge: string | null) => (edge ? [el('span', 'edge', ` · ${edge} this window`)] : [])
  const x = el('button', 'x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.dataset.f = 'x'; x.addEventListener('click', () => closeSheet(true))
  const head = el('div', 'hd'); head.append(...who(m, q.from), ' → ', ...who(m, q.to), el('span', 'kd', KIND[q.kind] ?? q.kind))
  const st = el('div', `st ${c.state}${c.pulse && !reduced() ? ' beat' : ''}`); st.append(el('i'), c.state === 'done' ? 'Done' : STATE_WORDS[c.state as 'working'](c.age!))
  const kids: Node[] = [x]
  if (w) { // the story: a row per step, the card's own bold; a row's tap swaps the card
    const story = storyOf(w, m.rows, nowT(), m.requests) // an open step's age is to now, whatever hours are loaded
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
    const sh = el('div', 'sh', story.stage ? `${story.name} · ` : story.head)
    if (story.stage) sh.append(el('span', `ss k2-${story.stage.kind}`, story.stage.text)) // the OPEN row's colours
    box.append(sh, list, ...(story.end ? [el('div', 'se', story.end)] : []))
    kids.push(box)
  }
  const sg = stageSheet(q, (n) => nameIn(m.rows, null, n), hm) // ARI 0.33.9+: where it stands, in place of the state word
  const stage: Node[] = []
  if (sg) { const ln = el('div', `sg k2-${sg.kind}`); ln.append(el('i', `g g-${sg.kind}`), sg.text); stage.push(ln, el('div', 'why', sg.why)) }
  kids.push(head, ...(sg ? [el('div', 'ti', q.subject), ...stage] : [st, el('div', 'ti', q.subject)])) // with a stage the title comes first, as on the web card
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
  const m = shownModel; const ids = (listing && mores.get(listing)) || []
  const qs = ids.map((id) => m?.requests.find((r) => r.id === id)).filter((q): q is Request => Boolean(q)).sort((a, b) => Number(b.work === picked) - Number(a.work === picked))
  const key = JSON.stringify(['list', listing, picked, qs.map((q) => [q.id, q.end, q.subject, q.workName, q.stage?.item?.title])])
  if (key === sheetKey) return
  sheetKey = key; listIds = ids
  const x = el('button', 'x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.dataset.f = 'x'; x.addEventListener('click', () => closeSheet(true))
  const list = el('div', 'steps')
  for (const q of qs) {
    const mine = picked != null && q.work === picked; const own = q.end == null ? openTitle(q) : cleanTitle(q.subject)
    const work = q.end != null && q.workName ? cleanTitle(q.workName) : ''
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
  if (workerKey) closeSheet(false, false)
  if (listing) { kept.get(listing)?.classList.remove('hot'); listing = null; sheetKey = '' }
  if (sheetId !== id) { barOf(sheetId)?.classList.remove('hot'); sheetId = id; sheetKey = ''; barOf(id)?.classList.add('hot') }
  sheet.hidden = false
  fillSheet()
}
/** `unpick`: the pick goes too (×, Esc, the same bar again). */
function closeSheet(refocus = false, unpick = true): void {
  const id = sheetId; const k = listing
  const worker = workerKey; workerKey = null; sheet.setAttribute('aria-label', 'Request detail')
  const home = () => (worker ? kept.get(worker) : id ? homeOf(id, mores, kept) : k ? kept.get(k) : undefined) as SVGGElement | undefined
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
  const was = picked; picked = shownModel?.requests.find((r) => r.id === id)?.work ?? null
  openSheet(id)
  if (picked !== was) { const m = model(); if (m) paintLanes(m) }
}
/** A tap or Enter on a bar: picks its work and shows its card; the bar whose card shows, again: clears both. */
function pickBar(id: string): void {
  const q = shownModel?.requests.find((r) => r.id === id)
  if (!q) return
  if (sheetId === id && (picked == null || picked === q.work)) { closeSheet(); return }
  const was = picked; picked = q.work ?? null
  openSheet(id)
  if (picked !== was) { const m = model(); if (m) paintLanes(m) }
}
const barAt = (n: EventTarget | null) => (n as Element | null)?.closest?.('.bar')?.getAttribute('data-l') ?? null
const moreAt = (n: EventTarget | null) => (n as Element | null)?.closest?.('.crowd')?.getAttribute('data-m') ?? null
gBars.addEventListener('click', (e) => { const id = barAt(e.target); const k = moreAt(e.target); if (moved) return; if (id) pickBar(id); else if (k) openCrowd(k) })
gBars.addEventListener('keydown', (e) => {
  const id = barAt(e.target); const k = moreAt(e.target)
  if ((id || k) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (id) pickBar(id); else openCrowd(k!) }
})


// ---- the header: the visible range ("13:52–now · live", "13:52–14:52"), ‹ off at the start of history, ›
// and "Now →" only scrolled back ----
let homing = false // End or "Now →" gliding to the right end
function paintHead(): void {
  const vw = time.clientWidth; const sl = time.scrollLeft; const now = nowT()
  if (lay && vw) {
    const a = timeAt(lay.X, lay.from, lay.to, Math.max(lay.L, sl)); const b = timeAt(lay.X, lay.from, lay.to, Math.min(lay.R, sl + vw))
    const lv = lay.live && (follow || homing || sl + vw >= lay.R - 2) // gliding home or now in view: live, never a past end past now
    winLabel.textContent = rangeLabel(a, lv ? Math.min(b, now) : b, lv, now)
  } else winLabel.textContent = ''
  toNow.hidden = follow; later.disabled = follow
  earlier.disabled = still() || (atStart(strip, now) && sl <= (lay?.L ?? 0) + 1)
  live.classList.toggle('past', !follow)
}

// ---- the hours: the one before is fetched once the scroll nears the loaded range's left end (half a view), the one
// after likewise once the live part was dropped; one fetch at a time, never the same hour twice at once, and a failed
// hour only again by Retry (ARI's team-view.js check/load) ----
const same = (a: Win | null, b: Win | null) => Boolean(a && b && a.from === b.from && a.to === b.to)
let lastLoad: { slot: Win | null; at: number } = { slot: null, at: 0 } // an hour just fetched is not fetched again within 5 s
const again = (s: Win) => same(s, failed) || (same(s, lastLoad.slot) && Date.now() - lastLoad.at < 5_000)
function prefetch(): void {
  if (busyFetch || !lay || document.hidden || still()) return
  const sl = time.scrollLeft; const vw = time.clientWidth; const now = Date.now()
  if (lay.L > sl - vw / 2 && !atStart(strip, now)) {
    if (strip.seam == null) { strip = { ...strip, seam: liveFrom(strip, now) }; liveModel(now) } // the live hour stops sliding: the hour before is one fixed hour
    const s = wantEarlier(strip, now); if (s && !again(s)) { void load(s); return }
  }
  if (!strip.live && lay.R < sl + 1.5 * vw) {
    const s = wantLater(strip, now)
    if (s === 'live') { strip = addLive(strip); paint(); return } else if (s && !again(s)) void load(s)
  }
}
async function load(slot: Win): Promise<void> {
  busyFetch = true; loading = slot; failed = null; lastLoad = { slot, at: Date.now() }; draw()
  const r = kept.get('e:r'); const hadFocus = Boolean(r) && document.activeElement === r
  let got: TeamWindow | null = null
  try { got = await orca.plugin.request('team.window', slot) } catch { /* the left end says it failed, with Retry */ }
  busyFetch = false; loading = null
  if (still()) return
  if (!got?.lanes) { failed = slot; goTo = null; retrying = false; draw(); paintHead(); return } // Retry is the same element: focus stays
  const now = Date.now()
  const n = addSlot({ ...strip, first: got.first ?? strip.first }, { ...slot, model: { ...got.lanes, window: { ...slot, live: false } } }, now)
  strip = n ?? { ...strip, first: got.first ?? strip.first } // not next to the range any more (back to now meanwhile): dropped
  retrying = false; paint()
  if (hadFocus && !kept.get('e:r')?.isConnected) time.focus({ preventScroll: true }) // it loaded, Retry went: focus to the lanes, not the page
}
const retryNow = () => { if (loading) return; failed = null; retrying = true; lastLoad = { slot: null, at: 0 }; prefetch() }
gEdge.addEventListener('click', (e) => { if ((e.target as Element).closest?.('.ledge-r')) retryNow() })
gEdge.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && (e.target as Element).closest?.('.ledge-r')) { e.preventDefault(); retryNow() } })

/** Scroll to a request's box (an open-list row, "waiting on …"): its middle in the middle of the view. Sent before the
 *  loaded range (an ask open for hours): to the left end, so the hours before load one by one until its box is in. */
let goTo: string | null = null
let aim: number | null = null // where a smooth scroll is going, as a time: an hour joined or dropped meanwhile moves it
function glide(t: number): void {
  if (!lay) return
  aim = t; time.scrollTo({ left: lay.X(t) - time.clientWidth / 2, behavior: reduced() ? 'auto' : 'smooth' })
}
function scrollToReq(id: string): void { goTo = id; seek() }
function seek(): void {
  if (!goTo || !lay) return
  const b = lay.bars.find((x) => x.id === goTo) ?? lay.more.find((g) => g.ids.includes(goTo!))
  if (b) { goTo = null; glide(timeAt(lay.X, lay.from, lay.to, (b.x0 + b.x1) / 2)); return }
  if (still() || atStart(strip, Date.now()) || !shownModel?.requests.some((q) => q.id === goTo)) { goTo = null; return }
  follow = false; stop(); time.scrollLeft = 0; prefetch()
}
/** "waiting on …": picks its newest open request's work and scrolls to its box. */
function waitPick(id: string): void {
  const q = shownModel?.requests.find((r) => r.id === id); if (!q) return
  showRequest(id); scrollToReq(id)
}
gWaitText.addEventListener('click', (e) => { const id = (e.target as Element).closest<SVGElement>('[data-w]')?.dataset.w; if (id && !moved) waitPick(id) })
gWaitText.addEventListener('keydown', (e) => { const id = (e.target as Element).closest<SVGElement>('[data-w]')?.dataset.w; if (id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); waitPick(id) } })

function backToNow(): void {
  aim = null; goTo = null
  if (strip.live) { follow = true; homing = true; time.scrollTo({ left: time.scrollWidth, behavior: reduced() ? 'auto' : 'smooth' }); run(); paintHead(); return }
  dropLanes(); strip = { ...liveOnly(), first: strip.first }; failed = null; follow = true
  paint(); run()
}
const page = (d: number) => { if (lay) glide(timeAt(lay.X, lay.from, lay.to, Math.min(lay.R, Math.max(lay.L, (aim != null ? lay.X(aim) : time.scrollLeft + time.clientWidth / 2) + d * time.clientWidth)))) }
earlier.addEventListener('click', () => page(-1))
later.addEventListener('click', () => page(1))
toNow.addEventListener('click', backToNow)
time.addEventListener('keydown', (e) => { // the lanes focused (or a box in them): ← → half a view, End back to now
  if ((e.target as Element).closest?.('[data-w], .ledge-r')) return
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); page(e.key === 'ArrowLeft' ? -0.5 : 0.5) } else if (e.key === 'End') { e.preventDefault(); backToNow() }
})
// a scroll: follow only at the right end while live; draw what came near, the header, then maybe fetch
let frame = 0
time.addEventListener('scroll', () => {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    if (!lay || time.clientWidth !== lay.vw) return // a resize under way: its repaint lays out and scrolls (following stays)
    const vw = time.clientWidth; const max = time.scrollWidth - vw
    if (aim != null) { const x = lay.X(aim) - vw / 2; if (Math.abs(time.scrollLeft - x) < 2 || (x <= 0 && time.scrollLeft <= 1) || (x >= max && time.scrollLeft >= max - 1)) aim = null } // got there
    const f = strip.live && !still() && time.scrollLeft >= max - 2
    if (f) homing = false
    if (f !== follow) { follow = f; if (f) { run(); paint(); return } stop() }
    draw(); paintHead(); prefetch()
  })
}, { passive: true })
time.addEventListener('wheel', () => { aim = null; goTo = null; homing = false }, { passive: true }) // the user's own scroll wins
// a mouse drags the lanes (touch and trackpads scroll them natively); a drag picks nothing
let drag: { x: number; sl: number; dx: number } | null = null; let moved = false
time.addEventListener('pointerdown', (e) => {
  moved = false
  if (e.button !== 0) return
  aim = null; goTo = null; homing = false
  if (e.pointerType === 'mouse') drag = { x: e.clientX, sl: time.scrollLeft, dx: 0 } // captured only once it moves: a plain click must still land on its bar
})
time.addEventListener('pointermove', (e) => {
  if (!drag) return
  drag.dx = e.clientX - drag.x
  if (Math.abs(drag.dx) > 3 && !time.hasPointerCapture?.(e.pointerId)) time.setPointerCapture?.(e.pointerId)
  if (Math.abs(drag.dx) > 3) time.scrollLeft = drag.sl - drag.dx
})
const endDrag = () => { if (drag) { moved = Math.abs(drag.dx) > 3; drag = null } }
time.addEventListener('pointerup', endDrag); time.addEventListener('pointercancel', endDrag)

// ---- the open list (live): one row per request, a press opens its sheet ----
const listRows = new Map<string, HTMLButtonElement>()
function paintList(team: Team, now: number): void {
  const { active: open, likely } = openParts(team)
  const staged = open.some((q) => q.stage)
  openHead.replaceChildren(`Open · ${open.length}`, ...(staged ? [el('span', 'st', 'Stage')] : []))
  const shown = new Set((all ? open : open.slice(0, OPEN_SHOWN)).map((q) => q.id))
  const rows: El[] = []
  for (const g of openGroups(team, open)) {
    const mine = g.rows.filter((x) => shown.has(x.q.id))
    if (!mine.length) continue
    if (g.team != null) rows.push(teamHead(g.team))
    rows.push(...mine.map(({ q, from, to }) => listRow(q, from, to, now)))
  }
  const rows2 = likelyOpen ? openGroups(team, likely).flatMap((g) => g.rows.map(({ q, from, to }) => listRow(q, from, to, now))) : []
  const keep = new Set([...shown, ...(likelyOpen ? likely.map((q) => q.id) : [])])
  for (const id of [...listRows.keys()]) if (!keep.has(id)) listRows.delete(id)
  if (openList.children.length !== rows.length || rows.some((r, i) => openList.children[i] !== r)) openList.replaceChildren(...rows)
  if (likelyList.children.length !== rows2.length || rows2.some((r, i) => likelyList.children[i] !== r)) likelyList.replaceChildren(...rows2)
  showAll.hidden = all || open.length <= OPEN_SHOWN
  showAll.textContent = `Show all ${open.length}`
  nothing.hidden = open.length > 0
  likelyBtn.hidden = !likely.length
  likelyList.hidden = !likely.length || !likelyOpen
  likelyBtn.setAttribute('aria-expanded', String(likelyOpen && likely.length > 0))
  likelyBtn.replaceChildren(el('i', 'g g-likely-done'), 'Likely done', el('span', 'n', String(likely.length)), el('span', 'tw', likelyOpen ? '▾' : '▸'))
}
const teamHeads = new Map<string, El>()
const teamHead = (t: string) => { let h = teamHeads.get(t); if (!h) { h = el('div', 'team-h', t); teamHeads.set(t, h) } return h }
function listRow(q: Request, from: string, to: string, now: number): HTMLButtonElement {
  let r = listRows.get(q.id)
  if (!r) {
    r = el('button', `row k-${q.kind}`); r.type = 'button'
    r.dataset.l = q.id
    r.setAttribute('aria-controls', 'sheet')
    r.addEventListener('click', () => { showRequest(q.id); scrollToReq(q.id) }) // its box, the hours before loading while it is older
    listRows.set(q.id, r)
  }
  r.title = `${q.from} → ${q.to} · ${q.kind}: ${q.subject}`
  const sl = stageLine(q, (n) => nameIn(state.team?.lanes?.rows ?? [], null, n))
  if (sl) { // ARI 0.33.9+: the work and its age, then where it stands now (Designer's two lines)
    r.classList.add('staged'); r.classList.toggle('faded', sl.kind === 'likely-done')
    const t = el('span', 't', openTitle(q))
    const s = el('span', `s k2-${sl.kind}`); s.append(el('i', `g g-${sl.kind}`), el('span', 'w', sl.text), el('span', 'd', sl.tail))
    r.replaceChildren(sl.kind === 'likely-done' ? el('i', 'g g-likely-done') : dot(q.stage!.bot), t, el('span', 'a', ago(now - q.at)), s)
    r.title = `${q.from} → ${q.to} · ${q.kind}: ${q.subject} · ${sl.text}`
    return r
  }
  r.classList.remove('staged', 'faded')
  const t = el('span', 't'); t.append(dot(q.from), from, ' → ', dot(q.to), to)
  r.replaceChildren(el('i', '', MARK[q.kind]), t, el('span', 'a', ago(now - q.at)), el('span', 's', openTitle(q)))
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
  const n = live.hidden ? null : updateNotice(s)
  upd.hidden = !n || gone === ARI_VERSION
  if (n && `${n.from}>${n.to}` !== updKey) {
    updKey = `${n.from}>${n.to}`
    updText.replaceChildren('Update', el('span', 'av', ' available'), ': ', el('code', '', n.from), ' → ', el('code', '', n.to))
    updLines.replaceChildren(...n.commands.map((l) => { const d = el('div'); d.append(el('span', 'd', '$ '), ...whole(l)); return d }))
  }
  fitUpd()
  if (live.hidden || !team) { paintRes(undefined); return }
  live.classList.toggle('frozen', still())
  paintRes(still() ? undefined : s.system)
  sumText.textContent = still() ? `Last known: ${summary(countsOf(team))}` : summary(countsOf(team))
  sumAge.textContent = `updated ${ago(Date.now() - team.at) === 'now' ? 'just now' : `${ago(Date.now() - team.at)} ago`}`
  const m = model()
  if (m) paintLanes(m)
  paintHead()
  paintList(team, still() ? team.at : Date.now())
  prefetch(); seek()
}

function update(next: TeamState): void {
  state = next
  if (still() && (strip.past.length || strip.seam != null || !follow)) { dropLanes(); strip = { ...liveOnly(), first: strip.first }; follow = true; failed = null } // ARI went away: back to its last live data
  paint() // scrolled back, what is seen keeps its place; the summary and the open list follow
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
  paint(); showRequest(id); scrollToReq(id); sheet.querySelector<El>('.x')?.focus()
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  if (!rsheet.hidden) { e.preventDefault(); closeRes() } else if (screen) { e.preventDefault(); goBack() } else if (workerKey || sheetId || listing || picked != null) { e.preventDefault(); closeSheet(sheet.contains(document.activeElement) || barAt(document.activeElement) === sheetId || (listing != null && moreAt(document.activeElement) === listing)) }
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

// ---- data and the clock: following now, the strip is laid out again every 5 s; scrolled back, a hidden page: nothing runs ----
let timer: ReturnType<typeof setInterval> | undefined
function run(): void { if (!timer && follow && !document.hidden) timer = setInterval(() => { if (!screen) paint() }, PAINT_MS) }
function stop(): void { clearInterval(timer); timer = undefined }
document.addEventListener('visibilitychange', () => {
  document.documentElement.classList.toggle('paused', document.hidden)
  if (document.hidden) stop(); else { run(); if (!screen) paint() }
})
// the panel resized: its sizes (view.ts laneSizes, the name column) once it rests; what is in the middle stays
let resting: ReturnType<typeof setTimeout> | undefined
new ResizeObserver(() => { clearTimeout(resting); resting = setTimeout(() => { if (!screen) paint() }, RESIZE_MS) }).observe(lanes)

orca.plugin.on('team.changed', update)
void orca.plugin.request('team.get').then(update, () => {})
// while this page is open and shown the worker asks ARI every 15 s (and for this computer's load): keep one watch
// request open; a hidden page lets go of it, so the worker falls back to every 2 min and asks for no load
let watching: AbortController | null = null
const shownAgain = () => new Promise<void>((r) => { if (!document.hidden) r(); else document.addEventListener('visibilitychange', function on() { if (!document.hidden) { document.removeEventListener('visibilitychange', on); r() } }) })
document.addEventListener('visibilitychange', () => { if (document.hidden && watching) { watching.abort(); void orca.plugin.request('team.unwatch').catch(() => {}) } })
void (async () => {
  for (;;) {
    await shownAgain()
    let pause = 1_000
    watching = new AbortController()
    try { await orca.plugin.request('team.watch', undefined, { timeoutMs: 110_000, signal: watching.signal }) } catch { pause = watching.signal.aborted ? 0 : 5_000 } // aborted: hidden; else the worker is restarting
    watching = null
    await new Promise((r) => setTimeout(r, pause))
  }
})()
run()
