// Made-up team data for tests and screenshots: never real bots or subjects.
import type { Lanes, Request, Team } from './protocol'

const M = 60_000
const HUE: Record<string, number> = { Lead: 0, Planner: 1, Dev: 2, Reviewer: 3, QA: 4, Designer: 5 }
const hue = (name: string) => HUE[name.split(' ').at(-1)!] ?? 0
const label = (name: string) => (name.startsWith('arena') ? name.slice(6) : name)

/** One request as ARI sends it; `ago` and `closed` in minutes before `now`. */
function req(now: number, id: string, from: string, to: string, kind: 'handoff' | 'question', ago: number, subject: string, closed?: number,
  extra: Partial<Request> = {}): Request {
  const at = now - ago * M
  return {
    id, from, to, kind, at, subject, sender: label(from), label: `${kind === 'question' ? '? ' : ''}${label(from)}: ${subject}`,
    end: closed != null ? now - closed * M : null, ...(closed != null ? { closeBy: 'reply' as const, reply: { from: to, at: now - closed * M } } : {}),
    sid: `run-${to.replace(/\W+/g, '-').toLowerCase()}`, ...extra
  }
}

/** The live hour's lanes at `now`, or (`to`) an earlier window's. */
export function fakeLanes(now: number, to?: number): Lanes {
  const end = to ?? now
  const rows = ['demo Lead', 'demo Planner', 'demo Designer', 'demo Reviewer', 'demo Dev', 'demo QA', 'arena Lead', 'arena QA']
    .map((name, i) => ({ name, label: label(name), team: name.split(' ')[0], divider: i === 6, sid: `run-${name.replace(/\W+/g, '-').toLowerCase()}` }))
  const requests = to != null
    ? [req(end, 'msg_p1', 'demo Lead', 'demo Dev', 'handoff', 13, 'Split the build step', 4), req(end, 'msg_p2', 'demo Dev', 'demo QA', 'handoff', 9, 'Retest the export', 2),
        req(end, 'msg_p3', 'demo Planner', 'demo Designer', 'question', 6, 'Two columns or one?')]
    : [
        req(now, 'msg_r1', 'demo Reviewer', 'demo Dev', 'handoff', 12, 'Fix the empty state of the sidebar', undefined,
          { body: 'The panel shows a blank box when nothing is open. Show "Nothing open" instead, muted, one line.' }),
        req(now, 'msg_r2', 'demo Planner', 'demo Designer', 'question', 8, 'Which width does the panel get?', undefined, { body: 'Orca gives 280 to 360 px. Pick one to design for.' }),
        req(now, 'msg_r3', 'arena Lead', 'arena QA', 'handoff', 6, 'Check the gateway deploy'),
        req(now, 'msg_r4', 'demo Lead', 'demo Planner', 'handoff', 14, 'Write the sidebar spec', 5,
          { body: 'Lanes, the open list and the detail screens, at 320 px.', reply: { from: 'demo Planner', at: now - 5 * M, excerpt: 'Spec ready: 15-minute window, bars with words.' } }),
        req(now, 'msg_r5', 'demo Reviewer', 'demo QA', 'handoff', 40, 'Run the release checklist', 31),
        req(now, 'msg_r6', 'demo Dev', 'demo Reviewer', 'handoff', 11, 'Review the panel', 7)
      ]
  const dots = [
    { id: 'd1', from: 'demo QA', to: 'demo Lead', kind: 'status', at: end - 10 * M, title: 'demo QA → demo Lead · status · nightly run green' },
    { id: 'd2', from: 'demo Lead', to: 'demo QA', kind: 'status', at: end - 3 * M, title: 'demo Lead → demo QA · status · heads-up' },
    { id: 'd3', from: 'demo Designer', to: 'demo Reviewer', kind: 'reply', at: end - 2 * M, title: 'demo Designer → demo Reviewer · reply · rules ready' }
  ]
  return { window: { from: end - 60 * M, to: end, live: to == null }, rows, requests, dots, external: [] }
}

export function fakeTeam(now = Date.now(), mail = 3): Team {
  const bot = (name: string, team: string, line: string, extra: Partial<Team['bots'][number]> = {}) => ({
    name, team, color: hue(name), running: false, line, lineKind: 'result', items: { open: 0, needsYou: 0 }, lastWrite: now - 5 * M,
    sid: `run-${name.replace(/\W+/g, '-').toLowerCase()}`, work: [], ...extra
  })
  const kinds = ['handoff', 'question', 'status', 'reply'] as const
  return {
    version: '0.27.0',
    at: now - 4_000,
    bots: [
      bot('demo Reviewer', 'demo', 'Waiting on demo Dev: fix the empty state', { lineKind: 'waiting', items: { open: 2, needsYou: 1 },
        work: [{ number: 219, title: 'Memory pass, round two', status: 'needs_you', text: 'Needs you · in chat' }, { number: 228, title: 'Sticky metrics follow-up', status: 'planned', text: 'Planned' }] }),
      bot('demo Dev', 'demo', 'Bash', { running: true, lineKind: 'running', items: { open: 1, needsYou: 0 },
        work: [{ number: 231, title: 'Sidebar swimlanes', status: 'working', text: 'In progress · 1 worker · 1 PR' }] }),
      bot('demo Planner', 'demo', '✓ sidebar spec ready · 5m'),
      bot('demo Designer', 'demo', 'Idle', { lineKind: 'idle' }),
      bot('demo Lead', 'demo', 'Idle', { lineKind: 'idle' }),
      bot('demo QA', 'demo', '✓ checklist done · 31m'),
      bot('arena Lead', 'arena', 'Waiting on arena QA: check the gateway deploy', { lineKind: 'waiting' }),
      bot('arena QA', 'arena', 'To answer: check the gateway deploy', { lineKind: 'working' })
    ],
    mail: Array.from({ length: mail }, (_, i) => ({
      from: i % 2 ? 'demo Dev' : 'demo Lead',
      to: i % 2 ? 'demo Reviewer' : 'demo Dev',
      kind: kinds[i % 4],
      subject: ['fix the empty state', 'review the sidebar panel', 'build passes', 'merged'][i % 4],
      at: now - (i + 1) * 3 * M,
      pending: i < 2,
      id: `msg_m${i}`
    })),
    counts: { working: 1, pending: 3, needsYou: 1 },
    lanes: fakeLanes(now)
  }
}
