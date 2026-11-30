import type { Api, RunDetail, RunSummary } from './types'
import { age, button, type Ctx, detailKey, durationNode, h } from './views/common'
import { costsView } from './views/costs'
import { kennelView } from './views/kennel'
import { liveView } from './views/live'
import { openNewRun } from './views/newrun'
import { reportView } from './views/report'
import { sidebar } from './views/sidebar'
import { topBar, type View } from './views/topbar'

const POLL_MS = 2000
const VIEWS: View[] = ['hunts', 'costs', 'kennel']

export function startApp(root: HTMLElement, api: Api): void {
  const toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' })
  function toast(text: string, tone: 'ok' | 'bad' | 'info', action?: { label: string; run: () => void }) {
    const t = h('div', `toast ${tone}`, h('span', 'txt', text),
      action ? h('button', { class: 'btn quiet sm', type: 'button', onclick: () => { t.remove(); action.run() } }, action.label) : null,
      h('button', { class: 'x', type: 'button', 'aria-label': 'Dismiss', onclick: () => t.remove() }, '×'))
    toasts.append(t)
    setTimeout(() => t.remove(), tone === 'bad' || action ? 9000 : 4500)
  }

  /** A modal question. The dialog's form returns the pressed button's value; Esc closes with none (false). */
  function confirm(text: string, ok: string): Promise<boolean> {
    return new Promise(resolve => {
      const opener = document.activeElement as HTMLElement | null
      const dlg = h('dialog', { class: 'confirm', 'aria-describedby': 'cf-text' },
        h('form', { method: 'dialog' },
          h('p', { id: 'cf-text' }, text),
          h('footer', null,
            h('button', { class: 'btn quiet', type: 'submit', value: 'cancel' }, 'Cancel'),
            h('button', { class: 'btn primary', type: 'submit', value: 'ok' }, ok))))
      dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'ok'); dlg.remove(); opener?.focus() })
      document.body.append(dlg)
      dlg.showModal()
    })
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
    toast,
    confirm,
    kennel: null,
    kennelChanged(k) { ctx.kennel = k; bar.update(runs, view) },
  }
  // the limit meter falls back to 85/95/98 until (or unless) this arrives; the Kennel tab reads again on every open
  const readKennel = () => api.getKennel().then(k => ctx.kennelChanged(k), () => { /* no kennel: defaults */ })
  void readKennel()

  // `#run=<id>` selects a hunt, `#view=costs|kennel` opens a tab, `#new` opens the New hunt dialog (handy for screenshots)
  const hash = new URLSearchParams(location.hash.slice(1))
  let view: View = VIEWS.find(v => v === hash.get('view')) ?? 'hunts'
  let selected: string | null = hash.get('run')
  let runs: RunSummary[] = []

  const newHunt = () => void openNewRun(ctx, bar.el.querySelector<HTMLElement>('.act .btn') ?? undefined)
  const bar = topBar(ctx, setView, newHunt)
  const side = sidebar(open)
  const main = h('main', { class: 'main', tabindex: -1 })
  const body = h('div', 'body', side.el, main)
  root.classList.add('app')
  root.replaceChildren(bar.el, body)
  document.body.append(toasts)
  const nav = side.el.querySelector<HTMLElement>('.runs')!

  let runsJson = ''
  let detailJson = ''
  let costsJson = ''
  let busy = false
  let again = false
  let lastErr = ''
  let emptyKey = ''
  /** The newest detail, held back while the user has text selected in `main` (a redraw would drop the selection). */
  let pending: RunDetail | null = null

  const selecting = () => {
    const sel = document.getSelection()
    return !!sel && !sel.isCollapsed && !!sel.anchorNode && main.contains(sel.anchorNode)
  }
  document.addEventListener('selectionchange', () => { if (pending && !selecting()) drawDetail(pending) })

  function drawDetail(d: RunDetail) {
    if (selecting()) { pending = d; return }
    pending = null
    const keep = new Map([...main.querySelectorAll<HTMLDetailsElement>('details[data-key]')].map(x => [x.dataset.key!, x.open]))
    const top = main.scrollTop
    const focus = focusKey(document.activeElement)
    const v = d.summary.state === 'live' ? liveView(d, ctx) : reportView(d, ctx)
    for (const x of v.querySelectorAll<HTMLDetailsElement>('details[data-key]')) if (keep.has(x.dataset.key!)) x.open = keep.get(x.dataset.key!)!
    main.replaceChildren(v)
    main.scrollTop = top
    emptyKey = ''
    tickStops()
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
    pending = null
    main.replaceChildren(h('div', 'empty', h('p', null, text), withButton ? button('New hunt', newHunt, 'btn primary') : null))
  }

  /** The stop notice of a live hunt shows once the plugin has not picked up the request for 90 s. */
  function tickStops() {
    for (const e of main.querySelectorAll<HTMLElement>('[data-stop-at]')) e.hidden = Date.now() - Number(e.dataset.stopAt) <= 90000
  }

  /** Ticks elapsed times and ages in place between data changes. */
  function tickClocks(d: RunDetail) {
    for (const e of main.querySelectorAll<HTMLElement>('[data-since]')) e.replaceChildren(...durationNode(Date.now() - Number(e.dataset.since)))
    // the heartbeat is the one volatile field (see detailKey): the view is not redrawn for it
    for (const e of main.querySelectorAll<HTMLElement>('[data-age]')) { e.dataset.age = d.alpha?.heartbeat ?? ''; e.textContent = age(d.alpha?.heartbeat ?? null) }
    tickStops()
  }

  function drawKennel() {
    void readKennel().then(() => { if (view === 'kennel') main.replaceChildren(kennelView(ctx)) })
  }

  function setView(v: View) {
    if (v === view) return
    view = v
    pending = null
    detailJson = ''
    costsJson = ''
    emptyKey = ''
    body.classList.toggle('wide', v !== 'hunts')
    history.replaceState(null, '', v !== 'hunts' ? `#view=${v}` : selected ? `#run=${encodeURIComponent(selected)}` : location.pathname + location.search)
    main.replaceChildren()
    main.scrollTop = 0
    bar.update(runs, view)
    if (v === 'kennel') { document.title = 'Kennel · Bloodhound'; drawKennel() }
    if (v === 'costs') document.title = 'Costs · Bloodhound'
    void refresh()
  }

  async function refresh() {
    if (busy) { again = true; return }
    busy = true
    try {
      runs = await api.listRuns()
      bar.update(runs, view)
      const j = JSON.stringify([runs, selected])
      if (j !== runsJson) { runsJson = j; side.update(runs, selected) }
      if (view === 'costs') {
        lastErr = ''
        const cj = JSON.stringify(runs)
        if (cj !== costsJson) { costsJson = cj; main.replaceChildren(costsView(runs, ctx)) }
        return
      }
      if (view === 'kennel') { lastErr = ''; return } // drawn once per open: edits survive the polls
      if (!selected || !runs.some(r => r.id === selected)) {
        if (!runs.length) { drawEmpty('No hunts yet. A hunt you start with /bloodhound shows up here.', true); return }
        if (selected) { drawEmpty(`There is no hunt ${selected}.`); return }
        selected = (runs.find(r => r.state === 'live') ?? runs[0]).id
        runsJson = JSON.stringify([runs, selected])
        side.update(runs, selected)
      }
      const want = selected
      const d = await api.getRun(want)
      if (selected !== want || view !== 'hunts') return // another hunt or tab was opened meanwhile; `again` runs a refresh for it
      lastErr = ''
      const dj = detailKey(d)
      if (dj !== detailJson) { detailJson = dj; drawDetail(d) } else tickClocks(d)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (view === 'hunts' && !detailJson) drawEmpty(msg)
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
    pending = null
    images.clear()
    history.replaceState(null, '', `#run=${encodeURIComponent(id)}`)
    runsJson = ''
    main.scrollTop = 0
    void refresh()
  }

  // ↑/↓ from anywhere outside a field jumps into the hunt list
  document.addEventListener('keydown', (e) => {
    if (view !== 'hunts' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || nav.contains(document.activeElement)) return
    if (e.target !== document.body) return
    const cur = nav.querySelector<HTMLElement>('.run[aria-current]') ?? nav.querySelector<HTMLElement>('.run')
    if (cur) { cur.focus(); e.preventDefault() }
  })

  body.classList.toggle('wide', view !== 'hunts')
  bar.update(runs, view)
  if (view === 'kennel') drawKennel()
  void refresh()
  setInterval(() => { if (!document.hidden) void refresh() }, POLL_MS)
  // The poll is paused while hidden: catch up at once when the window comes back, not up to POLL_MS later.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh() })
  window.addEventListener('focus', () => void refresh())
  if (hash.has('new')) newHunt()
}
