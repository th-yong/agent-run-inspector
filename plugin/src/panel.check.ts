// `orca plugin check` and `orca plugin shot --scenario`: each state with made-up data (the worker is stubbed).
import { defineCheck } from 'orca/testing'
import { fakeTeam } from './fake'
import type { TeamState } from './protocol'

const scenario = (state: TeamState) => ({ requests: { 'team.get': () => state, 'team.watch': () => null, 'ari.openUrl': () => ({ url: null }) } })
const team = fakeTeam(Date.now(), 11)

export default defineCheck({
  loading: scenario({ status: 'loading', team: null }),
  ok: scenario({ status: 'ok', team }),
  quiet: scenario({ status: 'ok', team: { ...team, mail: [], counts: { working: 0, pending: 0, needsYou: 0 } } }),
  off: scenario({ status: 'off', team }),
  signin: scenario({ status: 'signin', team }),
  update: scenario({ status: 'update', team, ariVersion: '0.22.1' }),
  updateEmpty: scenario({ status: 'update', team: null, ariVersion: '0.22.1' }),
  missing: scenario({ status: 'missing', team: null })
})
