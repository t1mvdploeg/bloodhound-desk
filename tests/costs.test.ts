import { describe, expect, it } from 'vitest'
import { costBuckets } from '../src/views/costs'
import type { RunSummary } from '../src/types'

const run = (o: Partial<RunSummary>): RunSummary => ({
  id: 'x', goal: '', createdAt: null, state: 'ended', kind: 'build', packs: 0, packCostUsd: 0, alphaCostUsd: 0,
  project: null, usage: null, needsYou: 0, lastEventAt: null, ...o,
})
const now = new Date(2026, 10, 30, 15, 0).getTime() // Mon 30 Nov 2026, local
const at = (m: number, d: number, hh = 12) => new Date(2026, m, d, hh).toISOString()

describe('costs', () => {
  it('days are local and 14 long', () => {
    const { days, weeks, projects } = costBuckets([
      run({ createdAt: at(10, 30, 0), packCostUsd: 1, alphaCostUsd: 0.5 }),
      run({ createdAt: at(10, 30, 23), packCostUsd: 2 }),
      run({ createdAt: at(10, 17), packCostUsd: 4 }),
      run({ createdAt: at(10, 16), packCostUsd: 8, project: '/x/old' }),
    ], now)
    expect(days).toHaveLength(14)
    expect(days[13]).toMatchObject({ key: '2026-11-30', label: '30', hunts: 2, packs: 3, alpha: 0.5, total: 3.5 })
    expect(days[0]).toMatchObject({ key: '2026-11-17', hunts: 1, total: 4 })
    expect(days.reduce((s, d) => s + d.hunts, 0)).toBe(3)
    expect(weeks.reduce((s, d) => s + d.hunts, 0)).toBe(4)
    expect(projects.find(p => p.label === 'old')?.hunts).toBe(1)
  })
  it('weeks start on Monday', () => {
    const { weeks } = costBuckets([run({ createdAt: at(10, 29), packCostUsd: 1 }), run({ createdAt: at(10, 23), packCostUsd: 2 })], now)
    expect(weeks).toHaveLength(8)
    const w = weeks.find(b => b.label === '23 Nov')!
    expect(w.key).toBe('2026-11-23')
    expect(w.hunts).toBe(2)
    expect(weeks[7].label).toBe('30 Nov')
  })
  it('unrecorded alpha is marked, not guessed', () => {
    const { days } = costBuckets([run({ createdAt: at(10, 30), packCostUsd: 1.5, alphaCostUsd: null })], now)
    expect(days[13]).toMatchObject({ alpha: 0, unrecorded: 1, total: 1.5, packs: 1.5 })
  })
  it('folders with the same name stay apart', () => {
    const { projects } = costBuckets([
      run({ id: 'a', project: 'C:\\a\\app', createdAt: at(10, 29) }),
      run({ id: 'b', project: 'D:\\b\\app', createdAt: at(10, 29) }),
    ], now)
    expect(projects.map(p => p.label).sort()).toEqual(['a/app', 'b/app'])
  })
  it('projects sort by total and name null', () => {
    const { projects } = costBuckets([
      run({ project: null, packCostUsd: 5 }),
      run({ project: '/a/demo-shop', packCostUsd: 1, lastEventAt: at(10, 30) }),
      run({ project: 'C:\\a\\demo-shop', packCostUsd: 1 }),
    ], now)
    expect(projects.map(p => p.label)).toEqual(['no project', 'demo-shop'])
    expect(projects[1].hunts).toBe(2)
  })
})
