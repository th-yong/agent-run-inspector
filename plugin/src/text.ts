// Words both the status bar (worker) and the panel use.
import type { Team, TeamState } from './protocol'

/** "Install ARI"'s two steps' time limits. */
export const STEP_MS = { npm: 180_000, service: 60_000 }
/** The exact Agent Run Inspector "Install ARI" installs: the repo's own version, released with this plugin (a test at
 *  the repo root fails when it isn't package.json's). Never a floating tag. */
export const ARI_VERSION = '0.33.14'
/** The commands it runs, as the card shows and Copy copies them (install.ts runs them as argument arrays). ARI has no
 *  install scripts, so --ignore-scripts takes nothing from it; --no-dock: the service install leaves the Dock alone. */
export const COMMANDS = { npm: `npm i -g --ignore-scripts agent-run-inspector@${ARI_VERSION}`, service: 'ari service install --no-open --no-dock' }
/** What the service install leaves outside Orca, kept when this plugin is removed; the card and README say it. */
export const LEAVES = {
  lead: 'Stays on your Mac after you remove this plugin:',
  paths: ['~/Library/LaunchAgents/io.github.th-yong.agent-run-inspector.plist', '~/Library/LaunchAgents/io.github.th-yong.agent-run-inspector.login.plist',
    '~/Applications/Agent Run Inspector.app', '~/.config/agent-run-inspector/service.json', '~/Library/Logs/agent-run-inspector.log', '~/Library/Logs/ari-reports/'],
  remove: ['ari service uninstall', 'npm uninstall -g agent-run-inspector']
}
export const commandsOf = (ari: boolean) => (ari ? [COMMANDS.service] : [COMMANDS.npm, COMMANDS.service])

export const MIN_ARI = '0.27.0' // the first Agent Run Inspector whose GET /api/team has the bars and each bot's run and items

/** ARI's counts with `working` as the lanes show it: open handoffs to a bot whose agent runs. An ARI before 0.27.3
 *  counted any bot whose agent runs, so "1 working" stood over no open bar. A request a newer one superseded is
 *  closed in the lanes; an idle bot's open handoff is "to answer" (pending, as ARI counts it), not working. */
export function countsOf(team: Team): Team['counts'] {
  const open = team.lanes?.requests.filter((q) => q.end == null && q.kind === 'handoff')
  return open ? { ...team.counts, working: open.filter((q) => team.bots.find((b) => b.name === q.to)?.lineKind === 'running').length } : team.counts
}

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
  return summary(countsOf(state.team)) + (state.team.counts.needsYou ? ' · Needs you' : '')
}
