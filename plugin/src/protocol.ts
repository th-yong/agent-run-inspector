// The panel <-> worker contract, declared once: src/panel.ts and src/worker.ts both read it.
// The ARI token never crosses it; only ari.openUrl's answer carries a sign-in link, for one press.

/** One request (handoff, question) as a bar: web/team-model.js laneModel's `requests` in ARI. */
export type Request = {
  id: string
  from: string
  to: string
  kind: 'handoff' | 'question'
  at: number
  subject: string
  /** its work's name ("? " first for a question); 0.27 and older: "Sender: subject" */
  label: string
  /** ARI 0.28+: the work it is a step of (a `works` key), the work's name, its step number */
  work?: string
  workName?: string
  step?: number
  /** closed at (answered or expired); null while open at the window's end */
  end: number | null
  closeBy?: 'reply' | 'status' | 'superseded' | 'item'
  expired?: boolean
  /** the run it arrived in */
  sid?: string
  /** the start of its body and of its answer (whenever that came); ARI leaves them out past 256 KiB */
  body?: string
  reply?: { from: string; at: number; excerpt?: string }
  /** ARI 0.33.9+, live only: where it stands now (web/team-model.js stageOf) */
  stage?: Stage
}

/** An open request's stage: who holds it now and what it waits on. `via`: who handed it there (a chain); `basis`:
 *  under a chain, what the last step's stage came from; `item`: the receiver's work item it was read from. */
export type Stage = {
  kind: 'unread' | 'working' | 'waiting-bot' | 'waiting-owner' | 'likely-done' | 'done'
  bot: string
  label: string
  since: number
  source: 'reply' | 'chain' | 'item' | 'session'
  via?: string
  basis?: 'item' | 'session' | 'reply'
  item?: { number: number; title: string; status: string }
}

/** A piece of work: requests that follow from one another, each a numbered step (ARI 0.28+). */
export type Work = {
  id: string
  name: string
  /** who started it, when */
  from: string
  at: number
  /** when its last step was answered; null while one is open */
  end: number | null
  steps: { id: string; step: number; from: string; to: string; kind: string; at: number; subject: string; end: number | null; expired?: boolean }[]
  /** ARI 0.29+: how many bots its first step went to (a broadcast), the project its first subject names */
  to?: number
  project?: string | null
}

/** The Team view's swimlanes for one window (ARI's web/team-model.js laneModel, rows naming their run). */
export type WorkerBlock = { id: string; bot: string; workspace: string; agent: string; at: number; last: number; end: number; active: boolean }
export type Lanes = {
  window: { from: number; to: number; live: boolean }
  rows: { name: string; label: string; team: string; divider: boolean; sid?: string; reports?: number; workerCount?: number }[]
  workers?: WorkerBlock[]
  requests: Request[]
  dots: { id: string; from: string; to: string; kind: string; at: number; title: string }[]
  external: string[]
  works?: Record<string, Work>
}

/** GET /api/team of Agent Run Inspector (src/server/team.js there). `lanes`: 0.25.0+; `sid`, `work`, mail `id`: 0.27.0+. */
export type Team = {
  version: string | null
  at: number
  bots: {
    name: string
    team: string
    color: number
    running: boolean
    workerCount?: number
    line: string
    lineKind: string
    items: { open: number; needsYou: number }
    lastWrite: number
    sid?: string
    work?: { number: number | null; title: string; status: string; text: string }[]
  }[]
  mail: { from: string; to: string; kind: string; subject: string; at: number; pending: boolean; id?: string }[]
  counts: { working: number; pending: number; needsYou: number }
  /** the live hour */
  lanes?: Lanes
}

/** GET /api/team?from=&to=: one earlier window; `first`: the oldest time ARI has a record for. */
export type TeamWindow = { lanes: Lanes; first: number | null }

/** ok; off: no answer (not running); missing: no service.json; signin: 401 twice; update: ARI too old. */
export type Status = 'loading' | 'ok' | 'off' | 'missing' | 'signin' | 'update'

/** Why "Install ARI" stopped: npm's permission or network, a step past its time, npm's or the service's own failure,
 *  or ARI not answering after both went through. */
export type InstallCause = 'permission' | 'network' | 'timeout' | 'npm' | 'service' | 'noanswer'
/** The "Install ARI" card's state, kept by the worker (a panel closed mid-run shows it again). idle: nothing ran;
 *  nonode: npm and ari found nowhere; done: ARI answered at `at`. `ari`: installed (only the service step). `tail`:
 *  the last 4 output lines, redacted. */
export type Install = { phase: 'idle' | 'running' | 'failed' | 'nonode' | 'done'; ari: boolean; step?: number; steps?: number; tail?: string[]; cause?: InstallCause; at?: number }

/** GET /api/system of ARI 0.33.7+ (src/server/system.js there): this computer's load, sampled when asked. `cpu` and
 *  `mem.used` are 0..1 (null: no reading yet), `load` the 1, 5 and 15 min averages; `history`: the last 15 minutes. */
export type System = {
  t: number
  cpu: number | null
  cores: number
  load: number[]
  mem: { total: number; used: number | null }
  history: { t: number; cpu: number; mem: number | null; load: number }[]
}

/** What the panel draws: the status and the last team ARI sent (kept while it is off); `ariVersion`: the old ARI's, with update;
 *  `dismissed`: the paired ARI_VERSION whose "Update available" line × hid (kept in storage:own); `system`: this computer's
 *  load, asked only while a panel shows (absent when ARI has no /api/system, or no panel shows). */
export type TeamState = { status: Status; team: Team | null; ariVersion?: string; install?: Install; dismissed?: string; system?: System }

declare module 'orca' {
  interface PluginRequests {
    /** The worker's current state; asks ARI at once if the worker has not yet. */
    'team.get': { output: TeamState }
    /** Held open while a panel shows (answered after ~100 s or when the panel closes): ARI is asked every 15 s meanwhile,
     *  for the team and for this computer's load (GET /api/system, never without a watch). */
    'team.watch': { output: null }
    /** The panel's page was hidden: every held watch is answered now, so no /api/system is asked until one comes back. */
    'team.unwatch': { output: null }
    /** One earlier hour from ARI (the strip's hour before or after what is loaded); null when ARI does not answer. The
     *  panel keeps at most 3 hours and drops the far one. */
    'team.window': { input: { from: number; to: number }; output: TeamWindow | null }
    /** A link that signs the browser in to ARI and opens Home, or (`s`) that run. For one press: never store it. */
    'ari.openUrl': { input: { s?: string }; output: { url: string | null } }
    /** A press on "Install ARI" or "Try again": runs the two fixed commands once (a second press while running does nothing). */
    'install.start': { output: null }
    /** "Check again": looks for npm and ari again (PATH, login shell), runs nothing else. */
    'install.check': { output: null }
    /** "Copy": the commands (`ari`: only the service one) to the clipboard, through /usr/bin/pbcopy. */
    'install.copy': { input: { ari: boolean }; output: { ok: boolean } }
    /** × on "Update available": hides it until the paired version changes (storage:own, key `dismissed`). */
    'update.dismiss': { output: null }
  }
  interface PluginPanelEvents {
    'team.changed': TeamState
  }
}
