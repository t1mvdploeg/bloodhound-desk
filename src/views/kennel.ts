import { type Ctx, h } from './common'

export const KENNEL_KEYS = ['maxPack', 'maxPups', 'maxHeavy'] as const
export type KennelKey = typeof KENNEL_KEYS[number]
// Mirrors the plugin's LIMITS and BOUNDS; Rust validates again.
export const KENNEL_BOUNDS: Record<KennelKey, [number, number]> = { maxPack: [1, 12], maxPups: [1, 16], maxHeavy: [1, 12] }
export const KENNEL_DEFAULTS: Record<KennelKey, number> = { maxPack: 3, maxPups: 4, maxHeavy: 2 }

export const KENNEL_TEXT: Record<KennelKey, string> = {
  maxPack: 'Packs one alpha may send out at the same time.',
  maxPups: 'Pups (helper sessions) one pack may run at the same time. Each pack has its own limit.',
  maxHeavy: 'Heavy jobs at once, such as big builds or full test suites. Keeps the pc responsive. Advice to the sessions only: the plugin does not enforce it.',
}

export function stepValue(key: KennelKey, value: number, delta: -1 | 1): number {
  const [lo, hi] = KENNEL_BOUNDS[key]
  return Math.min(hi, Math.max(lo, value + delta))
}

/** What to save: the keys the user changed on the screen, on top of the fresh file (an unchanged key keeps what the file says now). */
export function mergeKennel(shown: Record<KennelKey, number>, vals: Record<KennelKey, number>, fresh: Partial<Record<KennelKey, number | null>> | null): Record<KennelKey, number> {
  const out = {} as Record<KennelKey, number>
  for (const k of KENNEL_KEYS) out[k] = vals[k] !== shown[k] ? vals[k] : fresh?.[k] ?? KENNEL_DEFAULTS[k]
  return out
}

export function kennelView(ctx: Ctx): HTMLElement {
  const vals = {} as Record<KennelKey, number>
  const shown = {} as Record<KennelKey, number>
  const outs = {} as Record<KennelKey, HTMLOutputElement>
  const btns = {} as Record<KennelKey, [HTMLButtonElement, HTMLButtonElement]>
  const paint = () => {
    for (const k of KENNEL_KEYS) {
      outs[k].textContent = String(vals[k])
      btns[k][0].disabled = vals[k] <= KENNEL_BOUNDS[k][0]
      btns[k][1].disabled = vals[k] >= KENNEL_BOUNDS[k][1]
    }
  }
  const load = () => { for (const k of KENNEL_KEYS) shown[k] = vals[k] = ctx.kennel?.[k] ?? KENNEL_DEFAULTS[k]; paint() }
  const reload = async () => { ctx.kennelChanged(await ctx.api.getKennel()); load() }

  const rows = KENNEL_KEYS.map(k => {
    const less = h('button', { type: 'button', 'aria-label': 'less', onclick: () => { vals[k] = stepValue(k, vals[k], -1); paint() } }, '−')
    const more = h('button', { type: 'button', 'aria-label': 'more', onclick: () => { vals[k] = stepValue(k, vals[k], 1); paint() } }, '+')
    outs[k] = h('output')
    btns[k] = [less, more]
    return h('div', 'ks',
      h('div', null, h('code', null, k), h('p', null, KENNEL_TEXT[k]), h('span', 'dflt', `default ${KENNEL_DEFAULTS[k]}`)),
      h('div', 'stepper', less, outs[k], more))
  })

  const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    const saved = await ctx.act('Saved kennel.json.', async () => {
      // read again right before writing: /bloodhound:kennel may have changed a key since this tab was opened
      const fresh = await ctx.api.getKennel().catch(() => ctx.kennel)
      const m = mergeKennel(shown, vals, fresh)
      await ctx.api.setKennel(m.maxPack, m.maxPups, m.maxHeavy)
    })
    if (saved) await reload().catch(() => {})
  } }, 'Save')
  const reset = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (await ctx.act('Kennel is back to the defaults.', () => ctx.api.resetKennel())) await reload().catch(() => {})
  } }, 'Reset to defaults')

  load()
  return h('div', 'wrap kennel',
    h('div', 'vh', h('div', null, h('h1', null, 'Kennel'), h('p', null, 'How many sessions bloodhound may run at once.')), h('div', 'acts', save, reset)),
    ...rows,
    h('div', 'note', 'Applies to the next hunt you start; a running hunt keeps its caps.'),
    h('div', 'note', 'Same as ', h('code', null, '/bloodhound:kennel'), ', saved for all projects.'))
}
