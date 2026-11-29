import { describe, expect, it } from 'vitest'
import { age, duration, lineTarget, lineText, modelName, money, parseTime } from '../src/views/common'

describe('format', () => {
  it('format money/duration/age', () => {
    expect(money(2.3841)).toBe('$2.38')
    expect(money(0)).toBe('$0.00')
    expect(money(NaN)).toBe('$0.00')
    expect(duration(23 * 60000 + 29000)).toBe('23m 29s')
    expect(duration(42000)).toBe('42s')
    expect(duration(65 * 60000)).toBe('1h 05m')
    const now = Date.parse('2026-11-30T10:00:00Z')
    expect(age('2026-11-30T09:57:00Z', now)).toBe('3 min ago')
    expect(age('2026-11-30T09:59:40Z', now)).toBe('just now')
    expect(age('2026-11-30T07:00:00Z', now)).toBe('3 h ago')
    expect(age('2026-11-29T09:00:00Z', now)).toBe('yesterday')
    expect(age(null, now)).toBe('—')
    expect(age('-', now)).toBe('—')
  })

  it('parses 7-digit fractions', () => {
    expect(parseTime('2026-11-29T21:05:48.0567893Z')).toBe(Date.parse('2026-11-29T21:05:48.056Z'))
    expect(parseTime('not a time')).toBeNull()
  })

  it('names models', () => {
    expect(modelName('sonnet')).toBe('Sonnet')
    expect(modelName('claude-opus-5-5')).toBe('Opus 5.5')
    expect(modelName(null)).toBe('')
  })

  it('places log lines on lanes', () => {
    const packs = ['bugs', 'order-total']
    expect(lineTarget({ at: '', who: 'alpha', text: 'verdict bugs: approved (round 1)' }, packs)).toEqual({ lane: 'bugs', kind: 'ok' })
    expect(lineTarget({ at: '', who: 'alpha', text: 'verdict order-total: rejected (round 1)' }, packs)).toEqual({ lane: 'order-total', kind: 'bad' })
    expect(lineTarget({ at: '', who: 'bugs', text: 'bugs asked the alpha' }, packs)).toEqual({ lane: 'bugs', kind: 'ask' })
    expect(lineTarget({ at: '', who: 'bugs', text: 'pack bugs registered (check)' }, packs)).toEqual({ lane: 'bugs', kind: 'start' })
    expect(lineTarget({ at: '', who: 'run', text: 'run stopped' }, packs)).toEqual({ lane: 'alpha', kind: 'go' })
    expect(lineText({ at: '', who: 'bugs', text: 'pack bugs registered (check)' })).toBe('registered (check)')
    expect(lineText({ at: '', who: 'bugs', text: 'signed off' })).toBe('signed off')
  })
})
