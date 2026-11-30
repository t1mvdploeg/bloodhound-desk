import type { RunSummary } from '../types'
import { button, clock, dayLabel, h, money, totalCost } from './common'

export interface RunFilter {
  q: string
  kind: 'all' | 'build' | 'check' | 'research' | 'mixed'
  state: 'any' | 'live' | 'stopped' | 'ended'
  /** 'all' or a full project path. */
  project: string
}

const KINDS: RunFilter['kind'][] = ['all', 'build', 'check', 'research', 'mixed']
const STATES: [RunFilter['state'], string][] = [['any', 'Any state'], ['live', 'Live'], ['stopped', 'Stopped'], ['ended', 'Ended']]
const NO_FILTER: RunFilter = { q: '', kind: 'all', state: 'any', project: 'all' }
const KEY = 'bloodhound-desk.filter'

const lastSegment = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Hunts that match the filter. Live hunts always pass: what runs now must never hide behind a filter. */
export function filterRuns(runs: RunSummary[], f: RunFilter): RunSummary[] {
  const q = f.q.trim().toLowerCase()
  return runs.filter(r => r.state === 'live' || (
    (!q || r.goal.toLowerCase().includes(q) || r.id.toLowerCase().includes(q))
    && (f.kind === 'all' || r.kind === f.kind)
    && (f.state === 'any' || r.state === f.state)
    && (f.project === 'all' || r.project === f.project)))
}

export function loadFilter(): RunFilter {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (x && typeof x === 'object') return {
      q: typeof x.q === 'string' ? x.q : '',
      kind: KINDS.includes(x.kind) ? x.kind : 'all',
      state: STATES.some(([s]) => s === x.state) ? x.state : 'any',
      project: typeof x.project === 'string' && x.project ? x.project : 'all',
    }
  } catch { /* no storage or junk: no filter */ }
  return { ...NO_FILTER }
}

export function saveFilter(f: RunFilter): void {
  try { localStorage.setItem(KEY, JSON.stringify(f)) } catch { /* no storage: the filter lasts this session */ }
}

function item(r: RunSummary, selected: boolean, open: (id: string) => void): HTMLElement {
  const left = [r.kind === 'unknown' ? 'hunt' : r.kind, r.project ? lastSegment(r.project) : null, r.state === 'live' ? null : r.state].filter(Boolean).join(' · ')
  return h('button', {
    class: `run ${r.state}`, type: 'button', 'data-id': r.id, 'aria-current': selected ? 'page' : null,
    title: r.goal, onclick: () => open(r.id),
  },
    h('span', 'goal', r.goal),
    h('span', 'meta',
      h('span', 'l', left),
      r.state === 'live' && r.needsYou > 0 ? h('span', 'need', `${r.needsYou} need you`) : null,
      h('span', 'r', h('span', 'num', clock(r.createdAt ?? r.lastEventAt) || '—'), h('span', 'num', money(totalCost(r))))),
  )
}

/** Live hunts first, then the rest grouped by day, newest first. */
export function runList(runs: RunSummary[], selected: string | null, open: (id: string) => void): HTMLElement[] {
  const groups = new Map<string, RunSummary[]>()
  const live = runs.filter(r => r.state === 'live')
  if (live.length) groups.set('Live now', live)
  for (const r of runs) {
    if (r.state === 'live') continue
    const day = dayLabel(r.createdAt ?? r.lastEventAt)
    groups.set(day, [...(groups.get(day) ?? []), r])
  }
  return [...groups].flatMap(([title, rs]) => [h('div', 'gl', title), ...rs.map(r => item(r, r.id === selected, open))])
}

/** ↑/↓ move focus through the hunts; Enter or Space opens (native button). */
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

/** The 2A side: search, filters, a count line and the hunt list. The controls are built once, so typing keeps focus across polls. */
export function sidebar(open: (id: string) => void): { el: HTMLElement; update(runs: RunSummary[], selected: string | null): void } {
  let f = loadFilter()
  let runs: RunSummary[] = []
  let selected: string | null = null
  let projectsKey: string | null = null

  const search = h('input', { type: 'search', placeholder: 'Search goals and hunt ids', 'aria-label': 'Search goals and hunt ids', spellcheck: 'false', autocomplete: 'off' })
  search.value = f.q
  search.addEventListener('input', () => set({ q: search.value }))
  const kinds = KINDS.map(k => h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => set({ kind: k }) }, cap(k)))
  const state = h('select', { 'aria-label': 'State', onchange: () => set({ state: state.value as RunFilter['state'] }) },
    STATES.map(([v, label]) => h('option', { value: v }, label)))
  const project = h('select', { 'aria-label': 'Project', onchange: () => set({ project: project.value }) })
  const count = h('span')
  const clear = button('Clear', () => { search.value = ''; set({ ...NO_FILTER }) }, 'clear')
  const nav = h('nav', { class: 'runs', 'aria-label': 'Hunts' })
  listKeys(nav)
  const icon = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M11 11l3.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>', 'image/svg+xml').documentElement

  const el = h('aside', 'side',
    h('div', 'find',
      h('label', 'search', icon, search),
      h('div', { class: 'filters', role: 'group', 'aria-label': 'Filter hunts' },
        kinds, h('span', 'gap'), h('span', 'dd', state), h('span', 'dd', project)),
      h('div', 'count', count, clear)),
    nav)

  function set(p: Partial<RunFilter>) {
    f = { ...f, ...p }
    saveFilter(f)
    draw()
  }

  function draw() {
    kinds.forEach((b, i) => b.setAttribute('aria-pressed', String(KINDS[i] === f.kind)))
    state.value = f.state
    state.parentElement!.classList.toggle('on', f.state !== 'any')
    // a saved project that has no hunts any more stays choosable, so the filter never points at nothing silently
    const paths = [...new Set([...runs.map(r => r.project), f.project === 'all' ? null : f.project].filter((x): x is string => !!x))]
      .sort((a, b) => lastSegment(a).localeCompare(lastSegment(b)) || a.localeCompare(b))
    const key = paths.join('\n')
    if (key !== projectsKey) {
      projectsKey = key
      project.replaceChildren(h('option', { value: 'all' }, 'All projects'), ...paths.map(p => h('option', { value: p, title: p }, lastSegment(p))))
    }
    project.value = f.project
    project.parentElement!.classList.toggle('on', f.project !== 'all')

    const shown = filterRuns(runs, f)
    count.replaceChildren(`${shown.length} hunt${shown.length === 1 ? '' : 's'}, `, h('span', 'num', money(shown.reduce((s, r) => s + totalCost(r), 0))))
    clear.hidden = f.q.trim() === '' && f.kind === 'all' && f.state === 'any' && f.project === 'all'

    const focusId = (document.activeElement as HTMLElement | null)?.closest?.('.run')?.getAttribute('data-id')
    nav.replaceChildren(...runList(shown, selected, open),
      !runs.length ? h('p', 'none', 'No hunts yet.') : !shown.length ? h('p', 'none', 'No hunt matches these filters.') : '')
    if (focusId) nav.querySelector<HTMLElement>(`.run[data-id="${CSS.escape(focusId)}"]`)?.focus()
  }

  return { el, update(r, sel) { runs = r; selected = sel; draw() } }
}
