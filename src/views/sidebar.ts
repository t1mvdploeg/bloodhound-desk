import type { RunSummary } from '../types'
import { clock, dayLabel, h, money } from './common'

const KIND: Record<string, string> = { build: 'build', check: 'check', research: 'research', mixed: 'mixed', unknown: '—' }

function item(r: RunSummary, selected: boolean, open: (id: string) => void): HTMLElement {
  const label = r.state === 'live' ? 'live' : r.state === 'stopped' ? 'stopped' : 'ended without stop'
  return h('button', {
    class: `run ${r.state}`, type: 'button', 'data-id': r.id, 'aria-current': selected ? 'page' : null,
    title: r.goal, onclick: () => open(r.id),
  },
    h('span', 'goal', h('i', { class: 'dot', title: label }), r.goal),
    h('span', 'meta',
      h('span', `chip ${r.kind}`, KIND[r.kind] ?? r.kind),
      h('span', null, clock(r.createdAt ?? r.lastEventAt) || '—'),
      h('span', null, money(r.packCostUsd)),
      r.needsYou > 0 ? h('span', { class: 'needs', title: `${r.needsYou} waiting on you` }, String(r.needsYou)) : null),
  )
}

/** Live runs first, then the rest grouped by day, newest first. */
export function runList(runs: RunSummary[], selected: string | null, open: (id: string) => void): HTMLElement[] {
  const live = runs.filter(r => r.state === 'live')
  const groups = new Map<string, RunSummary[]>()
  for (const r of runs) {
    if (r.state === 'live') continue
    const day = dayLabel(r.createdAt ?? r.lastEventAt)
    groups.set(day, [...(groups.get(day) ?? []), r])
  }
  const group = (title: string, rs: RunSummary[], cls = '') =>
    h('div', `group ${cls}`, h('div', 'gl', title), rs.map(r => item(r, r.id === selected, open)))
  const out: (HTMLElement | null)[] = [
    live.length ? group('Live now', live, 'live') : null,
    ...[...groups].map(([d, rs]) => group(d, rs)),
    runs.length ? null : h('p', 'none', 'No runs yet. Start one with New run.'),
  ]
  return out.filter((x): x is HTMLElement => !!x)
}

/** ↑/↓ move focus through the runs; Enter or Space opens (native button). */
export function listKeys(nav: HTMLElement) {
  nav.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    const all = [...nav.querySelectorAll<HTMLElement>('.run')]
    if (!all.length) return
    const i = all.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1
      : i < 0 ? 0 : Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))
    all[next].focus()
    all[next].scrollIntoView({ block: 'nearest' })
    e.preventDefault()
  })
}
