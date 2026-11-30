import type { Api, Kennel, LogLine, Pack, RunDetail, RunSummary } from '../types'

/** What a view gets from the app: the api, toasts and a confirm dialog, a runner for buttons, a cached image loader and the kennel. */
export interface Ctx {
  api: Api
  /** Runs a button's action; toasts `done` or the error. Resolves true on success. */
  act: (done: string, fn: () => Promise<void>) => Promise<boolean>
  image: (runId: string, pack: string, path: string) => Promise<string>
  toast(text: string, tone: 'ok' | 'bad' | 'info', action?: { label: string; run: () => void }): void
  /** A modal question; Esc or Cancel resolves false. */
  confirm(text: string, ok: string): Promise<boolean>
  /** Caps and limit thresholds, read once at start; null when they could not be read. */
  kennel: Kennel | null
  kennelChanged(k: Kennel): void
}

// ---------- formatters (pure; tested in tests/format.test.ts) ----------

/** Milliseconds since epoch, or null. Tolerates 7-digit fractions (`...48.0567893Z`) and junk. */
export function parseTime(s: string | null | undefined): number | null {
  if (!s) return null
  const t = Date.parse(s.replace(/(\.\d{3})\d+/, '$1'))
  return Number.isNaN(t) ? null : t
}

/** The run detail as a redraw key: without the heartbeat, which changes every beat and only feeds the ticking "x ago". */
export function detailKey(d: RunDetail): string {
  return JSON.stringify(d.alpha ? { ...d, alpha: { ...d.alpha, heartbeat: null } } : d)
}

/** The project folder of a pack's cwd: without a `.claude/worktrees/<name>` suffix. */
export const projectRoot = (cwd: string) => cwd.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, '')

/** What a hunt cost: the packs plus the alpha when the plugin recorded it. */
export const totalCost = (r: RunSummary) => r.packCostUsd + (r.alphaCostUsd ?? 0)

export const money = (usd: number) => '$' + (Number.isFinite(usd) ? usd : 0).toFixed(2)

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

export function age(iso: string | null, now = Date.now()): string {
  const t = parseTime(iso)
  if (t == null) return '—'
  const m = Math.floor((now - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.floor(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

const pad = (n: number) => String(n).padStart(2, '0')

/** `22:05`, or `22:05:31` with seconds; the raw text when it is no time. */
export function clock(iso: string | null, seconds = false): string {
  const t = parseTime(iso)
  if (t == null) return iso ?? ''
  const d = new Date(t)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}` + (seconds ? `:${pad(d.getSeconds())}` : '')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function dayLabel(iso: string | null, now = Date.now()): string {
  const t = parseTime(iso)
  if (t == null) return 'Undated'
  const d = new Date(t), n = new Date(now)
  const key = (x: Date) => x.getFullYear() * 400 + x.getMonth() * 32 + x.getDate()
  if (key(d) === key(n)) return 'Today'
  if (key(d) === key(new Date(now - 86400000))) return 'Yesterday'
  return `${d.getDate()} ${MONTHS[d.getMonth()]}` + (d.getFullYear() === n.getFullYear() ? '' : ` ${d.getFullYear()}`)
}

export function longDate(iso: string | null): string {
  const t = parseTime(iso)
  if (t == null) return ''
  const d = new Date(t)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** `sonnet` → `Sonnet`, `claude-opus-5-5` → `Opus 5.5`. */
export function modelName(m: string | null): string {
  if (!m) return ''
  const x = m.replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2')
  return x.charAt(0).toUpperCase() + x.slice(1)
}

export const pct = (n: number | null) => (n == null ? '—' : `${Math.round(n)}%`)

/** The run's start and end in ms: createdAt (or the first log line) to the last event (or now while live). */
export function span(d: RunDetail, now = Date.now()): [number, number] | null {
  const times = d.log.map(l => parseTime(l.at)).filter((t): t is number => t != null)
  // reduce, not Math.min(...times): a spread of a huge log overflows the call stack
  const start = parseTime(d.summary.createdAt) ?? (times.length ? times.reduce((a, b) => Math.min(a, b)) : null)
  if (start == null) return null
  const last = times.reduce((a, b) => Math.max(a, b), Math.max(start, parseTime(d.summary.lastEventAt) ?? 0))
  return [start, d.summary.state === 'live' ? Math.max(now, last) : last]
}

/** Which pack a log line is about, for the timeline: verdict lines name the pack inside the text. */
export function lineTarget(l: LogLine, packs: string[]): { lane: string; kind: 'ok' | 'bad' | 'ask' | 'al' | 'go' | 'start' | 'step' } {
  const v = l.text.match(/^verdict (\S+?):\s*(\w+)/)
  if (v && packs.includes(v[1])) return { lane: v[1], kind: v[2] === 'approved' ? 'ok' : 'bad' }
  const msg = l.text.match(/^message to (\S+)/)
  if (msg && packs.includes(msg[1])) return { lane: 'alpha', kind: 'al' }
  if (l.who === 'run') return { lane: 'alpha', kind: 'go' }
  if (l.who && packs.includes(l.who)) {
    if (/\bregistered\b/.test(l.text)) return { lane: l.who, kind: 'start' }
    if (/\basked\b|\bask_alpha\b/.test(l.text)) return { lane: l.who, kind: 'ask' }
    return { lane: l.who, kind: 'step' }
  }
  return { lane: 'alpha', kind: 'al' }
}

/** Log text without a leading `pack <name> ` / `<name> ` that the source column already shows. */
export function lineText(l: LogLine): string {
  if (!l.who || l.who === 'alpha') return l.text
  if (l.who === 'run') return l.text.replace(/^run /, '')
  for (const pre of [`pack ${l.who} `, `${l.who} `]) if (l.text.startsWith(pre)) return l.text.slice(pre.length)
  return l.text
}

export type Tone = 'ok' | 'bad' | 'warn' | 'live' | 'dim'

export function statusTone(status: string): Tone {
  switch (status) {
    case 'approved': return 'ok'
    case 'rejected': case 'stuck': return 'bad'
    case 'waiting': case 'review': case 'paused': case 'handover': return 'warn'
    case 'working': case 'pups': return 'live'
    default: return 'dim'
  }
}

export function severityCounts(p: Pack): string {
  const items = p.findings?.items ?? []
  if (!items.length) return ''
  const by = new Map<string, number>()
  for (const f of items) by.set(f.severity ?? 'unrated', (by.get(f.severity ?? 'unrated') ?? 0) + 1)
  const order = ['critical', 'high', 'medium', 'low']
  const parts = [...by].sort((a, b) => (order.indexOf(a[0]) + 99) % 99 - (order.indexOf(b[0]) + 99) % 99).map(([s, n]) => `${n} ${s}`)
  return `${items.length} finding${items.length === 1 ? '' : 's'}: ${parts.join(', ')}`
}

// ---------- DOM helpers ----------

type Attrs = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>
export type Kid = Node | string | null | undefined | false

/** Creates an element; strings become text nodes, never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | string | null = null, ...kids: (Kid | Kid[])[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (typeof attrs === 'string') e.className = attrs
  else if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (typeof v === 'function') e.addEventListener(k.replace(/^on/, ''), v)
    else if (k === 'class') e.className = String(v)
    else if (k === 'style') e.setAttribute('style', String(v))
    else e.setAttribute(k, v === true ? '' : String(v))
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k)
  return e
}

export function section(no: string, title: string, aside: string | null, ...body: Kid[]): HTMLElement {
  return h('section', null, h('h2', null, h('span', 'no', no), title, aside ? h('span', 'aside', aside) : null), ...body)
}

export function tag(text: string, tone: Tone): HTMLElement {
  return h('span', `tag ${tone}`, text)
}

export function button(label: string, onClick: () => void, cls = 'btn'): HTMLButtonElement {
  return h('button', { class: cls, type: 'button', onclick: onClick }, label)
}

export function meter(label: string, value: number | null, sub?: string): HTMLElement {
  const v = value == null ? null : Math.max(0, Math.min(100, value))
  const tone = v == null ? '' : v >= 85 ? 'bad' : v >= 60 ? 'warn' : ''
  return h('div', 'stat', h('div', `n ${tone}`, pct(value)), h('div', 'l', label, sub ? h('small', null, ' · ' + sub) : null),
    h('div', 'gauge', h('i', { class: tone, style: `width:${v ?? 0}%` })))
}

export function stat(value: Kid | Kid[], label: string, cls = ''): HTMLElement {
  return h('div', 'stat', h('div', `n ${cls}`, value), h('div', 'l', label))
}

/** `23m 29s` with the units small, like the mockup. */
export function durationNode(ms: number): Node[] {
  return duration(ms).split(/(\d+)/).filter(Boolean).map(p => /\d/.test(p) ? document.createTextNode(p) : h('small', null, p))
}

// ---------- log, timeline, pack card ----------

export const MAX_LOG_LINES = 500

/** The lines that get drawn: a huge log would freeze the view. */
export const visibleLog = (log: LogLine[]) => log.slice(-MAX_LOG_LINES)

export function logList(log: LogLine[], newestFirst = false): HTMLElement {
  const shown = visibleLog(log)
  const lines = newestFirst ? shown.reverse() : shown
  const ol = h('ol', 'log', lines.map(l => h('li', null,
    h('time', { title: l.at }, clock(l.at, true)),
    h('span', `src ${l.who === 'alpha' ? 'a' : l.who === 'run' ? 'r' : ''}`, l.who ?? ''),
    h('span', 'txt', lineText(l)),
  )))
  return shown.length < log.length ? h('div', null, h('p', 'hint', `showing last ${MAX_LOG_LINES} of ${log.length}`), ol) : ol
}

export function timeline(d: RunDetail, now = Date.now()): HTMLElement | null {
  const range = span(d, now)
  if (!range || !d.log.length) return null
  const [t0, t1] = range
  const len = Math.max(1, t1 - t0)
  const x = (t: number) => Math.max(0, Math.min(100, ((t - t0) / len) * 100))
  const names = d.packs.map(p => p.name)
  const lanes = new Map<string, { evs: HTMLElement[]; first: number | null; last: number | null }>()
  for (const n of ['alpha', ...names]) lanes.set(n, { evs: [], first: null, last: null })
  const live = d.summary.state === 'live'
  for (const l of d.log.slice(-MAX_LOG_LINES)) {
    const t = parseTime(l.at)
    if (t == null) continue
    const { lane, kind } = lineTarget(l, names)
    const ln = lanes.get(lane)!
    if (lane !== 'alpha') { ln.first ??= t; ln.last = t }
    if (kind === 'start') continue
    const left = x(t)
    ln.evs.push(h('span', {
      class: `ev ${kind}${left > 75 ? ' end' : ''}`, style: `left:${left}%`,
      'data-t': `${clock(l.at)} ${lineText(l)}`.slice(0, 140),
    }))
  }
  // a pack that is still open runs on to now
  if (live) for (const p of d.packs) if (p.status !== 'approved') lanes.get(p.name)!.last = t1
  const ticks = Array.from({ length: 5 }, (_, i) => h('span', null, clock(new Date(t0 + (len * i) / 4).toISOString(), len < 20 * 60_000)))
  const legend = [['ok', 'approved'], ['bad', 'rejected'], ['ask', 'question'], ['al', 'alpha'], ['step', 'pack step']] as const
  return h('div', { class: 'tl', 'aria-hidden': 'true' }, // decoration: the log below says the same
    [...lanes].map(([name, ln]) => h('div', 'lane', h('span', { class: `n ${name === 'alpha' ? 'a' : ''}`, title: name }, name),
      h('div', 'track',
        ln.first != null ? h('div', { class: `bar${live && ln.last === t1 ? ' run' : ''}`, style: `left:${x(ln.first)}%;width:${Math.max(0.6, x(ln.last ?? ln.first) - x(ln.first))}%` }) : null,
        ln.evs))),
    h('div', 'axis', h('span'), h('div', 'ticks', ticks)),
    h('div', 'legend', legend.map(([c, t]) => h('span', null, h('i', `ev-dot ${c}`), t))),
  )
}

export function packCard(p: Pack, totalCost: number, opts: { onAttach?: () => void; verdictFirst?: boolean }): HTMLElement {
  const v = p.verdict
  const status = v && opts.verdictFirst ? (v.approved ? 'approved' : 'rejected') : p.status
  const sub = [p.kind, modelName(p.model), p.branch].filter(Boolean).join(' · ')
  const word = v?.notes || p.lastFromAlpha
  const share = totalCost > 0 ? (p.costUsd / totalCost) * 100 : 0
  return h('article', { class: `pack${p.needs ? ' needs' : ''}`, 'data-tone': statusTone(status) },
    h('div', 'h', h('b', null, p.name), tag(status, statusTone(status))),
    sub ? h('div', 'sub', sub) : null,
    h('div', 'nums',
      h('div', null, h('div', 'v', money(p.costUsd)), h('div', 'k', 'cost')),
      h('div', null, h('div', 'v', p.pupsRunning ? `${p.pupsRunning}/${p.pups}` : String(p.pups)), h('div', 'k', p.pupsRunning ? 'running' : p.pups === 1 ? 'pup' : 'pups')),
      h('div', null, h('div', 'v', pct(p.contextPct)), h('div', 'k', 'context'))),
    h('div', { class: 'cost', title: `${Math.round(share)}% of the pack cost` }, h('i', { style: `width:${share.toFixed(1)}%` })),
    p.lastStep && !opts.verdictFirst ? h('div', 'step', h('span', 'k', 'last step'), h('code', null, p.lastStep), h('span', 'ago', age(p.updatedAt))) : null,
    p.question ? h('div', 'q', h('span', 'k', 'asks'), p.question) : null,
    word ? h('blockquote', null, word) : null,
    p.rejections ? h('div', 'rej', `rejected ${p.rejections}×`) : null,
    opts.onAttach ? h('div', 'acts', button('Attach', opts.onAttach, 'btn sm'), p.sessionId ? h('code', 'sid', p.sessionId.slice(0, 8)) : null) : null,
  )
}

// ---------- shared sections of the live view and the report ----------

/** Numbers the sections that are actually shown: 01, 02, … */
export function numberer() {
  let n = 0
  return (title: string, aside: string | null, ...body: (Node | null)[]) => section(String(++n).padStart(2, '0'), title, aside, ...body)
}

/** The project folder name, from the first pack's cwd without a worktree suffix. */
export function project(d: RunDetail): string | null {
  const cwd = d.packs.find(p => p.cwd)?.cwd
  return cwd ? projectRoot(cwd).split(/[\\/]/).filter(Boolean).pop() ?? null : null
}

export function models(d: RunDetail): string {
  return [...new Set(d.packs.map(p => modelName(p.model)).filter(Boolean))].join(', ')
}

export function trailSection(sec: ReturnType<typeof numberer>, d: RunDetail, live: boolean): HTMLElement | null {
  if (!d.log.length) return null
  const sp = span(d)
  const tl = timeline(d)
  const log = h('details', { 'data-key': 'log', open: live ? true : null },
    h('summary', null, `log.md · ${d.log.length} line${d.log.length === 1 ? '' : 's'}${live ? ' · newest first' : ''}`),
    logList(d.log, live))
  return sec(live ? 'Trail so far' : 'Timeline', sp ? `${clock(new Date(sp[0]).toISOString())} – ${live ? 'now' : clock(new Date(sp[1]).toISOString())}` : null, tl, log)
}

export function briefSection(sec: ReturnType<typeof numberer>, d: RunDetail): HTMLElement | null {
  if (!d.mandate && !d.decisions.length && !d.criteria.length) return null
  const box = (title: string, items: string[], cls = '') => items.length ? h('div', `box ${cls}`, h('h3', null, title), h('ol', null, items.map(i => h('li', null, i)))) : null
  return sec('Brief', 'set at intake',
    d.mandate ? h('p', 'asked', h('b', null, 'Mandate'), d.mandate) : null,
    d.decisions.length || d.criteria.length ? h('div', 'two', box('Decisions', d.decisions), box('Done when', d.criteria)) : null)
}

/** The head of a hunt (2A `.head`): id in mono, buttons on the right, the goal, then a state line with `·` between its parts. */
export function runHead(d: RunDetail, acts: (Node | null)[], state: (Node | string | null)[]): HTMLElement {
  const parts = state.filter((x): x is Node | string => x != null && x !== '')
  return h('header', 'head',
    h('div', 'rid', d.summary.id),
    h('div', 'acts', acts),
    h('h1', null, d.summary.goal),
    parts.length ? h('div', 'state', parts.flatMap((x, i) => i ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'), x] : [x])) : null)
}

/** One figure of a `.figs` row (2A): a mono value over a small label. */
export function fig(value: Kid | Kid[], label: string): HTMLElement {
  return h('div', 'fig', h('div', 'n', value), h('div', 'l', label))
}