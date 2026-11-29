// The intro: the hound walks in from the left, nose down, stops, sniffs, the blood drops show up in front
// of its nose, and BLOODHOUND types in. The last frame is the logo "8A" itself.
import { CELLS, COLS, ROWS, WORD, type Cell } from './logo8a'

export interface Frame {
  cells: Cell[] // visible cells, in grid coordinates
  nose: number // grid column of the nose tip
  word: number // letters of BLOODHOUND shown, 0..10
  edge: number // columns of soft left edge while the hound is still partly off the grid
}

const DURATION = 2600 // ms for progress 0..1
const HOLD = 350 // ms the finished logo stays before it fades
const WALK_END = 0.56
const DISTANCE = 32 // columns walked
const SNIFFS: [number, number][] = [[0.57, 0.6], [0.635, 0.655]] // the snout pokes one column forward
const DROPS = [0.6, 0.655, 0.69] // big drop, small drop, splat
const WAGS: [number, number][] = [[0.64, 0.665], [0.69, 0.715]] // the tail tip flicks once it has the scent
const WORD_FROM = 0.73
const WORD_TO = 0.95
const LETTERS = 10
const WEIGHT = '.:-=+*o%#@'
const NOSE = { r: 15, c: 45 }
const SNOUT = 39 // first column of the snout row (":o%#%@@") that pokes forward on a sniff

const clamp = (v: number) => Math.min(1, Math.max(0, v))

// Constant pace, then a smooth brake over the last 45% of the walk.
function walked(x: number): number {
  const a = 0.55, v = 2 / (1 + a)
  return x < a ? v * x : v * a + v * (x - a) - (v * (x - a) ** 2) / (2 * (1 - a))
}

const dropOf = (c: number) => (c <= 50 ? 0 : c <= 53 ? 1 : 2)
const lighter = (ch: string, by: number) => WEIGHT[Math.max(0, WEIGHT.indexOf(ch) - by)]

export function introFrame(progress: number): Frame {
  const p = clamp(progress)
  const offset = Math.round(-DISTANCE * (1 - walked(clamp(p / WALK_END))))
  // gait by distance, so the legs stop when the hound stops: hind and front legs swing together, then apart
  const pose = [0, 1, 0, -1][Math.floor(-offset / 3) % 4]
  const wag = pose === 1 || WAGS.some(([a, b]) => p >= a && p < b) ? 1 : 0
  const sniff = offset === 0 && SNIFFS.some(([a, b]) => p >= a && p < b) ? 1 : 0
  const cells: Cell[] = []
  for (const cell of CELLS) {
    if (cell.layer === 'trail') {
      const at = DROPS[dropOf(cell.c)]
      if (offset < 0 || p < at) continue
      const age = p - at
      cells.push(age < 0.015 ? { ...cell, ch: lighter(cell.ch, 4) } : age < 0.03 ? { ...cell, ch: lighter(cell.ch, 2) } : cell)
      continue
    }
    let dx = offset
    if (cell.r >= 15 && cell.c < 30) dx += pose * (cell.c < 14 ? 1 : -1)
    if (cell.r <= 1) dx += wag
    if (cell.r === NOSE.r && cell.c >= SNOUT) dx += sniff
    const c = cell.c + dx
    if (c < 0 || c >= COLS) continue
    cells.push(dx ? { ...cell, c } : cell)
  }
  return {
    cells,
    nose: NOSE.c + offset + sniff,
    word: Math.min(LETTERS, Math.floor((LETTERS + 1) * clamp((p - WORD_FROM) / (WORD_TO - WORD_FROM)))),
    edge: Math.min(12, -offset),
  }
}

const SVG = 'http://www.w3.org/2000/svg'

// Lives inside the overlay, so it goes away with it; the app needs no stylesheet for the intro.
const CSS = `
.intro {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  background: #0d0e10;
  cursor: pointer;
  transition: opacity 400ms ease;
}
.intro.out { opacity: 0; }

/* 56 columns wide, about 55% of the window; a row is two columns high, as in the logo */
.intro-stage {
  position: relative;
  width: 56ch;
  font-family: "Cascadia Mono", "JetBrains Mono", ui-monospace, Consolas, monospace;
  font-size: min(1.7vw, 3.2vh);
}
.intro-grid {
  margin: 0;
  font: inherit;
  line-height: 2ch;
  white-space: pre;
}
/* a thin outline in the same color fills the symbols out, like the logo's SVG (1 and 1.5 of 12 units per column) */
.intro-grid span { color: var(--d); -webkit-text-stroke: calc(1ch / 12) currentColor; }
.intro-grid .trail { -webkit-text-stroke-width: calc(1.5ch / 12); }
.intro-word { position: absolute; display: block; }
.intro-word .light { display: none; }

@media (prefers-color-scheme: light) {
  .intro { background: #f5f4f1; }
  .intro-grid span { color: var(--l); }
  .intro-word .dark { display: none; }
  .intro-word .light { display: inline; }
}
`

function build(): { el: HTMLElement; draw: (f: Frame) => void } {
  const el = document.createElement('div')
  el.className = 'intro'
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', 'Bloodhound')
  el.appendChild(document.createElement('style')).textContent = CSS
  const stage = el.appendChild(document.createElement('div'))
  stage.className = 'intro-stage'
  const wordH = (WORD.width * WORD.box[1]) / WORD.box[0]
  stage.style.height = `${WORD.top * 2 + wordH}ch`
  const pre = stage.appendChild(document.createElement('pre'))
  pre.className = 'intro-grid'

  const svg = stage.appendChild(document.createElementNS(SVG, 'svg'))
  svg.setAttribute('class', 'intro-word')
  svg.setAttribute('viewBox', `0 0 ${WORD.box[0]} ${WORD.box[1]}`)
  svg.setAttribute('aria-hidden', 'true')
  Object.assign(svg.style, { left: `${WORD.left}ch`, top: `${WORD.top * 2}ch`, width: `${WORD.width}ch` })
  const clip = svg.appendChild(document.createElementNS(SVG, 'clipPath'))
  clip.id = 'intro-word-clip'
  const rect = clip.appendChild(document.createElementNS(SVG, 'rect'))
  rect.setAttribute('height', String(WORD.box[1]))
  for (const theme of ['dark', 'light'] as const) {
    const g = svg.appendChild(document.createElementNS(SVG, 'g'))
    g.setAttribute('class', theme)
    g.setAttribute('clip-path', 'url(#intro-word-clip)')
    for (const p of WORD[theme]) {
      const path = g.appendChild(document.createElementNS(SVG, 'path'))
      path.setAttribute('fill', p.fill)
      if (p.crisp) path.setAttribute('shape-rendering', 'crispEdges')
      path.setAttribute('d', p.d)
    }
  }

  const draw = (f: Frame) => {
    const grid: string[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(' '))
    for (const c of f.cells) {
      grid[c.r][c.c] = `<span class="${c.layer}" style="--d:${c.dark};--l:${c.light}">${c.ch}</span>`
    }
    // cells come from the generated logo only (symbols and hex colors), never from run files
    pre.innerHTML = grid.map((row) => row.join('').trimEnd()).join('\n')
    pre.style.maskImage = f.edge > 0 ? `linear-gradient(to right, transparent, #000 ${f.edge}ch)` : ''
    // one letter is 4 figlet columns of 32 units; the first column is the dot before the B
    rect.setAttribute('width', String(f.word >= LETTERS ? WORD.box[0] : f.word ? (1 + 4 * f.word) * 32 : 0))
  }
  return { el, draw }
}

/** Any key skips the intro, except a lone modifier (Shift, Ctrl, Alt, Meta, lock keys) or a browser/OS shortcut. */
export const isSkipKey = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>) =>
  !['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'OS'].includes(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey

/** Plays the intro over the whole window; resolves when it ends or is skipped. `?intro=0.4` freezes, `?intro=off` skips. */
export function playIntro(root: HTMLElement, opts: { freezeAt?: number } = {}): Promise<void> {
  const q = new URLSearchParams(location.search).get('intro')
  if (q === 'off') return Promise.resolve()
  const freeze = opts.freezeAt ?? (q && !Number.isNaN(Number(q)) ? clamp(Number(q)) : undefined)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const { el, draw } = build()
  root.append(el)

  return new Promise((resolve) => {
    let done = false
    let raf = 0
    const finish = (fadeMs: number) => {
      if (done) return
      done = true
      cancelAnimationFrame(raf)
      removeEventListener('keydown', onKey)
      draw(introFrame(1))
      el.style.transitionDuration = `${fadeMs}ms`
      el.classList.add('out')
      setTimeout(() => {
        el.remove()
        resolve()
      }, fadeMs)
    }
    const onKey = (e: KeyboardEvent) => {
      if (!isSkipKey(e)) return
      e.preventDefault()
      finish(250)
    }
    addEventListener('keydown', onKey)
    el.addEventListener('click', () => finish(250))

    if (freeze !== undefined) return draw(introFrame(freeze)) // stays until skipped
    if (reduced) {
      draw(introFrame(1))
      setTimeout(() => finish(400), HOLD)
      return
    }
    const t0 = performance.now()
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / DURATION)
      draw(introFrame(p))
      if (p < 1) raf = requestAnimationFrame(tick)
      else setTimeout(() => finish(400), HOLD)
    }
    raf = requestAnimationFrame(tick)
  })
}
