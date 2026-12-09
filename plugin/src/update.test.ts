// The "Update available" strip: semver order, and when it shows (between MIN_ARI and the paired ARI_VERSION).
import { assert, test } from 'orca/testing'
import { fakeTeam } from './fake'
import { ARI_VERSION, COMMANDS, MIN_ARI } from './text'
import { compareVersions, problemOf, updateNotice } from './view'

test('compareVersions: semver order; a prerelease before its release; garbage is null', () => {
  assert.ok(compareVersions('0.30.1', '0.33.6')! < 0)
  assert.ok(compareVersions('0.33.10', '0.33.9')! > 0, 'numbers, not strings')
  assert.ok(compareVersions('1.0.0', '0.99.99')! > 0)
  assert.equal(compareVersions('0.33.6', '0.33.6'), 0)
  assert.equal(compareVersions('v0.33.6', '0.33.6+build.7'), 0, 'a leading v and build metadata do not count')
  assert.ok(compareVersions('0.33.6-rc.1', '0.33.6')! < 0)
  assert.ok(compareVersions('0.33.6-rc.2', '0.33.6-rc.10')! < 0, 'numeric identifiers as numbers')
  assert.ok(compareVersions('0.33.6-1', '0.33.6-alpha')! < 0, 'numeric before alphanumeric')
  assert.ok(compareVersions('0.33.6-alpha', '0.33.6-alpha.1')! < 0, 'fewer identifiers first')
  assert.ok(compareVersions('0.33.6-beta', '0.33.6-alpha')! > 0)
  for (const bad of ['', 'latest', '0.33', '0.33.x', '1.2.3.4', 'abc', '0.33.6-']) assert.equal(compareVersions(bad, '0.33.6'), null, bad)
})

test('update notice: only between MIN_ARI and the paired version; the two commands, no button', () => {
  const at = (version: string | null) => updateNotice({ status: 'ok', team: { ...fakeTeam(), version } })
  assert.equal(at('0.26.9'), null, 'below MIN_ARI: the blocking box instead')
  assert.deepEqual(at(MIN_ARI), { from: MIN_ARI, to: ARI_VERSION, commands: [COMMANDS.npm, COMMANDS.service] })
  assert.equal(at('0.30.1')?.to, ARI_VERSION)
  assert.equal(at(`${ARI_VERSION}-rc.1`)?.from, `${ARI_VERSION}-rc.1`, 'a prerelease of the paired one is older')
  assert.equal(at(ARI_VERSION), null, 'equal')
  assert.equal(at('99.0.0'), null, 'newer')
  assert.equal(at('garbage'), null)
  assert.equal(at(null), null)
  assert.equal(updateNotice({ status: 'update', team: { ...fakeTeam(), version: '0.24.0' }, ariVersion: '0.24.0' }), null, 'too old: problemOf')
  assert.equal(updateNotice({ status: 'off', team: { ...fakeTeam(), version: '0.30.1' } }), null, 'off: the install card')
  assert.equal(updateNotice({ status: 'ok', team: fakeTeam() }), null, 'the fake team is the paired one')
  assert.equal(updateNotice({ status: 'ok', team: { ...fakeTeam(), version: '0.30.1' }, dismissed: ARI_VERSION }), null, '× hid it for this paired version')
  assert.equal(updateNotice({ status: 'ok', team: { ...fakeTeam(), version: '0.30.1' }, dismissed: '0.33.0' })?.to, ARI_VERSION, 'an older dismiss: shown again')
  assert.equal(problemOf({ status: 'update', team: null, ariVersion: '0.26.1' })?.title, `Update Agent Run Inspector to ${MIN_ARI}+`, 'the blocking box is unchanged')
  assert.equal(COMMANDS.npm, `npm i -g --ignore-scripts agent-run-inspector@${ARI_VERSION}`)
  assert.equal(COMMANDS.service, 'ari service install --no-open --no-dock')
})
