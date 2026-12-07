// Made-up team data for tests, check scenarios and screenshots: never real bots or subjects.
import type { Team } from './protocol'

const M = 60_000
export function fakeTeam(now = Date.now(), mail = 3): Team {
  const bot = (name: string, team: string, line: string, extra: Partial<Team['bots'][number]> = {}) => ({
    name, team, color: 0, running: false, line, lineKind: 'result', items: { open: 0, needsYou: 0 }, lastWrite: now - 5 * M, ...extra
  })
  const kinds = ['handoff', 'question', 'status', 'reply']
  return {
    version: '0.23.0',
    at: now - 4_000,
    bots: [
      bot('demo Reviewer', 'demo', 'Waiting on demo Dev: fix the empty state', { lineKind: 'waiting', items: { open: 2, needsYou: 1 } }),
      bot('demo Dev', 'demo', 'Bash', { running: true, lineKind: 'running' }),
      bot('demo Planner', 'demo', '✓ sidebar spec ready · 12m'),
      bot('demo Lead', 'demo', 'Idle', { lineKind: 'idle' }),
      bot('arena Designer', 'arena', 'To answer: icon set', { lineKind: 'working' }),
      bot('arena QA', 'arena', 'Idle', { lineKind: 'idle' })
    ],
    mail: Array.from({ length: mail }, (_, i) => ({
      from: i % 2 ? 'demo Dev' : 'demo Lead',
      to: i % 2 ? 'demo Reviewer' : 'demo Dev',
      kind: kinds[i % 4],
      subject: ['fix the empty state', 'review the sidebar panel', 'build passes', 'merged'][i % 4],
      at: now - (i + 1) * 3 * M,
      pending: i < 2
    })),
    counts: { working: 1, pending: 2, needsYou: 1 }
  }
}
