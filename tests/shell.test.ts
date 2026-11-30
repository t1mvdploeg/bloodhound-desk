import { describe, expect, it } from 'vitest'
import { totalCost } from '../src/views/common'
import { filterRuns, type RunFilter } from '../src/views/sidebar'
import { latestUsage, meterTone, recentCost, usageLine } from '../src/views/topbar'
import type { RunSummary, Usage } from '../src/types'

const run = (o: Partial<RunSummary>): RunSummary => ({
  id: 'x', goal: '', createdAt: null, state: 'ended', kind: 'build', packs: 0, packCostUsd: 0, alphaCostUsd: null,
  project: null, usage: null, needsYou: 0, lastEventAt: null, ...o,
})
const live = run({ id: '20261130-0900-add-dark-mode-to-the-settings', goal: 'Add dark mode to the settings page', state: 'live', kind: 'mixed', project: '/demo/projects/demo-shop' })
const sniff = run({ id: '20261129-2105-sniff-test-of-the-whole', goal: 'Sniff test of the whole repo', state: 'stopped', kind: 'check', project: '/demo/projects/demo-shop' })
const utils = run({ id: '20261128-2234-add-a-small-text-utils-l', goal: 'Add a small text utils library', state: 'ended', kind: 'build', project: '/demo/projects/text-utils' })
const ANY: RunFilter = { q: '', kind: 'all', state: 'any', project: 'all' }
const usage = (at: string | null): Usage => ({ fiveHourPct: 1, weekPct: 1, at, fiveResetsAt: null, weekResetsAt: null })
const at = (hm: string) => `2026-11-30T${hm}:00`

describe('shell', () => {
  it('live hunts pass every filter', () => {
    expect(filterRuns([live, sniff], { q: 'zzz', kind: 'build', state: 'stopped', project: 'x' })).toEqual([live])
  })

  it('search matches goal and id, any case', () => {
    expect(filterRuns([sniff, utils], { ...ANY, q: 'DARK' })).toEqual([])
    expect(filterRuns([live, sniff, utils], { ...ANY, q: 'SMALL text' })).toEqual([live, utils])
    expect(filterRuns([sniff, utils], { ...ANY, q: '20261129-2105' })).toEqual([sniff])
    expect(filterRuns([run({ goal: 'Add dark mode to the shop' }), sniff], { ...ANY, q: 'DARK' })).toHaveLength(1)
  })

  it('kind, state and project filter', () => {
    const all = [sniff, utils]
    expect(filterRuns(all, { ...ANY, kind: 'check' })).toEqual([sniff])
    expect(filterRuns(all, { ...ANY, state: 'ended' })).toEqual([utils])
    expect(filterRuns(all, { ...ANY, project: '/demo/projects/demo-shop' })).toEqual([sniff])
    expect(filterRuns(all, ANY)).toEqual(all)
  })

  it('newest usage wins', () => {
    const runs = [run({ usage: usage('2026-11-29T21:29:03.611Z') }), run({ usage: null }), run({ usage: usage('2026-11-30T10:22:48.3356789Z') })]
    expect(latestUsage(runs)?.at).toBe('2026-11-30T10:22:48.3356789Z')
    expect(latestUsage([run({})])).toBeNull()
  })

  it('usage line', () => {
    const now = Date.parse(at('10:00'))
    expect(usageLine(41, at('12:00'), at('09:57'), now)).toEqual({ pct: 41, note: 'resets in 2h' })
    expect(usageLine(41, at('10:20'), at('09:57'), now)).toEqual({ pct: 41, note: 'resets in 20 min' })
    expect(usageLine(41, at('09:30'), at('09:00'), now)).toEqual({ pct: null, note: 'unknown since reset' })
    expect(usageLine(41, at('09:30'), at('09:45'), now)).toEqual({ pct: 41, note: '' })
    expect(usageLine(null, null, null, now)).toEqual({ pct: null, note: '' })
  })

  it('meter tone follows thresholds', () => {
    expect(meterTone(84, 85, 95)).toBe('ok')
    expect(meterTone(85, 85, 95)).toBe('near')
    expect(meterTone(95, 85, 95)).toBe('stop')
    expect(meterTone(null, 85, 95)).toBe('ok')
  })

  it('the costs tab counts today and the 13 local days before', () => {
    const now = new Date(2026, 10, 30, 10).getTime()
    const on = (d: number, h = 0) => new Date(2026, 10, d, h).toISOString()
    const runs = [run({ createdAt: on(17), packCostUsd: 1 }), run({ createdAt: on(16, 23), packCostUsd: 2 }), run({ lastEventAt: on(30, 9), packCostUsd: 0.5, alphaCostUsd: 0.25 }), run({ packCostUsd: 8 })]
    expect(recentCost(runs, now)).toBe(1.75)
  })

  it('totalCost adds a recorded alpha only', () => {
    expect(totalCost(run({ packCostUsd: 1, alphaCostUsd: null }))).toBe(1)
    expect(totalCost(run({ packCostUsd: 1, alphaCostUsd: 0.25 }))).toBe(1.25)
  })
})
