// "Install ARI" in the worker with child_process mocked (io.spawn): nothing real runs here, ever. npm, ari and the
// login shell are empty files in a temporary folder; the fake spawn plays them. ARI is a fake on a random port.
import { afterEach, assert, beforeEach, mockHost, mountWorker, test } from 'orca/testing'
import { EventEmitter } from 'node:events'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as main from './worker'
import { causeOf, io, NPM_ARGS, redact, SERVICE_ARGS } from './install'
import { COMMANDS } from './text'
import { fakeTeam } from './fake'
import type { TeamState } from './protocol'

type Call = { file: string; args: string[]; opts: { env?: NodeJS.ProcessEnv; shell?: boolean; detached?: boolean }; stdin: string; pid: number }
/** `hang`: never exits by itself; `stubborn`: its group outlives SIGTERM (npm's children), SIGKILL ends it. */
type Play = (c: Call) => { out?: string; code?: number; hang?: boolean; stubborn?: boolean; then?: () => void }
let calls: Call[] = []
let kills: [number, string | number][] = [] // io.kill's signals, probes (0) left out
const groups = new Map<number, { stubborn: boolean }>() // process groups still alive
let pids = 1000
io.kill = (pid: number, sig: string | number) => {
  const g = groups.get(-pid)
  if (!g) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' })
  if (sig === 0) return
  kills.push([pid, sig])
  if (sig === 'SIGKILL' || !g.stubborn) groups.delete(-pid)
}
io.killMs = 40
let play: Play = () => { throw new Error('nothing may run') }
io.spawn = ((file: string, args: string[], opts: Call['opts']) => {
  const c: Call = { file, args, opts, stdin: '', pid: ++pids }
  calls.push(c)
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(), stderr: new EventEmitter(),
    stdin: { end: (s: string) => { c.stdin = s } },
    pid: c.pid,
    kill: () => {}
  })
  const r = play(c)
  groups.set(c.pid, { stubborn: Boolean(r.stubborn) })
  setTimeout(() => {
    if (r.out) child.stdout.emit('data', Buffer.from(r.out))
    r.then?.()
    if (!r.hang) { groups.delete(c.pid); child.emit('close', r.code ?? 0) }
  }, 1)
  return child
}) as never
io.pollMs = 10

const env0 = { HOME: process.env.HOME, PATH: process.env.PATH, SHELL: process.env.SHELL, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME }
let dirs: string[] = []
let ends: (() => Promise<void>)[] = []
beforeEach(() => { calls = []; kills = []; io.killMs = 40; play = () => ({ code: 1 }); io.limits = { npm: 180_000, service: 60_000 } })
afterEach(async () => {
  for (const e of ends) await e()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  ends = []; dirs = []
  for (const [k, v] of Object.entries(env0)) if (v === undefined) delete process.env[k]; else process.env[k] = v
})

const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'ari-install-')); dirs.push(d); return d }
const exe = (dir: string, name: string) => { const p = join(dir, name); writeFileSync(p, ''); chmodSync(p, 0o755); return p }

/** A fake ARI on a random port; `up()` writes the service file pointing at it, as `ari service install` would. */
async function setup() {
  const server = http.createServer((_q, res) => { res.end(JSON.stringify(fakeTeam())) })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const cfg = tmp(); process.env.XDG_CONFIG_HOME = cfg
  const bin = tmp(); process.env.PATH = bin
  const shellDir = tmp(); process.env.SHELL = exe(shellDir, 'zsh')
  const up = () => { mkdirSync(join(cfg, 'agent-run-inspector'), { recursive: true }); writeFileSync(join(cfg, 'agent-run-inspector', 'service.json'), JSON.stringify({ port, token: 'tok-0123456789abcdef' })) }
  const worker = await mountWorker(main, { host: mockHost() })
  ends.push(async () => { await worker.deactivate(); await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections() }) })
  const get = () => worker.request('team.get') as Promise<TeamState>
  const until = async (ok: (s: TeamState) => boolean) => {
    for (let i = 0; i < 500; i++) { const s = await get(); if (ok(s)) return s; await new Promise((r) => setTimeout(r, 5)) }
    throw new Error(`never: ${JSON.stringify((await get()).install)}`)
  }
  return { worker, bin, cfg, shell: process.env.SHELL, up, get, until }
}
const ran = () => calls.map((c) => [c.file, ...c.args].join(' '))

test('the commands are fixed argument arrays, the ones the card shows; no sudo, no shell', () => {
  assert.equal(NPM_ARGS.join(' '), COMMANDS.npm.replace(/^npm /, ''))
  assert.equal(SERVICE_ARGS.join(' '), COMMANDS.service.replace(/^ari /, ''))
  assert.ok(![...NPM_ARGS, ...SERVICE_ARGS].some((a) => /sudo|prefix/.test(a)))
  // the catalog's review: one exact version (no floating latest), no install scripts, the Dock left alone
  assert.match(NPM_ARGS.at(-1)!, /^agent-run-inspector@\d+\.\d+\.\d+$/)
  assert.ok(NPM_ARGS.includes('--ignore-scripts'))
  assert.ok(SERVICE_ARGS.includes('--no-dock'))
})

test('before a press npm and ari never run: with npm on PATH no process at all', async () => {
  const t = await setup()
  exe(t.bin, 'npm')
  await new Promise((r) => setTimeout(r, 30)) // activate asked ARI (the status bar): no panel, nothing looked up
  assert.deepEqual(calls, [])
  const s = await t.get()
  assert.equal(s.status, 'missing')
  assert.deepEqual(s.install, { phase: 'idle', ari: false })
  await new Promise((r) => setTimeout(r, 30))
  assert.deepEqual(calls, [])
})

test('before a press, npm off the PATH: the card looks once through the login shell (read-only), then shows node/npm missing', async () => {
  const t = await setup()
  await new Promise((r) => setTimeout(r, 30))
  assert.deepEqual(calls, [], 'no panel yet: nothing')
  play = (c) => (c.file === t.shell ? { out: 'npm=\nari=\n' } : { code: 1 })
  await t.get()
  const s = await t.until((x) => x.install?.phase === 'nonode')
  await t.get(); await t.get()
  assert.deepEqual((calls as Call[]).map((c) => [c.file, c.args[0]]), [[t.shell, '-lc']], 'once per showing, never npm or ari')
  assert.equal(s.install?.ari, false)
})

test('before a press, the login shell finds ari: "Install ARI" with only the service command, nothing else ran', async () => {
  const t = await setup()
  const nvm = tmp(); const ari = exe(nvm, 'ari')
  play = (c) => (c.file === t.shell ? { out: `npm=\nari=${ari}\n` } : { code: 1 })
  await t.get()
  const s = await t.until((x) => x.install?.ari === true)
  assert.equal(s.install?.phase, 'idle')
  assert.equal(calls.length, 1)
})

test('ari already on PATH at start: the card offers one command', async () => {
  process.env.XDG_CONFIG_HOME = tmp() // no service file: never the real one
  const bin = tmp(); exe(bin, 'ari'); process.env.PATH = bin
  const worker = await mountWorker(main, { host: mockHost() })
  ends.push(() => worker.deactivate())
  assert.equal(((await worker.request('team.get')) as TeamState).install?.ari, true)
  assert.deepEqual(calls, [])
})

test('a press: npm on PATH, npm i -g then ari service install by absolute path, then connected; a second press runs nothing more', async () => {
  const t = await setup()
  const npm = exe(t.bin, 'npm')
  play = (c) => (c.file === npm ? { out: 'added 84 packages in 3s\n', then: () => exe(t.bin, 'ari') } : c.args[0] === 'service' ? { out: 'installed\n', then: t.up } : { code: 1 })
  await t.worker.request('install.start')
  await t.worker.request('install.start')
  const s = await t.until((x) => x.install?.phase === 'done')
  assert.equal(s.status, 'ok')
  assert.deepEqual(ran().filter((x) => !x.includes(' -lc ')), [`${npm} i -g --ignore-scripts agent-run-inspector@0.33.11`, `${join(t.bin, 'ari')} service install --no-open --no-dock`])
  assert.ok(calls.every((c) => c.opts.shell === false && !c.file.includes('sudo')))
  assert.ok(calls.find((c) => c.file === npm)!.opts.env!.PATH!.startsWith(t.bin), 'npm\'s node is beside it')
  assert.equal(calls.find((c) => c.file === npm)!.opts.env!.ELECTRON_RUN_AS_NODE, undefined)
})

test('a press with ari installed: only ari service install', async () => {
  const t = await setup()
  const ari = exe(t.bin, 'ari')
  play = (c) => (c.file === ari ? { then: t.up } : { code: 1 })
  await t.worker.request('install.start')
  await t.until((x) => x.install?.phase === 'done')
  assert.deepEqual(ran(), [`${ari} service install --no-open --no-dock`])
})

test('npm only in the login shell (nvm, Homebrew): found with $SHELL -lc, run by that path', async () => {
  const t = await setup()
  const nvm = tmp(); const npm = exe(nvm, 'npm')
  play = (c) => (c.file === t.shell ? { out: `Welcome!\nnpm=${npm}\nari=\n` } : c.file === npm ? { then: () => exe(nvm, 'ari') } : c.args[0] === 'service' ? { then: t.up } : { code: 1 })
  await t.worker.request('install.start')
  await t.until((x) => x.install?.phase === 'done')
  assert.deepEqual(calls[0].args, ['-lc', 'printf "npm=%s\\nari=%s\\n" "$(command -v npm)" "$(command -v ari)"'])
  assert.deepEqual(ran().slice(1), [`${npm} i -g --ignore-scripts agent-run-inspector@0.33.11`, `${join(nvm, 'ari')} service install --no-open --no-dock`])
  assert.ok(calls[1].opts.env!.PATH!.startsWith(nvm))
})

test('npm and ari nowhere: "node/npm missing", nothing but the lookup ran; "Check again" only looks again', async () => {
  const t = await setup()
  play = (c) => (c.file === t.shell ? { out: 'npm=\nari=\n' } : { code: 1 })
  await t.worker.request('install.start')
  const s = await t.until((x) => x.install?.phase === 'nonode')
  assert.equal(s.install?.ari, false)
  await t.worker.request('install.check')
  assert.equal((await t.get()).install?.phase, 'nonode')
  assert.equal(calls.length, 2)
  assert.ok(calls.every((c) => c.file === t.shell))
  // node installed meanwhile: "Check again" brings "Install ARI" back, still running nothing
  const npm = exe(t.bin, 'npm'); void npm
  await t.worker.request('install.check')
  assert.equal((await t.get()).install?.phase, 'idle')
  assert.equal(calls.length, 2)
})

test('a permission error: failed at 1/2, "permission", the output redacted; no ari step, no sudo, no prefix change', async () => {
  const t = await setup()
  const npm = exe(t.bin, 'npm')
  play = (c) => (c.file === npm ? { code: 243, out: 'npm ERR! code EACCES\nnpm ERR! syscall mkdir\nnpm ERR! path /usr/local/lib/node_modules/agent-run-inspector\nnpm ERR! log /Users/someone/.npm/_logs/x.log\nnpm ERR! errno -13\n' } : { code: 1 })
  await t.worker.request('install.start')
  const s = await t.until((x) => x.install?.phase === 'failed')
  assert.deepEqual([s.install?.cause, s.install?.step, s.install?.steps], ['permission', 1, 2])
  assert.equal(s.install?.tail?.length, 4)
  assert.ok(!JSON.stringify(s.install).includes('/Users/someone'))
  assert.deepEqual(ran().filter((x) => !x.includes(' -lc ')), [`${npm} i -g --ignore-scripts agent-run-inspector@0.33.11`])
  // "Try again" runs it again, once
  await t.worker.request('install.start')
  await t.until((x) => calls.filter((c) => c.file === npm).length === 2 && x.install?.phase === 'failed')
})

test('a network error and a step past its time: failed, each with its cause', async () => {
  const t = await setup()
  const npm = exe(t.bin, 'npm')
  play = (c) => (c.file === npm ? { code: 1, out: 'npm ERR! code ENOTFOUND\nnpm ERR! request to https://registry.npmjs.org failed\n' } : { code: 1 })
  await t.worker.request('install.start')
  assert.equal((await t.until((x) => x.install?.phase === 'failed')).install?.cause, 'network')
  io.limits = { npm: 20, service: 20 }
  play = (c) => (c.file === npm ? { hang: true, out: 'fetching…\n' } : { code: 1 })
  await t.worker.request('install.start')
  const s = await t.until((x) => x.install?.phase === 'failed' && x.install.cause === 'timeout')
  assert.equal(s.install?.step, 1)
})

test('a step past its time ends npm\'s whole process group (SIGTERM, then SIGKILL), and "Try again" waits until it is gone', async () => {
  const t = await setup()
  const npm = exe(t.bin, 'npm')
  io.limits = { npm: 20, service: 20 }
  io.killMs = 300 // room to press again between SIGTERM and SIGKILL
  play = (c) => (c.file === npm ? { hang: true, stubborn: true, out: 'fetching…\n' } : { code: 1 })
  await t.worker.request('install.start')
  const first = await t.until(() => kills.length === 1)
  const pid = calls.find((c) => c.file === npm)!.pid
  assert.deepEqual(kills, [[-pid, 'SIGTERM']], 'the group, not only npm')
  assert.ok(calls.every((c) => c.opts.detached === true), 'each command its own group')
  assert.equal(first.install?.phase, 'running', 'still locked while its children live')
  await t.worker.request('install.start') // a press now: nothing new runs beside the old one
  assert.equal(calls.filter((c) => c.file === npm).length, 1)
  const s = await t.until((x) => x.install?.phase === 'failed')
  assert.deepEqual(kills, [[-pid, 'SIGTERM'], [-pid, 'SIGKILL']])
  assert.equal(groups.has(pid), false)
  assert.equal(s.install?.cause, 'timeout')
  assert.equal(calls.filter((c) => c.file === npm).length, 1)
})

test('ARI answers after all when "Install ARI" is pressed: connected, nothing installed', async () => {
  const t = await setup()
  exe(t.bin, 'npm')
  t.up()
  await t.worker.request('install.start')
  const s = await t.until((x) => x.install?.phase === 'done')
  assert.equal(s.status, 'ok')
  assert.deepEqual(calls.filter((c) => !c.args.includes('-lc')), [], 'no npm, no ari')
})

test('step 2 fails: "service" at 2/2', async () => {
  const t = await setup()
  const npm = exe(t.bin, 'npm')
  play = (c) => (c.file === npm ? { then: () => exe(t.bin, 'ari') } : c.args[0] === 'service' ? { code: 1, out: 'Error: launchctl failed\n' } : { code: 1 })
  await t.worker.request('install.start')
  const s = await t.until((x) => x.install?.phase === 'failed')
  assert.deepEqual([s.install?.cause, s.install?.step, s.install?.tail], ['service', 2, ['Error: launchctl failed']])
})

test('Copy: pbcopy by absolute path with the commands, nothing else', async () => {
  const t = await setup()
  play = () => ({})
  assert.deepEqual(await t.worker.request('install.copy', { ari: false }), { ok: true })
  assert.deepEqual(await t.worker.request('install.copy', { ari: true }), { ok: true })
  assert.deepEqual(calls.map((c) => [c.file, c.args, c.stdin]), [
    ['/usr/bin/pbcopy', [], 'npm i -g --ignore-scripts agent-run-inspector@0.33.11\nari service install --no-open --no-dock'], ['/usr/bin/pbcopy', [], 'ari service install --no-open --no-dock']])
})

test('redact: colour codes, tokens, the sign-in link, the home folder; 4 lines', () => {
  process.env.HOME = '/Users/someone'
  const out = redact('\x1b[32mok\x1b[0m\nhttp://127.0.0.1:7999/?t=abc123secret\nAuthorization: Bearer abcdef\n//registry/:_authToken=npm_abcdefghijklmnopqrstuvwxyz\nlog /Users/someone/x and /Users/other/y\nservice tok-0123456789abcdef\n', ['tok-0123456789abcdef'])
  assert.deepEqual(out, ['Authorization: Bearer …', '//registry/:_authToken=…', 'log ~/x and ~/y', 'service …'])
  assert.ok(!JSON.stringify(redact('http://127.0.0.1:7999/?t=abc123secret')).includes('abc123secret'))
})

test('causeOf: only npm\'s step can be permission or network', () => {
  const r = (out: string, timedOut = false) => ({ code: 1, timedOut, out })
  assert.equal(causeOf('npm', r('EPERM: operation not permitted')), 'permission')
  assert.equal(causeOf('service', r('EACCES')), 'service')
  assert.equal(causeOf('npm', r('getaddrinfo EAI_AGAIN registry.npmjs.org')), 'network')
  assert.equal(causeOf('npm', r('', true)), 'timeout')
  assert.equal(causeOf('npm', r('npm ERR! something else')), 'npm')
})
