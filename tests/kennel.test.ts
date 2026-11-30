import { describe, expect, it } from 'vitest'
import { KENNEL_DEFAULTS, mergeKennel, stepValue } from '../src/views/kennel'

describe('kennel', () => {
  it('steps stay in bounds', () => {
    expect(stepValue('maxPack', 12, 1)).toBe(12)
    expect(stepValue('maxPack', 1, -1)).toBe(1)
    expect(stepValue('maxPups', 15, 1)).toBe(16)
    expect(stepValue('maxHeavy', 2, -1)).toBe(1)
  })
  it('save keeps a key changed elsewhere meanwhile', () => {
    const shown = { maxPack: 3, maxPups: 4, maxHeavy: 2 }
    // the user raised maxPack only; /bloodhound:kennel set maxPups to 8 in the meantime
    expect(mergeKennel(shown, { maxPack: 5, maxPups: 4, maxHeavy: 2 }, { maxPack: 3, maxPups: 8, maxHeavy: null })).toEqual({ maxPack: 5, maxPups: 8, maxHeavy: 2 })
    // a key the user changed wins; no file means the defaults
    expect(mergeKennel(shown, { maxPack: 3, maxPups: 6, maxHeavy: 2 }, null)).toEqual({ maxPack: 3, maxPups: 6, maxHeavy: 2 })
  })
  it('defaults match the plugin', () => {
    expect(KENNEL_DEFAULTS).toEqual({ maxPack: 3, maxPups: 4, maxHeavy: 2 })
  })
})
