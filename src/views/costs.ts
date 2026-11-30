import type { RunSummary } from '../types'
import { type Ctx, fig, h, money, parseTime, totalCost } from './common'

export interface Bucket { key: string; label: string; hunts: number; packs: number; alpha: number; total: number; unrecorded: number }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const p2 = (n: number) => String(n).padStart(2, '0')
const dayKey = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
const dayName = (d: Date) => `${d.getDate()} ${MON[d.getMonth()]}`
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d }
const addDays = (d: Date, n: number) => { const e = new Date(d); e.setDate(e.getDate() + n); return e }
const monday = (d: Date) => addDays(startOfDay(d.getTime()), -((d.getDay() + 6) % 7))
const dateOf = (r: RunSummary) => parseTime(r.createdAt ?? r.lastEventAt)
const fromKey = (k: string) => new Date(k + 'T00:00:00')

function add(b: Bucket, r: RunSummary) {
  b.hunts++
  b.packs += r.packCostUsd
  b.alpha += r.alphaCostUsd ?? 0
  b.total += totalCost(r)
  if (r.alphaCostUsd === null) b.unrecorded++
}
const empty = (key: string, label: string): Bucket => ({ key, label, hunts: 0, packs: 0, alpha: 0, total: 0, unrecorded: 0 })

/** Hunts by local day (14), local Monday-week (8) and project. Undated hunts count only in projects. */
export function costBuckets(runs: RunSummary[], now: number): { days: Bucket[]; weeks: Bucket[]; projects: Bucket[] } {
  const today = startOfDay(now)
  const days = Array.from({ length: 14 }, (_, i) => { const d = addDays(today, i - 13); return empty(dayKey(d), String(d.getDate())) })
  const weeks = Array.from({ length: 8 }, (_, i) => { const d = addDays(monday(today), (i - 7) * 7); return empty(dayKey(d), dayName(d)) })
  const projects = new Map<string, Bucket>()
  const parents = new Map<string, string>()
  for (const r of runs) {
    const parts = r.project?.split(/[\\/]/).filter(Boolean) ?? []
    const key = parts.filter((x, i) => i || !/^[a-z]:$/i.test(x)).join('/').toLowerCase() // the drive letter does not count: /a/x and C:\a\x are one folder
    if (!projects.has(key)) { projects.set(key, empty(key, parts[parts.length - 1] ?? 'no project')); parents.set(key, parts[parts.length - 2] ?? '') }
    add(projects.get(key)!, r)
    const t = dateOf(r)
    if (t == null) continue
    const d = new Date(t)
    const day = days.find(b => b.key === dayKey(d))
    if (day) add(day, r)
    const week = weeks.find(b => b.key === dayKey(monday(d)))
    if (week) add(week, r)
  }
  const list = [...projects.values()]
  // two folders with the same name (C:\a\app, D:\b\app) stay two rows, told apart by their parent folder
  const names = list.map(b => b.label)
  for (const b of list) if (names.filter(n => n === b.label).length > 1) b.label = `${parents.get(b.key)}/${b.label}`
  return { days, weeks, projects: list.sort((a, b) => b.total - a.total) }
}

/** A round grid step so the chart has at most 4 intervals. */
function gridStep(max: number): number {
  for (const base of [0.1, 1, 10, 100]) for (const m of [1, 2, 5]) if (max / (base * m) <= 4) return base * m
  return 1000
}

function chart(days: Bucket[], now: number): HTMLElement {
  const max = Math.max(...days.map(d => d.total), 0.01)
  const step = gridStep(max)
  const lines = Math.ceil(max / step - 1e-9)
  const top = lines * step
  const grid = h('div', 'grid', ...Array.from({ length: lines + 1 }, (_, i) => h('div', null, h('span', null, '$' + +(top - i * step).toFixed(2)))))
  const todayKey = dayKey(new Date(now))
  const cols = h('div', 'cols', ...days.map(d => h('div', { class: 'col' + (d.key === todayKey ? ' today' : ''), title: `${dayName(fromKey(d.key))} · packs ${money(d.packs)} · alpha ${money(d.alpha)} · total ${money(d.total)}` },
    h('i', { class: 'packs', style: `height:${(d.packs / top) * 100}%` }),
    h('i', { class: 'alpha', style: `height:${(d.alpha / top) * 100}%` }))))
  const busy = days.filter(d => d.total > 0).map(d => `${money(d.total)} on ${dayName(fromKey(d.key))}`)
  return h('div', null,
    h('div', { class: 'chart', role: 'img', 'aria-label': `Cost per day, last 14 days: ${busy.length ? busy.join(', ') : 'nothing'}` }, grid, cols),
    h('div', 'days', ...days.map(d => h('span', d.key === todayKey ? 't' : null, d.label))))
}

function table(title: string, first: string, rows: Bucket[]): HTMLElement {
  return h('section', null, h('h2', null, title),
    h('table', null,
      h('thead', null, h('tr', null, h('th', null, first), ...['Hunts', 'Packs', 'Alpha', 'Total'].map(t => h('th', 'r', t)))),
      h('tbody', null, ...rows.map(b => h('tr', null,
        h('td', null, b.label), h('td', 'r', String(b.hunts)), h('td', 'r', money(b.packs)),
        h('td', 'r', money(b.alpha) + (b.unrecorded ? '*' : '')), h('td', 'r', money(b.total)))))))
}

export function costsView(runs: RunSummary[], _ctx: Ctx): HTMLElement {
  const now = Date.now()
  const { days, weeks, projects } = costBuckets(runs, now)
  const keys = new Set(days.map(d => d.key))
  const recent = runs.filter(r => { const t = dateOf(r); return t != null && keys.has(dayKey(new Date(t))) })
  const total = days.reduce((s, d) => s + d.total, 0)
  const priciest = recent.reduce<RunSummary | null>((m, r) => (!m || totalCost(r) > totalCost(m) ? r : m), null)
  const unrecorded = projects.reduce((n, b) => n + b.unrecorded, 0)
  return h('div', 'wrap costs',
    h('h1', null, 'Costs'),
    h('p', 'lede', 'What hunts cost, packs and alpha together, in dollars as the plugin records them.'),
    h('div', 'figs',
      fig(money(total), `Last 14 days, ${recent.length} hunt${recent.length === 1 ? '' : 's'}`),
      fig(money(days[13].total), 'Today'),
      fig(money(recent.length ? total / recent.length : 0), 'Average per hunt'),
      fig(priciest ? money(totalCost(priciest)) : '—', priciest ? `Priciest hunt${priciest.kind === 'unknown' ? '' : `, ${/^[aeiou]/.test(priciest.kind) ? 'an' : 'a'} ${priciest.kind}`}` : 'Priciest hunt')),
    chart(days, now),
    table('By week', 'Week', weeks),
    table('By project', 'Project', projects),
    unrecorded ? h('p', 'note', `* Alpha not recorded for ${unrecorded} hunt${unrecorded === 1 ? '' : 's'} (from before plugin 0.7): their totals count the packs only.`) : null)
}
