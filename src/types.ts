// Mirrors src-tauri/src/model.rs (serde camelCase). Keep both in step.
export type RunState = 'live' | 'stopped' | 'ended'
export type RunKind = 'build' | 'check' | 'research' | 'mixed' | 'unknown'

export interface Usage {
  fiveHourPct: number | null
  weekPct: number | null
  at: string | null
  fiveResetsAt: string | null
  weekResetsAt: string | null
}

/** null = not set (or out of bounds): the plugin's default applies (3 packs, 4 pups, 2 heavy). */
export interface Kennel {
  maxPack: number | null
  maxPups: number | null
  maxHeavy: number | null
  noNewAt: number
  pause5hAt: number
  pauseWeekAt: number
}

export interface RunSummary {
  id: string
  goal: string
  createdAt: string | null
  state: RunState
  kind: RunKind
  packs: number
  /** Sum of the packs' cost (usd + before). */
  packCostUsd: number
  /** null in runs from before the plugin recorded it: 'alpha not recorded'. */
  alphaCostUsd: number | null
  /** Full project path. */
  project: string | null
  usage: Usage | null
  needsYou: number
  lastEventAt: string | null
}

export interface Alpha {
  sessionId: string | null
  heartbeat: string | null
  contextPct: number | null
  fiveHourPct: number | null
  weekPct: number | null
  resetsAt: string | null
  paused: boolean
}

export interface Verdict { approved: boolean; notes: string; round: number | null; at: string | null }

export interface Finding {
  id: string
  title: string
  where: string | null
  severity: string | null
  evidence: string | null
  scenario: string | null
  confirmed: boolean | null
  confirmNote: string | null
}

export interface Findings { scope: string | null; items: Finding[] }

export interface Need { kind: 'stuck' | 'howl' | 'question'; what: string }

export interface Pack {
  name: string
  kind: string | null
  status: string
  model: string | null
  cwd: string | null
  sessionId: string | null
  branch: string | null
  contextPct: number | null
  lastStep: string | null
  question: string | null
  lastFromAlpha: string | null
  costUsd: number
  pups: number
  pupsRunning: number
  updatedAt: string | null
  lastProgressAt: string | null
  rejections: number
  verdict: Verdict | null
  report: string | null
  findings: Findings | null
  screens: string[]
  needs: Need | null
}

export interface LogLine { at: string; who: string | null; text: string }

export interface RunDetail {
  summary: RunSummary
  mandate: string | null
  decisions: string[]
  criteria: string[]
  alpha: Alpha | null
  packs: Pack[]
  log: LogLine[]
  report: string | null
  followup: string | null
  folder: string
  /** `current` names this hunt. */
  current: boolean
  /** Set while a stop request of the desk waits for the plugin. */
  stopAskedAt: string | null
  /** Text of the sniff overview.md. */
  overview: string | null
}

export type StartMode = 'alpha' | 'sniff' | 'dig' | 'fetch' | 'sniff code' | 'sniff app'

/** Everything the UI may ask of the backend. `tauriApi` and `demoApi` (fixtures/demo.json, plain browser) both implement it. */
export interface Api {
  listRuns(): Promise<RunSummary[]>
  getRun(id: string): Promise<RunDetail>
  /** A data: URL for one of `pack.screens`. */
  readImage(runId: string, pack: string, path: string): Promise<string>
  attachPack(runId: string, pack: string): Promise<void>
  resumeAlpha(runId: string): Promise<void>
  startRun(dir: string, mode: StartMode, goal: string): Promise<void>
  openFolder(runId: string): Promise<void>
  /** Folders used by earlier runs, newest first, for the New run dialog. */
  recentFolders(): Promise<string[]>
  /** Asks the plugin to stop this hunt (writes stop-request.json). */
  requestStop(runId: string): Promise<void>
  /** Opens a terminal that runs /bloodhound-stop for a hunt whose alpha is gone. */
  stopDeadRun(runId: string): Promise<void>
  getKennel(): Promise<Kennel>
  setKennel(maxPack: number, maxPups: number, maxHeavy: number): Promise<void>
  resetKennel(): Promise<void>
  /** Saves the report to Downloads; resolves to the saved path. */
  exportReport(runId: string, html: string): Promise<string>
  revealExport(runId: string): Promise<void>
  readonly demo: boolean
}
