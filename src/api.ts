import { projectRoot } from './views/common'
import type { Api, RunDetail, RunSummary, StartMode } from './types'

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>
declare global {
  interface Window { __TAURI__?: { core: { invoke: Invoke } } }
}

/** Tauri rejects with the Rust error string; make sure callers always get an Error with that text. */
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await window.__TAURI__!.core.invoke<T>(cmd, args)
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : e instanceof Error ? e.message : String(e))
  }
}

export const tauriApi: Api = {
  demo: false,
  listRuns: () => call('list_runs'),
  getRun: (id) => call('get_run', { id }),
  readImage: (runId, pack, path) => call('read_image', { runId, pack, path }),
  attachPack: (runId, pack) => call('attach_pack', { runId, pack }),
  resumeAlpha: (runId) => call('resume_alpha', { runId }),
  startRun: (dir, mode, goal) => call('start_run', { dir, mode, goal }),
  openFolder: (runId) => call('open_folder', { runId }),
  recentFolders: () => call('recent_folders'),
  requestStop: (runId) => call('request_stop', { runId }),
  stopDeadRun: (runId) => call('stop_dead_run', { runId }),
  getKennel: () => call('get_kennel'),
  setKennel: (maxPack, maxPups, maxHeavy) => call('set_kennel', { maxPack, maxPups, maxHeavy }),
  resetKennel: () => call('reset_kennel'),
  exportReport: (runId, html) => call('export_report', { runId, html }),
  revealExport: (runId) => call('reveal_export', { runId }),
}

interface DemoData { runs: RunSummary[]; details: Record<string, RunDetail>; images: Record<string, string> }

const TIME = /^\d{4}-\d\d-\d\dT[\d:.]+Z$/

/** Moves every timestamp by `ms`, so the frozen live run in the demo data looks live now. */
function shift<T>(v: T, ms: number): T {
  if (typeof v === 'string') return (TIME.test(v) ? new Date(Date.parse(v.replace(/(\.\d{3})\d+/, '$1')) + ms).toISOString() : v) as T
  if (Array.isArray(v)) return v.map(x => shift(x, ms)) as T
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x, ms)])) as T
  return v
}

let demoData: Promise<DemoData> | null = null
function load(): Promise<DemoData> {
  demoData ??= (async () => {
    // a dev server may answer a missing file with index.html, so check the type too
    const res = await fetch('fixtures/demo.json').catch(() => null)
    if (!res?.ok || !res.headers.get('content-type')?.includes('json')) throw new Error('No demo data: public/fixtures/demo.json is missing.')
    const data: DemoData = await res.json()
    for (const r of data.runs.filter(x => x.state === 'live')) {
      const beat = data.details[r.id]?.alpha?.heartbeat
      if (!beat) continue
      const ms = Date.now() - 20000 - Date.parse(beat.replace(/(\.\d{3})\d+/, '$1'))
      data.details[r.id] = shift(data.details[r.id], ms)
      Object.assign(r, shift(r, ms))
    }
    return data
  })()
  return demoData
}

const demoRefusal = (what: string) => Promise.reject(new Error(`Demo data: ${what} only works in the desktop app.`))

/** When the demo's Stop hunt was pressed, per hunt. */
const stopAsked = new Map<string, number>()

export const demoApi: Api = {
  demo: true,
  listRuns: async () => (await load()).runs,
  async getRun(id) {
    const d = (await load()).details[id]
    if (!d) throw new Error(`No hunt ${id}.`)
    // `#run=<id>&stop=late` shows the demo's late stop without waiting 90 s
    const at = /stop=late/.test(location.hash) ? Date.now() - 100000 : stopAsked.get(id)
    return d.summary.state === 'live' && at ? { ...d, stopAskedAt: new Date(at).toISOString() } : d
  },
  async readImage(runId, pack, path) {
    const d = (await load()).details[runId]
    if (!d?.packs.find(p => p.name === pack)?.screens.includes(path)) throw new Error('That image is not one of the pack\'s screens.')
    const url = (await load()).images[path]
    if (!url) throw new Error('Image missing from the demo data.')
    return url
  },
  attachPack: (_r, pack) => demoRefusal(`Attach (${pack})`),
  resumeAlpha: () => demoRefusal('Resume alpha'),
  startRun: (_d, mode: StartMode) => demoRefusal(`New hunt (${mode})`),
  openFolder: () => demoRefusal('Open folder'),
  async recentFolders() {
    const seen = new Set<string>()
    for (const d of Object.values((await load()).details)) for (const p of d.packs) if (p.cwd) seen.add(projectRoot(p.cwd))
    return [...seen]
  },
  async requestStop(id) { stopAsked.set(id, Date.now()) },
  stopDeadRun: () => demoRefusal('Stop hunt'),
  getKennel: async () => ({ maxPack: null, maxPups: null, maxHeavy: null, noNewAt: 85, pause5hAt: 95, pauseWeekAt: 98 }),
  setKennel: () => demoRefusal('Kennel'),
  resetKennel: () => demoRefusal('Kennel'),
  exportReport: () => demoRefusal('Export'),
  revealExport: () => demoRefusal('Export'),
}

export const pickApi = (): Api => (window.__TAURI__ ? tauriApi : demoApi)
