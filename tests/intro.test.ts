import { describe, expect, it } from 'vitest'
import { introFrame } from '../src/intro'
import { CELLS, COLS, ROWS } from '../src/logo8a'

const steps = Array.from({ length: 201 }, (_, i) => i / 200)

describe('intro', () => {
  it('final frame equals logo', () => {
    const f = introFrame(1)
    expect(f.cells).toEqual(CELLS)
    expect(f.word).toBe(10)
    expect(f.edge).toBe(0)
  })

  it('no trail before nose', () => {
    // the drops show up only once the nose has reached them: while the hound walks, none is visible
    for (const p of steps) {
      const f = introFrame(p)
      const trail = f.cells.filter((c) => c.layer === 'trail')
      if (f.nose < 45) expect(trail, `progress ${p}`).toEqual([])
    }
    expect(introFrame(0.2).nose).toBeLessThan(45)
    expect(introFrame(0.2).cells.some((c) => c.layer === 'trail')).toBe(false)
  })

  it('frames are within grid', () => {
    for (const p of steps) {
      for (const c of introFrame(p).cells) {
        expect(c.c >= 0 && c.c < COLS && c.r >= 0 && c.r < ROWS, `progress ${p} cell ${c.r},${c.c}`).toBe(true)
      }
      const seen = new Set(introFrame(p).cells.map((c) => `${c.r},${c.c}`))
      expect(seen.size, `progress ${p}: two cells on one spot`).toBe(introFrame(p).cells.length)
    }
  })
})
