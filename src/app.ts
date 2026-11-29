import type { Api, RunDetail, RunSummary } from './types'
import { age, button, type Ctx, detailKey, durationNode, h } from './views/common'
import { liveView } from './views/live'
import { openNewRun } from './views/newrun'
import { reportView } from './views/report'
import { listKeys, runList } from './views/sidebar'

const POLL_MS = 2000

export function startApp(root: HTMLElement, api: Api): void {
  const toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' })
  function toast(text: string, tone: 'ok' | 'bad' | 'info') {
    const t = h('div', `toast ${tone}`, h('span', null, text), h('button', { class: 'x', type: 'button', 'aria-label': 'Dismiss', onclick: () => t.remove() }, '×'))
    toasts.append(t)
    setTimeout(() => t.remove(), tone === 'bad' ? 9000 : 4500)
  }

  const images = new Map<string, Promise<string>>()
  const ctx: Ctx = {
    api,
    async act(done, fn) {
      try { await fn(); toast(done, 'ok'); return true } catch (e) {
        toast(e instanceof Error ? e.message : String(e), api.demo ? 'info' : 'bad')
        return false
      }
    },
    image(runId, pack, path) {
      const key = `${runId}\n${pack}\n${path}`
      let p = images.get(key)
      if (!p) { p = api.readImage(runId, pack, path); images.set(key, p); p.catch(() => images.delete(key)) }
      return p
    },
  }

  const nav = h('nav', { class: 'runs', 'aria-label': 'Runs' })
  const main = h('main', { class: 'main', tabindex: -1 })
  const newBtn: HTMLButtonElement = button('New run', () => openNewRun(ctx, newBtn), 'btn primary new')
  newBtn.prepend(h('span', { class: 'plus', 'aria-hidden': 'true' }, '+'))
  const side = h('aside', 'side',
    h('div', 'brand', h('span', 'word', h('b', null, 'BLOOD'), 'HOUND'), api.demo ? h('span', { class: 'demo', title: 'Not your runs: sample data in a plain browser' }, 'demo data') : null),
    newBtn, nav)
  root.classList.add('app')
  root.replaceChildren(side, main)
  document.body.append(toasts)
  listKeys(nav)

  let runs: RunSummary[] = []
  // `#run=<id>` selects a run, `#new` opens the New run dialog (handy for screenshots)
  const hash = new URLSearchParams(location.hash.slice(1))
  let selected: string | null = hash.get('run')
  let runsJson = ''
  let detailJson = ''
  let busy = false
  let again = false
  let lastErr = ''
  let emptyKey = ''

  function drawList() {
    const focusId = (document.activeElement as HTMLElement | null)?.closest?.('.run')?.getAttribute('data-id')
    nav.replaceChildren(...runList(runs, selected, open))
    if (focusId) nav.querySelector<HTMLElement>(`.run[data-id="${CSS.escape(focusId)}"]`)?.focus()
  }

  function drawDetail(d: RunDetail) {
    const keep = new Map([...main.querySelectorAll<HTMLDetailsElement>('details[data-key]')].map(x => [x.dataset.key!, x.open]))
    const top = main.scrollTop
    const focus = focusKey(document.activeElement)
    const view = d.summary.state === 'live' ? liveView(d, ctx) : reportView(d, ctx)
    for (const x of view.querySelectorAll<HTMLDetailsElement>('details[data-key]')) if (keep.has(x.dataset.key!)) x.open = keep.get(x.dataset.key!)!
    main.replaceChildren(view)
    main.scrollTop = top
    emptyKey = ''
    if (focus) restoreFocus(focus)
    document.title = `${d.summary.goal.slice(0, 60)} · Bloodhound`
  }

  /** Identifies the focused control inside `main` so it can be found again after a redraw. */
  function focusKey(el: Element | null): { key: string; nth: number } | null {
    if (!el || !main.contains(el) || el === main) return null
    const key = controlKey(el)
    return { key, nth: [...main.querySelectorAll(el.tagName)].filter(x => controlKey(x) === key).indexOf(el) }
  }
  const controlKey = (el: Element) => `${el.tagName}|${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 60)}`
  function restoreFocus(f: { key: string; nth: number }) {
    const tag = f.key.split('|')[0]
    ;[...main.querySelectorAll<HTMLElement>(tag)].filter(x => controlKey(x) === f.key)[Math.max(0, f.nth)]?.focus({ preventScroll: true })
  }

  function drawEmpty(text: string, withButton = false) {
    const key = `${text}|${withButton}`
    if (key === emptyKey) return
    emptyKey = key
    detailJson = ''
    const btn: HTMLButtonElement = button('New run', () => openNewRun(ctx, btn), 'btn primary')
    main.replaceChildren(h('div', 'empty', h('div', 'word', h('b', null, 'BLOOD'), 'HOUND'), h('p', null, text), withButton ? btn : null))
  }

  /** Ticks elapsed times and ages in place between data changes. */
  function tickClocks(d: RunDetail) {
    for (const e of main.querySelectorAll<HTMLElement>('[data-since]')) e.replaceChildren(...durationNode(Date.now() - Number(e.dataset.since)))
    // the heartbeat is the one volatile field (see detailKey): the view is not redrawn for it
    for (const e of main.querySelectorAll<HTMLElement>('[data-age]')) { e.dataset.age = d.alpha?.heartbeat ?? ''; e.textContent = age(d.alpha?.heartbeat ?? null) }
  }

  async function refresh() {
    if (busy) { again = true; return }
    busy = true
    try {
      runs = await api.listRuns()
      const j = JSON.stringify([runs, selected])
      if (j !== runsJson) { runsJson = j; drawList() }
      if (!selected || !runs.some(r => r.id === selected)) {
        if (!runs.length) { drawEmpty('No runs yet. A run you start with /bloodhound shows up here.', true); return }
        if (selected) { drawEmpty(`There is no run ${selected}.`); return }
        selected = (runs.find(r => r.state === 'live') ?? runs[0]).id
        runsJson = ''
        drawList()
      }
      const want = selected
      const d = await api.getRun(want)
      if (selected !== want) return // another run was opened meanwhile; `again` runs a refresh for it
      lastErr = ''
      const dj = detailKey(d)
      if (dj !== detailJson) { detailJson = dj; drawDetail(d) } else tickClocks(d)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!detailJson) drawEmpty(msg)
      else if (msg !== lastErr) toast(msg, 'bad')
      lastErr = msg
    } finally {
      busy = false
      if (again) { again = false; void refresh() }
    }
  }

  function open(id: string) {
    if (id === selected) return
    selected = id
    detailJson = ''
    images.clear()
    history.replaceState(null, '', `#run=${encodeURIComponent(id)}`)
    runsJson = ''
    main.scrollTop = 0
    void refresh()
  }

  // ↑/↓ from anywhere outside a field jumps into the run list
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || nav.contains(document.activeElement)) return
    if (e.target !== document.body) return
    const cur = nav.querySelector<HTMLElement>('.run[aria-current]') ?? nav.querySelector<HTMLElement>('.run')
    if (cur) { cur.focus(); e.preventDefault() }
  })

  void refresh()
  setInterval(() => { if (!document.hidden) void refresh() }, POLL_MS)
  if (hash.has('new')) void openNewRun(ctx, newBtn)
}
