// The worker against a fake ARI on a random port, with its service file in a temporary config folder.
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as main from './worker'
import { fakeTeam } from './fake'

const TOKEN = 'test-token-0123456789'
let cleanup: (() => Promise<void>)[] = []
afterEach(async () => { for (const c of cleanup) await c(); cleanup = [] })

async function fakeAri(answer: (req: http.IncomingMessage) => [number, string]) {
  const seen: http.IncomingHttpHeaders[] = []
  const server = http.createServer((req, res) => {
    seen.push(req.headers)
    const [status, body] = answer(req)
    res.statusCode = status
    res.end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  return { port, seen, close: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections() }) }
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
  assert.deepEqual(bar(r.host), ['1 working · ○2 pending · Needs you'])
  const everything = JSON.stringify([r.worker.logs, r.worker.posts, r.host.data(), r.host.calls, r.state])
  assert.ok(!everything.includes(TOKEN), 'the token stays in the worker')
  assert.deepEqual(r.host.data().storage.last, team, 'the last team is kept for when ARI is off')
  assert.deepEqual(r.worker.refusals, [])
  await r.done()
})

test('the open link signs in once and names the bot; it is the only answer with the token', async () => {
  const r = await run({ token: TOKEN }, () => [200, JSON.stringify(fakeTeam())])
  const { url } = await r.worker.request('ari.openUrl', { bot: 'demo Dev' })
  assert.equal(url, `http://127.0.0.1:${r.ari.port}/?bot=demo+Dev&t=${TOKEN}`)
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
