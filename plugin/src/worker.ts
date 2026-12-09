// Asks the running Agent Run Inspector (ARI) for GET /api/team and hands the answer to the panel and the status bar;
// while a panel shows (a team.watch is held), GET /api/system too: this computer's CPU, memory and load, for the panel.
// It touches two things outside Orca: ARI's service file (port and token, read here, kept in memory only) and
// ARI's port on 127.0.0.1. The token is never logged, stored, or sent to a panel (ari.openUrl's link aside).
// After a press on "Install ARI" it also runs ARI's two install commands (install.ts), and "Copy" runs pbcopy.
import { readFileSync } from 'node:fs'
import http from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Install, Status, System, Team, TeamState, TeamWindow } from './protocol'
import { ARI_VERSION, commandsOf, statusBarText } from './text'
import { install, io, lookup, onPath, serviceToken } from './install'

export const PANEL_MS = 15_000 // while a panel shows: the server recomputes at most every 15 s anyway
export const BACKGROUND_MS = 120_000 // for the status bar alone: /api/team parses sessions, so not more often
// ponytail: a counts-only route can't skip that parsing (pending needs each bot's mail); add one if 2 min feels slow
export const OFF_MS = [10_000, 30_000, 60_000] // ARI not answering: try again after these
const TIMEOUT_MS = 2_000
const BODY_MAX = 512 * 1024
const WATCH_MS = 100_000
const LAST = 'last' // storage: the last team ARI sent, shown while it is off
const DISMISSED = 'dismissed' // storage: the ARI_VERSION whose "Update available" line was dismissed
const WINDOW_MAX_MS = 6 * 60 * 60_000 // the longest window ARI's /api/team?from=&to= answers

type Service = { port: number; token: string }

/** ARI's `ari service install` file, as ARI finds it (src/service.js serviceFile, $XDG_CONFIG_HOME first). */
export function serviceFile(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config'), 'agent-run-inspector', 'service.json')
}

function readService(): Service | null {
  try {
    const s = JSON.parse(readFileSync(serviceFile(), 'utf8'))
    return Number.isInteger(s.port) && typeof s.token === 'string' && s.token ? { port: s.port, token: s.token } : null
  } catch {
    return null
  }
}

/** One GET to ARI. Rejects when nothing answers within TIMEOUT_MS. */
function get(port: number, path: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}`, ...headers }, timeout: TIMEOUT_MS }, (res) => {
      const chunks: Buffer[] = []
      let n = 0
      res.on('data', (c: Buffer) => {
        n += c.length
        if (n > BODY_MAX) req.destroy(new Error('too large'))
        else chunks.push(c)
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
  })
}

/** Asks ARI once: the new status, and the team when it answered. */
export async function ask(): Promise<{ status: Status; team?: Team; ariVersion?: string }> {
  let svc = readService()
  if (!svc) return { status: 'missing' }
  try {
    let r = await get(svc.port, '/api/team', { authorization: `Bearer ${svc.token}` })
    if (r.status === 401) { // the token changed (a reinstall): read the file again, once
      svc = readService()
      if (!svc) return { status: 'missing' }
      r = await get(svc.port, '/api/team', { authorization: `Bearer ${svc.token}` })
    }
    if (r.status === 401) {
      // An ARI before /api/team turns the header away too: if its cookie gets in, it is that one
      const meta = await get(svc.port, '/api/meta', { cookie: `ari_${svc.port}=${svc.token}` })
      if (meta.status !== 200) return { status: 'signin' }
      let version: unknown
      try { version = (JSON.parse(meta.body) as { version?: unknown }).version } catch { /* no version to show */ }
      return { status: 'update', ...(typeof version === 'string' ? { ariVersion: version } : {}) }
    }
    if (r.status === 404) return { status: 'update' }
    if (r.status !== 200) return { status: 'off' }
    const team = JSON.parse(r.body) as Team
    // 0.23 to 0.26 answer too, without the lanes or each bot's run and items the panel draws: their team still
    // counts for the status bar
    if (!team.lanes?.window || team.bots.some((b) => !b.work)) return { status: 'update', team, ...(typeof team.version === 'string' ? { ariVersion: team.version } : {}) }
    return { status: 'ok', team }
  } catch {
    return { status: 'off' }
  }
}

const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x)
const numOrNull = (x: unknown) => x === null || num(x)
/** GET /api/system?since=0 (the last 15 min): this computer's load, or undefined. An ARI before 0.33.7 turns the header
 *  away (401) or has no such route: no resource line, never a sign-in or update state. */
export async function askSystem(): Promise<System | undefined> {
  const svc = readService()
  if (!svc) return undefined
  try {
    const r = await get(svc.port, '/api/system?since=0', { authorization: `Bearer ${svc.token}` })
    if (r.status !== 200) return undefined
    const s = JSON.parse(r.body) as System
    const ok = num(s.t) && numOrNull(s.cpu) && num(s.cores) && Array.isArray(s.load) && s.load.length === 3 && s.load.every(num) &&
      s.mem && num(s.mem.total) && numOrNull(s.mem.used) && Array.isArray(s.history) &&
      s.history.every((h) => h && num(h.t) && num(h.cpu) && numOrNull(h.mem) && num(h.load))
    return ok ? { t: s.t, cpu: s.cpu, cores: s.cores, load: s.load, mem: { total: s.mem.total, used: s.mem.used }, history: s.history.map(({ t, cpu, mem, load }) => ({ t, cpu, mem, load })) } : undefined
  } catch {
    return undefined
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  let state: TeamState = { status: 'loading', team: null, install: { phase: 'idle', ari: Boolean(onPath('ari')) } }
  let installing: Promise<void> | null = null
  let looked = false // the card's login-shell lookup ran since it showed
  let barText = ''
  let sent = '' // what the panels and the status bar last got, without the time it was made
  let timer: ReturnType<typeof setTimeout> | undefined
  let offs = 0 // asks in a row ARI did not answer
  let watchers = 0
  let running: Promise<void> | null = null
  let stopped = false
  const held = new Set<() => void>() // the watches open now

  const loaded = orca.storage.get(LAST).then((last) => {
    if (last && typeof last === 'object' && !state.team) state = { ...state, team: last as unknown as Team }
  }).catch(() => {}).then(() => orca.storage.get(DISMISSED)).then((d) => {
    if (typeof d === 'string') state = { ...state, dismissed: d }
  }).catch(() => {})

  function publish(): void {
    const key = JSON.stringify({ ...state, team: state.team && { ...state.team, at: 0 } })
    if (key === sent) return
    sent = key
    orca.panels.post('team.changed', state)
    const text = statusBarText(state)
    if (text !== barText) { barText = text; void orca.host.call('statusBar.update', { id: 'team', text }).catch(() => {}) }
    if (state.status === 'ok' && state.team) void orca.storage.set(LAST, state.team).catch(() => {})
  }

  function schedule(): void {
    if (stopped) return
    clearTimeout(timer)
    const ms = state.status === 'off' ? OFF_MS[Math.min(offs, OFF_MS.length) - 1] : watchers ? PANEL_MS : BACKGROUND_MS
    timer = setTimeout(() => void refresh(), ms)
  }

  function refresh(): Promise<void> {
    running ??= (async () => {
      await loaded
      const r = await ask()
      offs = r.status === 'off' ? offs + 1 : 0
      // the load only while a panel shows (watchers read now: team.get may have started this ask before the watch came)
      const system = r.status === 'ok' && watchers ? await askSystem() : undefined
      state = { status: r.status, team: r.team ?? state.team, ...(r.ariVersion ? { ariVersion: r.ariVersion } : {}), install: state.install, ...(state.dismissed ? { dismissed: state.dismissed } : {}), ...(system ? { system } : {}) } // off, sign-in or update: the last team stays
      publish()
      if (state.status !== 'off' && state.status !== 'missing') looked = false // the card went: its next showing looks again
      else if (watchers) detectSoon()
    })().finally(() => { running = null; schedule() })
    return running
  }

  orca.panels.handle('update.dismiss', async () => {
    state = { ...state, dismissed: ARI_VERSION }; publish()
    await orca.storage.set(DISMISSED, ARI_VERSION).catch(() => {}) // ponytail: not kept, it comes back next start
    return null
  })

  orca.panels.handle('team.get', async () => {
    if (state.status === 'loading') await refresh()
    detectSoon() // a panel opened on the card
    return state
  })

  orca.panels.handle('team.watch', async (_input, { signal }) => {
    watchers += 1
    if (watchers === 1) void refresh() // a panel opened: now, then every PANEL_MS
    await new Promise<void>((resolve) => {
      const done = () => { clearTimeout(t); held.delete(done); resolve() }
      const t = setTimeout(done, WATCH_MS)
      held.add(done) // deactivate lets go of it too
      signal.addEventListener('abort', done, { once: true })
    })
    watchers -= 1
    return null
  })

  orca.panels.handle('team.unwatch', async () => {
    for (const done of [...held]) done() // a page still shown watches again within a second
    return null
  })

  orca.panels.handle('team.window', async ({ from, to }) => {
    const svc = readService()
    // only a window ARI takes: whole ms, forwards, at most 6 h
    if (!svc || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to - from < 60_000 || to - from > WINDOW_MAX_MS) return null
    try {
      const r = await get(svc.port, `/api/team?from=${from}&to=${to}`, { authorization: `Bearer ${svc.token}` })
      return r.status === 200 ? (JSON.parse(r.body) as TeamWindow) : null
    } catch {
      return null
    }
  })

  orca.panels.handle('ari.openUrl', async ({ s }) => {
    const svc = readService()
    if (!svc) return { url: null }
    const q = new URLSearchParams(typeof s === 'string' && s && s.length <= 200 ? { s } : {})
    q.set('t', svc.token) // ARI sets its cookie and sends the browser on without it
    return { url: `http://127.0.0.1:${svc.port}/?${q}` }
  })

  const setInstall = (i: Install) => { state = { ...state, install: i }; publish() }
  orca.panels.handle('install.start', async () => {
    installing ??= install(setInstall, async () => { await refresh(); return state.status !== 'off' && state.status !== 'missing' }, () => serviceToken(serviceFile()))
      .catch(() => setInstall({ phase: 'failed', ari: Boolean(onPath('ari')), tail: [], cause: 'npm' }))
      .finally(() => { installing = null })
    return null
  })
  /** Detection, no install: npm or ari along the PATH (files), else the login shell's fixed `command -v` (one
   *  process, 5 s at most). Found nowhere: "Node.js and npm weren't found", with no Install button. */
  async function detect(): Promise<void> {
    const ari = onPath('ari')
    if (ari || onPath('npm')) { setInstall({ phase: 'idle', ari: Boolean(ari) }); return }
    const found = await lookup()
    if (!installing) setInstall({ phase: found.npm || found.ari ? 'idle' : 'nonode', ari: Boolean(found.ari) })
  }
  // The card's first showing to a panel looks once (spec owner, 2026-12-08: a read-only lookup is detection, never
  // npm or ari before a press); "Check again" looks again.
  function detectSoon(): void {
    if (looked || installing || (state.status !== 'off' && state.status !== 'missing') || state.install?.phase !== 'idle') return
    looked = true
    if (onPath('npm') || onPath('ari')) return
    void detect().catch(() => {})
  }
  orca.panels.handle('install.check', async () => {
    if (!installing) await detect()
    void refresh()
    return null
  })
  orca.panels.handle('install.copy', ({ ari }) => new Promise((resolve) => {
    try {
      const c = io.spawn('/usr/bin/pbcopy', [], { stdio: ['pipe', 'ignore', 'ignore'], shell: false })
      c.on('error', () => resolve({ ok: false }))
      c.on('close', (code) => resolve({ ok: code === 0 }))
      c.stdin?.end(commandsOf(ari === true).join('\n'))
    } catch { resolve({ ok: false }) }
  }))

  void refresh()
  stops.add(() => { stopped = true; clearTimeout(timer); for (const done of [...held]) done() })
}

const stops = new Set<() => void>() // one per activate (tests run several in one process)
export function deactivate(): void {
  for (const stop of stops) stop()
  stops.clear()
}
