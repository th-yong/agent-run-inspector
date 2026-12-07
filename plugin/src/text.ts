// Words both the status bar (worker) and the panel use.
import type { Team, TeamState } from './protocol'

export const MIN_ARI = '0.27.0' // the first Agent Run Inspector whose GET /api/team has the bars and each bot's run and items

/** "3 working · ○2 pending", "3 working", or "Team idle". */
export function summary(counts: Team['counts']): string {
  if (!counts.working && !counts.pending) return 'Team idle'
  return [`${counts.working} working`, ...(counts.pending ? [`○${counts.pending} pending`] : [])].join(' · ')
}

export function statusBarText(state: TeamState): string {
  switch (state.status) {
    case 'off': return 'ARI off'
    case 'missing': return 'ARI not installed'
    case 'signin': return 'ARI sign-in'
    case 'update': return 'ARI update'
  }
  if (!state.team) return 'ARI'
  return summary(state.team.counts) + (state.team.counts.needsYou ? ' · Needs you' : '')
}
