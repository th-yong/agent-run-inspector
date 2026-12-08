// "Install ARI": the two fixed commands, run only after a press in the panel. Never sudo, never a shell string,
// never anything from the panel or ARI in a command. Before the press npm and ari never run: they are looked for
// along the worker's PATH (files only), else once through the user's login shell (a fixed `command -v`, read-only),
// and run by absolute path.
import { spawn as nodeSpawn } from 'node:child_process'
import { accessSync, constants, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import type { Install, InstallCause } from './protocol'
import { ARI_VERSION, STEP_MS } from './text'

export const NPM_ARGS = ['i', '-g', '--ignore-scripts', `agent-run-inspector@${ARI_VERSION}`] as const
export const SERVICE_ARGS = ['service', 'install', '--no-open', '--no-dock'] as const
const TAIL = 4
const LINE_MAX = 300
const LOOKUP = 'printf "npm=%s\\nari=%s\\n" "$(command -v npm)" "$(command -v ari)"' // fixed: no input in it

/** What the worker spawns and signals with; tests swap them (nothing real runs there). `pollMs`, `pollN`: asking ARI
 *  after step 2. `killMs`: a timed-out step's group gets SIGTERM, then SIGKILL after this. */
export const io = { spawn: nodeSpawn as typeof nodeSpawn, kill: process.kill.bind(process) as (pid: number, sig: NodeJS.Signals | 0) => void,
  limits: { ...STEP_MS }, pollMs: 1_000, pollN: 30, killMs: 3_000 }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const alive = (group: number) => { try { io.kill(-group, 0); return true } catch { return false } }
/** Ends a process group (npm works in child processes): SIGTERM, then SIGKILL after io.killMs; over when none is left,
 *  so a retry never runs a second `npm i -g` beside the first one's children. */
async function stopGroup(pid: number): Promise<void> {
  for (const [sig, ms] of [['SIGTERM', io.killMs], ['SIGKILL', 2_000]] as const) {
    try { io.kill(-pid, sig) } catch { return } // the group is gone
    for (let w = 0; w < ms && alive(pid); w += 50) await sleep(50)
    if (!alive(pid)) return
  }
}

const runnable = (p: string | null | undefined): p is string => {
  if (!p || !isAbsolute(p)) return false
  try { accessSync(p, constants.X_OK); return statSync(p).isFile() } catch { return false }
}
/** `name` on a PATH, as a file this user can run: no process. */
export const onPath = (name: string, path = process.env.PATH ?? ''): string | null =>
  path.split(delimiter).filter(Boolean).map((d) => join(d, name)).find(runnable) ?? null

type Run = { code: number | null; timedOut: boolean; out: string }
/** One command, by absolute path, its arguments an array, ended after `ms`. */
function run(file: string, args: readonly string[], env: NodeJS.ProcessEnv, ms: number, onOut: (s: string) => void): Promise<Run> {
  return new Promise((resolve) => {
    let out = ''
    let timedOut = false
    let over = false
    const end = (code: number | null) => { if (!over) { over = true; clearTimeout(t); resolve({ code, timedOut, out }) } }
    let child: ReturnType<typeof nodeSpawn>
    try {
      // its own process group: a timeout ends npm and every child it started
      child = io.spawn(file, [...args], { env, stdio: ['ignore', 'pipe', 'pipe'], shell: false, detached: true })
    } catch (e) {
      resolve({ code: -1, timedOut, out: String((e as Error).message) }); return
    }
    // past its time: the whole group ended, and over only once none of it is left (not when the pipes close: a
    // child could hold them open)
    const t = setTimeout(() => {
      timedOut = true
      if (child.pid) void stopGroup(child.pid).then(() => end(null))
      else { child.kill('SIGKILL'); end(null) }
    }, ms)
    const exited = (code: number | null) => { if (!timedOut) end(code) } // timed out: stopGroup decides when it is over
    const take = (c: Buffer) => { out = (out + c.toString('utf8')).slice(-64 * 1024); onOut(out) }
    child.stdout?.on('data', take); child.stderr?.on('data', take)
    child.on('error', (e) => { out += `\n${e.message}`; onOut(out); exited(-1) })
    child.on('exit', (code) => setTimeout(() => exited(code), 200)) // its output a moment more, then over
    child.on('close', (code) => exited(code))
  })
}

/** npm and ari through the user's login shell (nvm, Volta and Homebrew set PATH there). `-lc` reads the login
 *  files (.zprofile, .profile), not an nvm set up only in .zshrc. Runs when the card first shows to a panel with
 *  npm and ari off the PATH, on "Check again" and after a press; never npm or ari. */
export async function lookup(): Promise<{ npm: string | null; ari: string | null }> {
  const sh = runnable(process.env.SHELL) ? process.env.SHELL! : '/bin/zsh'
  const r = await run(sh, ['-lc', LOOKUP], process.env, 5_000, () => {})
  const at = (k: string) => r.out.split('\n').reverse().find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1).trim()
  const npm = at('npm'); const ari = at('ari')
  return { npm: runnable(npm) ? npm : null, ari: runnable(ari) ? ari : null }
}

/** Output as the panel may show it: no colour codes, no tokens, no home folder; the last 4 lines. */
export function redact(text: string, secrets: string[] = []): string[] {
  const home = process.env.HOME || homedir()
  let s = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '\n')
  for (const k of secrets) if (k.length >= 8) s = s.split(k).join('…')
  s = s
    .replace(/([?&]t=)[^\s&#]+/g, '$1…')
    .replace(/(Bearer\s+)\S+/gi, '$1…')
    .replace(/((?:_authToken|token|password|auth)\s*[=:]\s*)\S+/gi, '$1…')
    .replace(/\b(?:npm_|gh[pousr]_)[A-Za-z0-9]{16,}/g, '…')
  if (home.length > 1) s = s.split(home).join('~')
  s = s.replace(/\/(?:Users|home)\/[^/\s]+/g, '~')
  return s.split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-TAIL).map((l) => (l.length > LINE_MAX ? `${l.slice(0, LINE_MAX)}…` : l))
}

/** Why a step failed, in one word the panel turns into a line. Only step 1 can be npm's permission or network. */
export function causeOf(step: 'npm' | 'service', r: Run): InstallCause {
  if (r.timedOut) return 'timeout'
  if (step === 'service') return 'service'
  if (/\bE(?:ACCES|PERM)\b|permission denied/i.test(r.out)) return 'permission'
  if (/\bE(?:NOTFOUND|AI_AGAIN|CONNREFUSED|CONNRESET|TIMEDOUT|NETUNREACH)\b|network/i.test(r.out)) return 'network'
  return 'npm'
}

/**
 * The install, after a press: find npm and ari (PATH, then the login shell), COMMANDS.npm (ARI_VERSION exactly) unless
 * ari is there, `ari service install --no-open --no-dock`, then `connected()` until ARI answers. `set` gets every change.
 */
export async function install(set: (i: Install) => void, connected: () => Promise<boolean>, secrets: () => string[]): Promise<void> {
  let npm = onPath('npm'); let ari = onPath('ari')
  if (!ari) {
    set({ phase: 'running', ari: false, step: 1, steps: 2, tail: [] }) // locked while the login shell answers
    const found = await lookup()
    npm ??= found.npm; ari = found.ari
  }
  if (!npm && !ari) { set({ phase: 'nonode', ari: false }); return }
  // ARI may be up after all (a few polls missed): never install over a working one
  if (await connected()) { set({ phase: 'done', ari: true, at: Date.now() }); return }
  const steps = ari ? 1 : 2
  // npm and ari start with `#!/usr/bin/env node`: their node is beside them
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: [...new Set([npm, ari].filter(Boolean).map((p) => dirname(p!)))].concat(process.env.PATH ?? '').join(delimiter) }
  delete env.ELECTRON_RUN_AS_NODE
  const step = async (name: 'npm' | 'service', file: string, args: readonly string[]) => {
    const n = name === 'npm' || steps === 1 ? 1 : 2
    set({ phase: 'running', ari: Boolean(ari), step: n, steps, tail: [] })
    const r = await run(file, args, env, io.limits[name], (out) => set({ phase: 'running', ari: Boolean(ari), step: n, steps, tail: redact(out, secrets()) }))
    if (r.code === 0 && !r.timedOut) return true
    set({ phase: 'failed', ari: Boolean(ari), step: n, steps, tail: redact(r.out, secrets()), cause: causeOf(name, r) })
    return false
  }
  if (!ari) {
    if (!(await step('npm', npm!, NPM_ARGS))) return
    ari = [join(dirname(npm!), 'ari')].find(runnable) ?? onPath('ari', env.PATH)
    if (!ari) { set({ phase: 'failed', ari: false, step: 1, steps, tail: ["npm finished, but 'ari' isn't on its PATH"], cause: 'npm' }); return }
  }
  if (!(await step('service', ari, SERVICE_ARGS))) return
  for (let i = 0; i < io.pollN; i++) {
    if (await connected()) { set({ phase: 'done', ari: true, at: Date.now() }); return }
    await new Promise((r) => setTimeout(r, io.pollMs))
  }
  set({ phase: 'failed', ari: true, step: steps, steps, tail: [], cause: 'noanswer' })
}

/** The token in ARI's service file, to cut out of any output (`ari service install` prints an address). */
export function serviceToken(file: string): string[] {
  try { const t = JSON.parse(readFileSync(file, 'utf8')).token; return typeof t === 'string' ? [t] : [] } catch { return [] }
}
