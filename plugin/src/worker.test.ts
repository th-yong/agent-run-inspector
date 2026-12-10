// The worker against a fake ARI on a random port, with its service file in a temporary config folder.
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as main from './worker'
import { fakeSystem, fakeTeam } from './fake'
import { ARI_VERSION } from './text'

const TOKEN = 'test-token-0123456789'
let cleanup: (() => Promise<void>)[] = []
afterEach(async () => { for (const c of cleanup) await c(); cleanup = [] })

async function fakeAri(answer: (req: http.IncomingMessage) => [number, string]) {
  const seen: http.IncomingHttpHeaders[] = []
  const urls: string[] = []
  const server = http.createServer((req, res) => {
    seen.push(req.headers); urls.push(req.url ?? '')
    const [status, body] = answer(req)
    res.statusCode = status
    res.end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  return { port, seen, urls, close: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections() }) }
}

function config(service?: object): string {
  const dir = mkdtempSync(join(tmpdir(), 'ari-plugin-'))
  if (service) {
    mkdirSync(join(dir, 'agent-run-inspector'))
    writeFileSync(join(dir, 'agent-run-inspector', 'service.json'), JSON.stringify(service))
  }
  process.env.XDG_CONFIG_HOME = dir
  return dir
}

const bar = (host: { calls: readonly { method: string; params: unknown }[] }) =>
  host.calls.filter((c) => c.method === 'statusBar.update').map((c) => (c.params as { text: string }).text)

async function run(service: object | undefined, answer: (req: http.IncomingMessage) => [number, string]) {
  const ari = await fakeAri(answer)
  const dir = config(service && { port: ari.port, ...service })
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  cleanup.push(async () => { await worker.deactivate(); await ari.close(); rmSync(dir, { recursive: true, force: true }) })
  const state = await worker.request('team.get')
  return { ari, dir, host, worker, state, done: async () => {} }
}

test('ok: sends the Bearer token without Origin, hands the team on, and keeps the token out of logs, storage and posts', async () => {
  const team = fakeTeam(1_000_000)
  const r = await run({ token: TOKEN }, () => [200, JSON.stringify(team)])
  assert.equal(r.state.status, 'ok')
  assert.deepEqual(r.state.team, team)
  assert.equal(r.ari.seen[0].authorization, `Bearer ${TOKEN}`)
  assert.equal(r.ari.seen[0].origin, undefined)
  assert.deepEqual(bar(r.host), ['1 working · ○3 pending · Needs you'])
  const everything = JSON.stringify([r.worker.logs, r.worker.posts, r.host.data(), r.host.calls, r.state])
  assert.ok(!everything.includes(TOKEN), 'the token stays in the worker')
  assert.deepEqual(r.host.data().storage.last, team, 'the last team is kept for when ARI is off')
  assert.deepEqual(r.worker.refusals, [])
  await r.done()
})

test('× on "Update available": kept in storage:own, so it stays hidden across refreshes and a restart', async () => {
  const team = { ...fakeTeam(), version: '0.30.1' }
  const r = await run({ token: TOKEN }, () => [200, JSON.stringify(team)])
  assert.equal(r.state.dismissed, undefined)
  await r.worker.request('update.dismiss')
  assert.equal(r.host.data().storage.dismissed, ARI_VERSION)
  assert.equal((await r.worker.request('team.get')).dismissed, ARI_VERSION)
  const again = await mountWorker(main, { host: mockHost({ storage: { dismissed: ARI_VERSION } }) })
  cleanup.push(async () => { await again.deactivate() })
  assert.equal((await again.request('team.get')).dismissed, ARI_VERSION, 'read back at start')
})

test('the open link signs in once and names the run; it is the only answer with the token', async () => {
  const r = await run({ token: TOKEN }, () => [200, JSON.stringify(fakeTeam())])
  const { url } = await r.worker.request('ari.openUrl', { s: 'run-0001' })
  assert.equal(url, `http://127.0.0.1:${r.ari.port}/?s=run-0001&t=${TOKEN}`)
  await r.done()
})

test('not installed: no service file', async () => {
  const r = await run(undefined, () => [200, '{}'])
  assert.equal(r.state.status, 'missing')
  assert.deepEqual(bar(r.host), ['ARI not installed'])
  await r.done()
})

test('off: nothing answers on the port', async () => {
  const ari = await fakeAri(() => [200, '{}'])
  await ari.close()
  const dir = config({ port: ari.port, token: TOKEN })
  const worker = await mountWorker(main, { host: mockHost({ storage: { last: fakeTeam(5) } }) })
  cleanup.push(async () => { await worker.deactivate(); rmSync(dir, { recursive: true, force: true }) })
  const state = await worker.request('team.get')
  assert.equal(state.status, 'off')
  assert.equal(state.team?.at, fakeTeam(5).at, 'the last team stays, dimmed')
})

test('sign-in: 401, the file read again, 401 again, and the cookie is refused too', async () => {
  const r = await run({ token: TOKEN }, () => [401, 'Unauthorized'])
  assert.equal(r.state.status, 'signin')
  assert.equal(r.ari.seen.length, 3)
  await r.done()
})

test('update: an ARI before /api/team turns the header away but takes the cookie; a 404 says the same', async () => {
  const old = await run({ token: TOKEN }, (req) => (req.url === '/api/meta' && req.headers.cookie ? [200, '{"version":"0.22.1","latest":null}'] : [401, '']))
  assert.equal(old.state.status, 'update')
  assert.equal(old.state.ariVersion, '0.22.1')
  await old.done()
  const r = await run({ token: TOKEN }, () => [404, ''])
  assert.equal(r.state.status, 'update')
  assert.deepEqual(bar(r.host), ['ARI update'])
  await r.done()
})

test('update: a 0.23 to 0.26 ARI answers /api/team without the lanes or the bots\' items; its team is kept, its version shown', async () => {
  const { lanes, ...old } = fakeTeam()
  const r = await run({ token: TOKEN }, () => [200, JSON.stringify({ ...old, version: '0.24.0' })])
  assert.equal(r.state.status, 'update')
  assert.equal(r.state.ariVersion, '0.24.0')
  assert.equal(r.state.team?.counts.working, 1)
  await r.done()
  const t = fakeTeam()
  const r26 = await run({ token: TOKEN }, () => [200, JSON.stringify({ ...t, version: '0.26.1', bots: t.bots.map(({ work, sid, ...b }) => b) })])
  assert.equal(r26.state.status, 'update')
  assert.equal(r26.state.ariVersion, '0.26.1')
  await r26.done()
})

test('team.window: asks ARI for one earlier window with the token, and only for a window ARI takes', async () => {
  const win = { lanes: fakeTeam(1_000_000).lanes, first: 5 }
  const r = await run({ token: TOKEN }, (req) => (req.url === '/api/team?from=100000&to=1000000' ? [200, JSON.stringify(win)] : req.url === '/api/team' ? [200, JSON.stringify(fakeTeam())] : [500, '']))
  assert.deepEqual(await r.worker.request('team.window', { from: 100_000, to: 1_000_000 }), win)
  assert.equal(r.ari.seen.at(-1)?.authorization, `Bearer ${TOKEN}`)
  assert.equal(await r.worker.request('team.window', { from: 0, to: 900_000 }), null, 'ARI did not answer 200')
  const before = r.ari.seen.length
  for (const [from, to] of [[5, 1], [0, 7 * 60 * 60_000], [0.5, 120_000], [-1, 120_000]]) assert.equal(await r.worker.request('team.window', { from, to }), null, `${from}-${to}`)
  assert.equal(r.ari.seen.length, before, 'a bad window never reaches ARI')
  await r.done()
})

test('this computer\'s load: asked only while a panel watches, with the token, never without one', async () => {
  const sys = fakeSystem(1_000_000)
  const r = await run({ token: TOKEN }, (req) => (req.url === '/api/system?since=0' ? [200, JSON.stringify(sys)] : [200, JSON.stringify(fakeTeam())]))
  assert.equal(r.state.status, 'ok')
  assert.equal(r.state.system, undefined)
  assert.ok(!r.ari.urls.some((u) => u.startsWith('/api/system')), 'no panel: no /api/system')
  void r.worker.request('team.watch').catch(() => {}) // a panel opens
  let s = await r.worker.request('team.get')
  for (let i = 0; i < 50 && !s.system; i++) { await new Promise((ok) => setTimeout(ok, 20)); s = await r.worker.request('team.get') }
  assert.deepEqual(s.system, sys)
  const i = r.ari.urls.indexOf('/api/system?since=0')
  assert.equal(r.ari.seen[i].authorization, `Bearer ${TOKEN}`)
  assert.equal(r.ari.seen[i].origin, undefined)
  assert.ok(!JSON.stringify(r.host.data().storage).includes('history'), 'the load is never stored')
  let answered = false
  const held = r.worker.request('team.watch').then(() => { answered = true })
  await new Promise((ok) => setTimeout(ok, 20))
  await r.worker.request('team.unwatch') // the page was hidden
  await held
  assert.ok(answered, 'team.unwatch answers the held watches')
  await r.done()
})

test('an ARI before /api/system (401 or 404) or a reply of another shape: no load, and the team stays ok', async () => {
  for (const answer of [[401, 'Unauthorized'], [404, ''], [200, JSON.stringify(fakeTeam())], [200, '{"t":1,"cpu":"x"}']] as [number, string][]) {
    const r = await run({ token: TOKEN }, (req) => (req.url?.startsWith('/api/system') ? answer : [200, JSON.stringify(fakeTeam())]))
    void r.worker.request('team.watch').catch(() => {})
    for (let i = 0; i < 50 && !r.ari.urls.some((u) => u.startsWith('/api/system')); i++) await new Promise((ok) => setTimeout(ok, 20))
    await new Promise((ok) => setTimeout(ok, 50))
    const s = await r.worker.request('team.get')
    assert.equal(s.status, 'ok', `${answer[0]}`)
    assert.equal(s.system, undefined, `${answer[0]} ${answer[1].slice(0, 12)}`)
      await r.done()
  }
})
