import { describe, expect, it } from 'vitest'
import { introCells, poseAt, statusText } from '../src/intro'
import { CELLS, COLS, ROWS } from '../src/logo8a'

describe('intro 1C', () => {
  it('rest pose is the logo', () => {
    expect(introCells(0, false)).toEqual(CELLS)
  })

  it('poses follow the 1C timeline', () => {
    expect(poseAt(0).pose).toBe(0)
    expect(poseAt(300).pose).toBe(1)
    expect(poseAt(400).pose).toBe(2)
    expect(poseAt(800).pose).toBe(1)
    expect(poseAt(900).pose).toBe(0)
    expect(poseAt(1050).sniff).toBe(true)
    expect(poseAt(1200).sniff).toBe(false)
    expect(poseAt(2000)).toEqual({ pose: 0, sniff: false })
  })

  it('lifted head stays on the grid', () => {
    for (const pose of [0, 1, 2] as const) {
      for (const sniff of [false, true]) {
        const cells = introCells(pose, sniff)
        for (const c of cells) expect(c.r >= 0 && c.r < ROWS && c.c >= 0 && c.c < COLS, `${pose} ${sniff} ${c.r},${c.c}`).toBe(true)
        expect(new Set(cells.map((c) => `${c.r},${c.c}`)).size, `${pose} ${sniff}`).toBe(cells.length)
      }
    }
  })

  it('snout tilts two rows up', () => {
    const src = CELLS.find((c) => c.r === 15 && c.c === 40)!
    expect(introCells(2, false).some((c) => c.r === 13 && c.c === 40 && c.ch === src.ch)).toBe(true)
  })

  it('status words', () => {
    expect(statusText(0, null)).toBe('sniffing out your hunts…')
    expect(statusText(1, null)).toBe('reading hunts…')
    expect(statusText(2, { total: 3, live: 1 })).toBe('3 hunts · 1 live')
    expect(statusText(2, { total: 1, live: 0 })).toBe('1 hunt')
    expect(statusText(2, { total: 0, live: 0 })).toBe('no hunts yet')
  })
})
