import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { fakeTeam } from './fake'
import type { TeamState } from './protocol'

const host = (state: TeamState, opened: string[] = []) =>
  mockHost({
    requests: {
      'team.get': () => state,
      'team.watch': () => null,
      'ari.openUrl': ({ bot }: { bot?: string }) => { opened.push(bot ?? 'home'); return { url: 'http://127.0.0.1:1/' } }
    }
  })

test('ok: summary, bots by team (the smaller team folded), Needs you, last-hour messages with Show all', async () => {
  const view = await mount(panel, { host: host({ status: 'ok', team: fakeTeam(Date.now(), 11) }) })
  assert.ok(view.find({ text: '1 working · ○2 pending' }))
  assert.ok(view.find({ label: 'demo Dev' }))
  assert.ok(view.find({ text: 'Needs you' }))
  assert.ok(view.find({ type: 'Collapsible' }))
  assert.equal(view.findAll({ label: /→/ }).length, panel.MAIL_SHOWN)
  await view.press({ text: 'Show all 11' })
  assert.equal(view.findAll({ label: /→/ }).length, 11)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('a bot row and the header button open ARI', async () => {
  const opened: string[] = []
  const view = await mount(panel, { host: host({ status: 'ok', team: fakeTeam() }, opened) })
  await view.press({ label: 'Open Agent Run Inspector' })
  await view.press({ label: 'demo Dev' })
  assert.deepEqual(opened, ['home', 'demo Dev'])
  assert.equal(view.host.callsOf('shell.openExternal').length, 2)
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('off, sign-in, update keep the last team under a callout; not installed is an empty state', async () => {
  for (const [status, text] of [['off', "Agent Run Inspector isn't running"], ['signin', "Can't sign in to Agent Run Inspector"], ['update', 'Update Agent Run Inspector to 0.23.0+']] as const) {
    const view = await mount(panel, { host: host({ status, team: fakeTeam() }) })
    assert.ok(view.find({ label: text }) ?? view.find({ text }), status)
    assert.ok(view.find({ text: 'Last known: 1 working · ○2 pending' }), status)
    await view.unmount()
  }
  const old = await mount(panel, { host: host({ status: 'update', team: null, ariVersion: '0.22.1' }) })
  assert.ok(old.find({ text: 'Team view needs 0.23.0 · you have 0.22.1' }))
  assert.equal(old.find({ type: 'Callout' }), null, 'update is a neutral box, not a callout')
  await old.unmount()
  const view = await mount(panel, { host: host({ status: 'missing', team: null }) })
  assert.ok(view.find({ label: "Agent Run Inspector isn't installed" }))
  await view.unmount()
})

test('no messages in the last hour', async () => {
  const view = await mount(panel, { host: host({ status: 'ok', team: { ...fakeTeam(), mail: [], counts: { working: 0, pending: 0, needsYou: 0 } } }) })
  assert.ok(view.find({ label: 'No bot-to-bot messages in the last hour' }))
  assert.ok(view.find({ text: 'Team idle' }))
  await view.unmount()
})
