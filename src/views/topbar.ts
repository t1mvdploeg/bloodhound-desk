import { CELLS, COLS, ROWS, WORD } from '../logo8a'
import type { RunSummary, Usage } from '../types'
import { age, button, type Ctx, h, money, parseTime, pct, totalCost } from './common'

export type View = 'hunts' | 'costs' | 'kennel'

// ---------- pure (tested in tests/shell.test.ts) ----------

/** The newest usage measurement over all hunts (by `usage.at`); null when none has one. */
export function latestUsage(runs: RunSummary[]): Usage | null {
  let best: Usage | null = null
  let bestAt = -Infinity
  for (const r of runs) {
    const t = parseTime(r.usage?.at)
    if (r.usage && t != null && t > bestAt) { best = r.usage; bestAt = t }
  }
  return best
}

/** One limit row: the percent as measured, and a note on its reset. A measurement from before the last reset says nothing about now. */
export function usageLine(pct: number | null, resetsAt: string | null, at: string | null, now: number): { pct: number | null; note: string } {
  const reset = parseTime(resetsAt)
  if (reset != null && reset > now) {
    const ms = reset - now
    return { pct, note: ms < 3600000 ? `resets in ${Math.min(59, Math.max(1, Math.round(ms / 60000)))} min` : `resets in ${Math.round(ms / 3600000)}h` }
  }
  const t = parseTime(at)
  if (reset != null && t != null && t < reset) return { pct: null, note: 'unknown since reset' }
  return { pct, note: '' }
}

export function meterTone(pct: number | null, noNewAt: number, pauseAt: number): 'ok' | 'near' | 'stop' {
  if (pct == null || pct < noNewAt) return 'ok'
  return pct >= pauseAt ? 'stop' : 'near'
}

/** What the hunts dated today and the 13 local days before cost, alpha included when recorded. */
export function recentCost(runs: RunSummary[], now: number): number {
  const from = new Date(now)
  from.setHours(0, 0, 0, 0)
  from.setDate(from.getDate() - 13)
  return runs.reduce((sum, r) => {
    const t = parseTime(r.createdAt ?? r.lastEventAt)
    return t != null && t >= from.getTime() ? sum + totalCost(r) : sum
  }, 0)
}

// ---------- logo ----------

const SVG = 'http://www.w3.org/2000/svg'

/** The ASCII hound of the logo: one `<text>` per cell, 12 × 24 units each; colours per theme via `--d` / `--l` (see tokens.css). */
export function houndSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'hound')
  svg.setAttribute('viewBox', `0 0 ${COLS * 12} ${ROWS * 24}`)
  svg.setAttribute('aria-hidden', 'true')
  const g = document.createElementNS(SVG, 'g')
  for (const c of CELLS) {
    const t = document.createElementNS(SVG, 'text')
    t.setAttribute('x', String(c.c * 12 + 6))
    t.setAttribute('y', String(c.r * 24 + 19))
    if (c.layer === 'trail') t.setAttribute('class', 'trail')
    t.style.setProperty('--d', c.dark)
    t.style.setProperty('--l', c.light)
    t.textContent = c.ch
    g.append(t)
  }
  svg.append(g)
  return svg
}

/** The BLOODHOUND word, both theme variants; CSS shows one. */
export function wordmarkSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'wordmark')
  svg.setAttribute('viewBox', `0 0 ${WORD.box[0]} ${WORD.box[1]}`)
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', 'Bloodhound')
  for (const theme of ['dark', 'light'] as const) {
    const g = document.createElementNS(SVG, 'g')
    g.setAttribute('class', `wm-${theme}`)
    for (const p of WORD[theme]) {
      const path = document.createElementNS(SVG, 'path')
      path.setAttribute('fill', p.fill)
      if (p.crisp) path.setAttribute('shape-rendering', 'crispEdges')
      path.setAttribute('d', p.d)
      g.append(path)
    }
    svg.append(g)
  }
  return svg
}

// ---------- the bar ----------

const TABS: [View, string][] = [['hunts', 'Hunts'], ['costs', 'Costs'], ['kennel', 'Kennel']]

/** The 2A top bar: brand, tabs, the usage limits and New hunt. `update` runs on every poll so ages and resets stay current. */
export function topBar(ctx: Ctx, onTab: (v: View) => void, onNew: () => void): { el: HTMLElement; update(runs: RunSummary[], view: View): void } {
  const need = h('span', 'need')
  const cost = h('span', { class: 'num', title: 'What the hunts of the last 14 days cost' })
  const tabs = TABS.map(([v, label]) => h('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': 'false', onclick: () => onTab(v) },
    label, v === 'hunts' ? need : v === 'costs' ? cost : null))

  const row = (label: string) => {
    const bar = h('i'), m = h('span', 'm', bar), v = h('span', 'v num'), note = h('span', 'note')
    return { els: [h('span', 'k', label), m, v, note], bar, m, v, note }
  }
  const five = row('5-hour limit'), week = row('Weekly limit')
  const stamp = h('span', 'stamp')
  const limits = h('div', { class: 'limits', title: 'Claude usage limits, as the newest hunt measured them' }, five.els, week.els, stamp)

  const el = h('header', 'bar',
    h('div', { class: 'brand', title: 'Bloodhound Desk: follow the hunts of the bloodhound plugin for Claude Code' },
      houndSvg(),
      h('span', 'id', wordmarkSvg(), h('span', 'what', 'Watch your Claude Code packs at work'))),
    h('nav', { class: 'nav', role: 'tablist', 'aria-label': 'Views' }, tabs),
    h('div', 'spacer', ctx.api.demo ? h('span', { class: 'demo', title: 'Not your hunts: sample data in a plain browser' }, 'demo data') : null),
    limits,
    h('div', 'act', button('New hunt', onNew, 'btn primary')))

  function fill(r: ReturnType<typeof row>, value: number | null, resetsAt: string | null, at: string | null, pauseAt: number, now: number) {
    const line = usageLine(value, resetsAt, at, now)
    const tone = meterTone(line.pct, ctx.kennel?.noNewAt ?? 85, pauseAt)
    r.bar.style.width = `${Math.max(0, Math.min(100, line.pct ?? 0))}%`
    r.m.className = `m ${tone}`
    r.v.className = `v num ${tone}`
    r.v.textContent = pct(line.pct)
    r.note.textContent = line.note
  }

  return {
    el,
    update(runs, view) {
      const now = Date.now()
      tabs.forEach((t, i) => t.setAttribute('aria-selected', String(TABS[i][0] === view)))
      const needs = runs.filter(r => r.state === 'live').reduce((n, r) => n + r.needsYou, 0)
      need.textContent = needs ? `${needs} need you` : ''
      cost.textContent = money(recentCost(runs, now))
      const u = latestUsage(runs)
      fill(five, u?.fiveHourPct ?? null, u?.fiveResetsAt ?? null, u?.at ?? null, ctx.kennel?.pause5hAt ?? 95, now)
      fill(week, u?.weekPct ?? null, u?.weekResetsAt ?? null, u?.at ?? null, ctx.kennel?.pauseWeekAt ?? 98, now)
      stamp.textContent = u ? `Changed ${age(u.at, now)}` : 'No usage measured yet'
    },
  }
}
