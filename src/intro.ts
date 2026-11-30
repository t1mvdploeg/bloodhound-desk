// The intro (1C): the small ASCII hound lifts its head to sniff the air, then puts its nose on the trail for two
// sniffs, while a mono status line counts the hunts. About 1.75 s, plays once; click or a key skips it.
// The last frame is the logo "8A" itself.
import { CELLS, COLS, ROWS, WORD, type Cell } from './logo8a'

type Pose = 0 | 1 | 2
type Counts = { total: number; live: number }

const SNOUT_ROW = 15
const SNOUT = 39 // first column of the snout, which pokes one column forward on a sniff
const LIFT = [[0, 0], [1, 1], [1, 2]] // rows up for [skull and ear, snout]
const isHead = (c: Cell) => c.layer === 'dog' && (c.c >= 32 || (c.r >= 7 && c.r <= 12 && c.c >= 29))

// [ms, pose] and sniff windows, from the 1C mockup
const POSES: [number, Pose][] = [[0, 0], [240, 1], [310, 2], [780, 1], [850, 0]]
const SNIFFS = [[1000, 1100], [1300, 1390]]

export function poseAt(ms: number): { pose: Pose; sniff: boolean } {
  let pose: Pose = 0
  for (const [t, p] of POSES) if (ms >= t) pose = p
  return { pose, sniff: SNIFFS.some(([a, b]) => ms >= a && ms < b) }
}

/** The logo's cells with the head lifted (and the snout nudged on a sniff); same order as CELLS at rest. */
export function introCells(pose: Pose, sniff: boolean): Cell[] {
  const at = new Map<number, Cell>()
  const key = (r: number, c: number) => r * 100 + c
  const head: Cell[] = []
  for (const cell of CELLS) {
    if (!isHead(cell)) at.set(key(cell.r, cell.c), cell)
    else {
      const r = cell.r - LIFT[pose][cell.c >= SNOUT ? 1 : 0]
      const c = cell.c + (sniff && pose === 0 && cell.r === SNOUT_ROW && cell.c >= SNOUT ? 1 : 0)
      head.push(r === cell.r && c === cell.c ? cell : { ...cell, r, c })
    }
  }
  // the head goes down after the body; the right-most cell wins a shared spot
  for (const h of head.sort((a, b) => a.c - b.c)) if (h.r >= 0 && h.c < COLS) at.set(key(h.r, h.c), h)
  return [...at.values()].sort((a, b) => a.r - b.r || a.c - b.c)
}

export function statusText(step: 0 | 1 | 2, counts: Counts | null): string {
  if (step === 0) return 'sniffing out your hunts…'
  if (step === 1 || !counts) return 'reading hunts…'
  if (counts.total === 0) return 'no hunts yet'
  return `${counts.total} ${counts.total === 1 ? 'hunt' : 'hunts'}` + (counts.live > 0 ? ` · ${counts.live} live` : '')
}

// [row, col, char, delay ms, dx in columns]
type Mark = [number, number, string, number, number]
const SCENTS: [number, Mark[]][] = [
  [420, [[12, 46, "'", 0, 0.3], [11, 47, '.', 90, 0.5]]],
  [1000, [[14, 47, "'", 0, 0.5], [13, 48, '.', 70, 0.7], [14, 49, '.', 140, 0.4]]],
  [1300, [[14, 47, '.', 0, 0.6], [13, 47, "'", 80, 0.4]]],
]

const SVG = 'http://www.w3.org/2000/svg'
const MOTION_END = 1750
const COUNTS_WAIT = 2750
const HOLD = 600
const FADE = 320
const MONO = '"Cascadia Mono", "JetBrains Mono", "SF Mono", ui-monospace, Consolas, monospace'

// Lives inside the overlay, so it goes away with it; the app needs no stylesheet for the intro.
const CSS = `
.intro {
  --bg: #0d0e10; --dim: #9aa1a9; --faint: #646b73; --red: #f85149;
  position: fixed; inset: 0; z-index: 1000;
  display: grid; place-items: center;
  background: var(--bg); cursor: pointer;
  transition: opacity ${FADE}ms ease-in;
}
.intro.out { opacity: 0; }
@media (prefers-color-scheme: light) {
  .intro { --bg: #f5f4f1; --dim: #5d636a; --faint: #8f959b; --red: #cf222e; }
  .intro-grid span { color: var(--l); }
  .intro-word .dark { display: none; }
  .intro-word .light { display: inline; }
}
.intro-splash { display: flex; flex-direction: column; align-items: center; font-family: ${MONO}; font-size: clamp(7px, min(0.95vw, 1.75vh), 13px); animation: intro-in 260ms ease-out both; }
@keyframes intro-in { from { opacity: 0; transform: translateY(0.4ch); } }
.intro-stage { position: relative; width: 56ch; }
.intro-grid { margin: 0; font: inherit; line-height: 2ch; white-space: pre; }
/* a thin outline in the same color fills the symbols out, like the logo's SVG */
.intro-grid span { color: var(--d); -webkit-text-stroke: calc(1ch / 12) currentColor; }
.intro-grid .trail { -webkit-text-stroke-width: calc(1.5ch / 12); }
.intro-word { position: absolute; display: block; }
.intro-word .light { display: none; }
.intro-scent { position: absolute; width: 1ch; line-height: 2ch; text-align: center; opacity: 0; pointer-events: none; color: color-mix(in srgb, var(--red) 55%, var(--dim)); animation: intro-scent 620ms cubic-bezier(.2,.6,.3,1) forwards; }
@keyframes intro-scent {
  0% { opacity: 0; transform: translate(0, 0); }
  25% { opacity: .9; }
  100% { opacity: 0; transform: translate(var(--dx, .4ch), -1.4ch); }
}
.intro-status { margin-top: 2.6ch; height: 1.6em; font: 12px/1.6 ${MONO}; letter-spacing: .04em; color: var(--faint); transition: opacity 140ms ease; white-space: nowrap; }
.intro-status.swap { opacity: 0; }
.intro-status b { font-weight: 400; color: var(--dim); }
.intro-status .live { color: var(--red); }
.intro-status .live::before { content: ""; display: inline-block; width: 6px; height: 6px; margin: 0 6px 1px 0; border-radius: 50%; background: currentColor; vertical-align: middle; }
`

/** Plays the intro over the whole window; resolves when it ends or is skipped. `?intro=<ms>` freezes at that moment, `?intro=off` skips. */
export function playIntro(root: HTMLElement, counts: Promise<Counts>, opts: { freezeAt?: number } = {}): Promise<void> {
  const q = new URLSearchParams(location.search).get('intro')
  if (q === 'off') return Promise.resolve()
  const freeze = opts.freezeAt ?? (q && !Number.isNaN(Number(q)) ? Number(q) : undefined)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  const el = document.createElement('div')
  el.className = 'intro'
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', 'Bloodhound, loading your hunts')
  el.appendChild(document.createElement('style')).textContent = CSS
  const splash = el.appendChild(document.createElement('div'))
  splash.className = 'intro-splash'
  const stage = splash.appendChild(document.createElement('div'))
  stage.className = 'intro-stage'
  stage.style.height = `${WORD.top * 2 + (WORD.width * WORD.box[1]) / WORD.box[0]}ch`
  const pre = stage.appendChild(document.createElement('pre'))
  pre.className = 'intro-grid'
  pre.setAttribute('aria-hidden', 'true')
  const svg = stage.appendChild(document.createElementNS(SVG, 'svg'))
  svg.setAttribute('class', 'intro-word')
  svg.setAttribute('viewBox', `0 0 ${WORD.box[0]} ${WORD.box[1]}`)
  svg.setAttribute('aria-hidden', 'true')
  Object.assign(svg.style, { left: `${WORD.left}ch`, top: `${WORD.top * 2}ch`, width: `${WORD.width}ch` })
  for (const theme of ['dark', 'light'] as const) {
    const g = svg.appendChild(document.createElementNS(SVG, 'g'))
    g.setAttribute('class', theme)
    for (const p of WORD[theme]) {
      const path = g.appendChild(document.createElementNS(SVG, 'path'))
      path.setAttribute('fill', p.fill)
      if (p.crisp) path.setAttribute('shape-rendering', 'crispEdges')
      path.setAttribute('d', p.d)
    }
  }
  const status = splash.appendChild(document.createElement('div'))
  status.className = 'intro-status'
  status.setAttribute('aria-live', 'polite')

  let drawn = ''
  const draw = (pose: Pose, sniff: boolean) => {
    if (`${pose}${sniff}` === drawn) return
    drawn = `${pose}${sniff}`
    const grid: string[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(' '))
    // cells come from the generated logo only (symbols and hex colors), never from run files
    for (const c of introCells(pose, sniff)) grid[c.r][c.c] = `<span class="${c.layer}" style="--d:${c.dark};--l:${c.light}">${c.ch}</span>`
    pre.innerHTML = grid.map((row) => row.join('').trimEnd()).join('\n')
  }
  const scent = (marks: Mark[], at: number) => {
    for (const [r, c, ch, delay, dx] of marks) {
      const s = stage.appendChild(document.createElement('span'))
      s.className = 'intro-scent'
      s.textContent = ch
      Object.assign(s.style, { top: `${r * 2}ch`, left: `${c}ch`, animationDelay: `${delay}ms` })
      s.style.setProperty('--dx', `${dx}ch`)
      if (freeze !== undefined) {
        // frozen: show the mark where it is at that moment
        if (freeze - at > 600) { s.remove(); continue }
        s.style.animationDelay = `${delay - (freeze - at)}ms`
        s.style.animationPlayState = 'paused'
      }
      s.addEventListener('animationend', () => s.remove())
    }
  }
  // text nodes only: the numbers come from the run list, never HTML
  let shown = ''
  const say = (step: 0 | 1 | 2, c: Counts | null) => {
    const text = statusText(step, c)
    if (text === shown) return
    const put = () => {
      status.textContent = ''
      if (step === 2 && c && c.live > 0 && c.total > 0) {
        const [head, tail] = text.split(' · ')
        status.appendChild(document.createElement('b')).textContent = head
        status.append(' · ')
        const live = status.appendChild(document.createElement('span'))
        live.className = 'live'
        live.textContent = tail
      } else status.textContent = text
    }
    if (!shown || freeze !== undefined) put()
    else {
      status.classList.add('swap')
      setTimeout(() => { put(); status.classList.remove('swap') }, 140)
    }
    shown = text
  }

  root.append(el)
  return new Promise((resolve) => {
    let done = false
    const timers: number[] = []
    const later = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms))
    const finish = (fadeMs: number) => {
      if (done) return
      done = true
      timers.forEach(clearTimeout)
      removeEventListener('keydown', onKey)
      el.style.transitionDuration = `${fadeMs}ms`
      el.classList.add('out')
      setTimeout(() => { el.remove(); resolve() }, fadeMs)
    }
    const onKey = (e: KeyboardEvent) => {
      if (!isSkipKey(e)) return
      e.preventDefault()
      finish(0)
    }
    addEventListener('keydown', onKey)
    el.addEventListener('click', () => finish(0))

    let got: Counts | null = null
    const settled = counts.then((c) => { got = c }, () => undefined)
    const t0 = performance.now()

    if (freeze !== undefined) { // stays until skipped
      const { pose, sniff } = poseAt(freeze)
      draw(pose, sniff)
      for (const [t, marks] of SCENTS) if (t <= freeze) scent(marks, t)
      const step = freeze >= MOTION_END ? 2 : freeze >= 1000 ? 1 : 0
      say(step === 2 ? 1 : step, null)
      if (step === 2) void settled.then(() => say(2, got))
      return
    }
    if (reduced) { // the end frame; the final status as soon as the counts are there, gone 600 ms later (at most 1000 ms in)
      draw(0, false)
      say(1, null)
      void settled.then(() => {
        if (got) say(2, got)
        later(Math.min(HOLD, Math.max(0, 1000 - (performance.now() - t0))), () => finish(FADE))
      })
      later(1000, () => finish(FADE))
      return
    }
    draw(0, false)
    say(0, null)
    for (const [t, pose] of POSES) later(t, () => draw(pose, false))
    for (const [a, b] of SNIFFS) {
      later(a, () => draw(0, true))
      later(b, () => draw(0, false))
    }
    for (const [t, marks] of SCENTS) later(t, () => scent(marks, t))
    later(1000, () => say(1, null))
    // step 2 at max(1750, counts resolved); not resolved by 2750 (or rejected): stay on step 1, then fade
    const cap = window.setTimeout(() => finish(FADE), COUNTS_WAIT)
    void settled.then(() => {
      if (!got || done) return
      later(Math.max(0, MOTION_END - (performance.now() - t0)), () => {
        clearTimeout(cap)
        say(2, got)
        later(HOLD, () => finish(FADE))
      })
    })
  })
}

/** Any key skips the intro, except a lone modifier (Shift, Ctrl, Alt, Meta, lock keys) or a browser/OS shortcut. */
export const isSkipKey = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>) =>
  !['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'OS'].includes(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey
