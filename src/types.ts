// Mirrors src-tauri/src/model.rs (serde camelCase). Keep both in step.
export type RunState = 'live' | 'stopped' | 'ended'
export type RunKind = 'build' | 'check' | 'research' | 'mixed' | 'unknown'

export interface RunSummary {
  id: string
  goal: string
  createdAt: string | null
  state: RunState
  kind: RunKind
  packs: number
  /** Sum of the packs' cost; the alpha's own cost is not recorded. */
  packCostUsd: number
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
}

export type StartMode = 'alpha' | 'sniff' | 'dig' | 'fetch' | 'hunt' | 'trail'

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
  readonly demo: boolean
}
