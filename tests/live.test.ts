import { describe, expect, it } from 'vitest'
import { stateWord, stopState } from '../src/views/live'
import type { Pack, RunDetail } from '../src/types'

const NOW = Date.parse('2026-11-30T10:00:00Z')
const det = (state: string, stopAskedAt: string | null) => ({ summary: { state }, stopAskedAt }) as unknown as RunDetail
const pack = (o: Partial<Pack>) => ({ status: 'working', needs: null, ...o }) as Pack

describe('live view', () => {
  it('stop state times 90 s', () => {
    expect(stopState(det('live', new Date(NOW - 10000).toISOString()), NOW)).toBe('asked')
    expect(stopState(det('live', new Date(NOW - 91000).toISOString()), NOW)).toBe('late')
    expect(stopState(det('ended', new Date(NOW - 10000).toISOString()), NOW)).toBe('none')
    expect(stopState(det('live', null), NOW)).toBe('none')
  })
  it('state words', () => {
    expect(stateWord(pack({ needs: { kind: 'question', what: 'x' } }))).toEqual({ text: 'Waiting on you', hot: true })
    expect(stateWord(pack({ needs: { kind: 'howl', what: 'x' } }))).toEqual({ text: 'Silent', hot: true })
    expect(stateWord(pack({ needs: { kind: 'stuck', what: 'x' } }))).toEqual({ text: 'Stuck', hot: true })
    expect(stateWord(pack({ status: 'review' }))).toEqual({ text: 'Ready for review', hot: false })
    expect(stateWord(pack({ status: 'sleeping' }))).toEqual({ text: 'sleeping', hot: false })
  })
})

describe('kennel text', () => {
  it('maxPups is per pack', async () => {
    const { KENNEL_TEXT } = await import('../src/views/kennel')
    expect(KENNEL_TEXT.maxPups).toMatch(/one pack/)
  })
})
