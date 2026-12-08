// Made-up team data for tests and screenshots: never real bots or subjects.
import type { Lanes, Request, Team, Work } from './protocol'

const M = 60_000
const HUE: Record<string, number> = { Lead: 0, Planner: 1, Dev: 2, Reviewer: 3, QA: 4, Designer: 5 }
const hue = (name: string) => HUE[name.split(' ').at(-1)!] ?? 0
const label = (name: string) => name.replace(/^\S+ /, '') // ARI 0.28: a row drops its team's name

/** One request as ARI sends it; `ago` and `closed` in minutes before `now`; `work`: [its work's id and name, its step]. */
function req(now: number, id: string, from: string, to: string, kind: 'handoff' | 'question', ago: number, subject: string, closed?: number,
  extra: Partial<Request> = {}, work: [string, string, number] = [id, subject, 1]): Request {
  const at = now - ago * M
  return {
    id, from, to, kind, at, subject, label: `${kind === 'question' ? '? ' : ''}${work[1]}`, work: work[0], workName: work[1], step: work[2],
    end: closed != null ? now - closed * M : null, ...(closed != null ? { closeBy: 'reply' as const, reply: { from: to, at: now - closed * M } } : {}),
    sid: `run-${to.replace(/\W+/g, '-').toLowerCase()}`, ...extra
  }
}

/** ARI's `works` for these requests (each work's steps in send order). */
function worksOf(requests: Request[]): Record<string, Work> {
  const out: Record<string, Work> = {}
  for (const q of [...requests].sort((a, b) => a.at - b.at)) {
    const w = out[q.work!] ??= { id: q.work!, name: q.workName!, from: q.from, at: q.at, end: 0, steps: [] }
    w.steps.push({ id: q.id, step: q.step!, from: q.from, to: q.to, kind: q.kind, at: q.at, subject: q.subject, end: q.end })
  }
  for (const w of Object.values(out)) w.end = w.steps.some((x) => x.end == null) ? null : Math.max(...w.steps.map((x) => x.end!))
  return out
}

/** The live hour's lanes at `now`, or (`to`) an earlier window's. */
export function fakeLanes(now: number, to?: number): Lanes {
  const end = to ?? now
  const rows = ['demo Lead', 'demo Planner', 'demo Designer', 'demo Reviewer', 'demo Dev', 'demo QA', 'arena Lead', 'arena QA']
    .map((name, i) => ({ name, label: label(name), team: name.split(' ')[0], divider: i === 0 || i === 6, sid: `run-${name.replace(/\W+/g, '-').toLowerCase()}` }))
  const requests = to != null
    ? [req(end, 'msg_p1', 'demo Lead', 'demo Dev', 'handoff', 13, 'Split the build step', 4), req(end, 'msg_p2', 'demo Dev', 'demo QA', 'handoff', 9, 'Retest the export', 2, {}, ['msg_p1', 'Split the build step', 2]),
        req(end, 'msg_p3', 'demo Planner', 'demo Designer', 'question', 6, 'Two columns or one?')]
    : [
        req(now, 'msg_r1', 'demo Reviewer', 'demo Dev', 'handoff', 12, 'Fix the empty state of the sidebar', undefined,
          { body: 'The panel shows a blank box when nothing is open. Show "Nothing open" instead, muted, one line.' }),
        req(now, 'msg_r2', 'demo Planner', 'demo Designer', 'question', 8, 'Which width does the panel get?', undefined, { body: 'Orca gives 280 to 360 px. Pick one to design for.' },
          ['msg_r4', 'Sidebar spec', 2]),
        req(now, 'msg_r3', 'arena Lead', 'arena QA', 'handoff', 6, 'Check the gateway deploy'),
        req(now, 'msg_r4', 'demo Lead', 'demo Planner', 'handoff', 14, 'Sidebar spec', 5,
          { body: 'Lanes, the open list and the detail screens, at 320 px.', reply: { from: 'demo Planner', at: now - 5 * M, excerpt: 'Spec ready: 15-minute window, bars with words.' } }),
        req(now, 'msg_r5', 'demo Reviewer', 'demo QA', 'handoff', 40, 'Run the release checklist', 31),
        req(now, 'msg_r6', 'demo Dev', 'demo Reviewer', 'handoff', 11, 'Review the panel', 7, {}, ['msg_r1', 'Fix the empty state of the sidebar', 2])
      ]
  const dots = [
    { id: 'd1', from: 'demo QA', to: 'demo Lead', kind: 'status', at: end - 10 * M, title: 'demo QA → demo Lead · status · nightly run green' },
    { id: 'd2', from: 'demo Lead', to: 'demo QA', kind: 'status', at: end - 3 * M, title: 'demo Lead → demo QA · status · heads-up' },
    { id: 'd3', from: 'demo Designer', to: 'demo Reviewer', kind: 'reply', at: end - 2 * M, title: 'demo Designer → demo Reviewer · reply · rules ready' }
  ]
  return { window: { from: end - 60 * M, to: end, live: to == null }, rows, requests, dots, external: [], works: worksOf(requests) }
}

/** A busy hour shaped like real traffic (made up): an early burst of answered requests, a broadcast to five bots, a
 *  crowd of short requests on one row, "[project]" and owner/repo subjects, idle stretches folded, two requests still open. */
export function fakeBusy(now: number): Lanes {
  const L = fakeLanes(now)
  const T = 'demo Lead'; const team = ['demo Planner', 'demo Designer', 'demo Reviewer', 'demo Dev', 'demo QA']
  const cast = team.map((to, i) => req(now, `msg_b${i + 1}`, T, to, 'handoff', 14 - i * 0.05, '[demo] 부하 기준 다시 변경: 20', 13.8 - i * 0.05, {}, ['msg_b1', '부하 기준 다시 변경: 20', 1]))
  const crowd = [0, 1, 2, 3, 4].map((i) => req(now, `msg_c${i + 1}`, 'demo Reviewer', 'demo Dev', 'handoff', 13.2 - i * 0.1, `[demo] 리뷰: acme/demo#${156 + i}`, 13.1 - i * 0.1, {}, [`msg_c${i + 1}`, `리뷰 #${156 + i}`, 1]))
  const early = [
    req(now, 'msg_e1', 'demo Lead', 'demo Planner', 'handoff', 50, '[demo] 사이드바 60분 스펙', 47, {}, ['msg_e1', '사이드바 60분 스펙', 1]),
    req(now, 'msg_e2', 'demo Planner', 'demo Designer', 'question', 46.5, 'Name column width?', 45, {}, ['msg_e1', '사이드바 60분 스펙', 2]),
    req(now, 'msg_e3', 'demo Lead', 'demo QA', 'handoff', 44, 'Run the release checklist', 39),
    req(now, 'msg_e4', 'demo Dev', 'demo Reviewer', 'handoff', 43, '[demo] 리뷰: acme/demo#150', 40.5, {}, ['msg_e4', '리뷰 #150', 1]),
    req(now, 'msg_e5', 'demo Reviewer', 'demo Dev', 'handoff', 40, 'Fix the axis labels', 38.5)
  ]
  const later = [
    req(now, 'msg_l1', 'demo Planner', 'demo Designer', 'question', 4.5, 'Re: [demo] 업데이트 창 버전 표시'),
    req(now, 'msg_l2', 'demo Lead', 'demo Dev', 'handoff', 3, '[demo] Team view B 후속', undefined, {}, ['msg_l2', 'Team view B 후속', 1]),
    req(now, 'msg_l3', 'demo Dev', 'demo Reviewer', 'handoff', 2.4, '[demo] #157 새 head 6ce00d9', 1.2, {}, ['msg_l3', '#157 새 head 6ce00d9', 1])
  ]
  later[0].workName = 'Re: [demo] 업데이트 창 버전 표시' // an ARI before 0.29: the panel cleans it
  const requests = [...early, ...cast, ...crowd, ...later]
  return { ...L, window: { from: now - 60 * M, to: now, live: true }, requests, dots: [], works: worksOf(requests) }
}

export function fakeTeam(now = Date.now(), mail = 3): Team {
  const bot = (name: string, team: string, line: string, extra: Partial<Team['bots'][number]> = {}) => ({
    name, team, color: hue(name), running: false, line, lineKind: 'result', items: { open: 0, needsYou: 0 }, lastWrite: now - 5 * M,
    sid: `run-${name.replace(/\W+/g, '-').toLowerCase()}`, work: [], ...extra
  })
  const kinds = ['handoff', 'question', 'status', 'reply'] as const
  return {
    version: '0.29.0',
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
