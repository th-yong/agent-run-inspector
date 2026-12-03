// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
// The ARI token never crosses it; only ari.openUrl's answer carries a sign-in link, for one press.

/** GET /api/team of Agent Run Inspector (src/server/team.js there). */
export type Team = {
  version: string | null
  at: number
  bots: {
    name: string
    team: string
    color: number
    running: boolean
    line: string
    lineKind: string
    items: { open: number; needsYou: number }
    lastWrite: number
  }[]
  mail: { from: string; to: string; kind: string; subject: string; at: number; pending: boolean }[]
  counts: { working: number; pending: number; needsYou: number }
}

/** ok; off: no answer (not running); missing: no service.json; signin: 401 twice; update: ARI too old. */
export type Status = 'loading' | 'ok' | 'off' | 'missing' | 'signin' | 'update'

/** What the panel draws: the status and the last team ARI sent (kept while it is off); `ariVersion`: the old ARI's, with update. */
export type TeamState = { status: Status; team: Team | null; ariVersion?: string }

declare module 'orca' {
  interface PluginRequests {
    /** The worker's current state; asks ARI at once if the worker has not yet. */
    'team.get': { output: TeamState }
    /** Held open while a panel shows (answered after ~100 s or when the panel closes): ARI is asked every 15 s meanwhile. */
    'team.watch': { output: null }
    /** A link that signs the browser in to ARI and opens Home (`bot`: its Work card). For one press: never store it. */
    'ari.openUrl': { input: { bot?: string }; output: { url: string | null } }
  }
  interface PluginPanelEvents {
    'team.changed': TeamState
  }
}
