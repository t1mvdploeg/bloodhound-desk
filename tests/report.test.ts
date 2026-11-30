import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { exportDocument } from '../src/views/export'
import { doNext, outcome } from '../src/views/report'
import type { RunDetail } from '../src/types'

const fixture = (p: string) => readFileSync(new URL(`../fixtures/${p}`, import.meta.url), 'utf8')
const detail = (x: Partial<RunDetail>, packs: { approved: boolean | null }[] = [], state = 'ended') =>
  ({
    summary: { state }, overview: null, report: null, followup: null, log: [],
    packs: packs.map((p, i) => ({ name: `p${i}`, verdict: p.approved == null ? null : { approved: p.approved }, findings: null })),
    ...x,
  }) as unknown as RunDetail

describe('report', () => {
  it('overview gives the outcome', () => {
    const o = outcome(detail({ overview: fixture('projects/demo-shop/docs/release/sniff-probe/overview.md') }))
    expect(o.word).toBe('Not ready')
    expect(o.why.startsWith('the test suite fails')).toBe(true)
    expect(o.tone).toBe('bad')
    expect(o.parts).toHaveLength(5)
    expect(o.parts[3].status).toBe('not checked')
    expect(o.parts[3].name).toBe('Checks: node scripts/leak-check.mjs')
    expect(o.parts[4]).toEqual({ name: 'Oplevercheck', status: 'not part of this run', note: '(declined at intake)' })
  })

  it('report Result is the fallback', () => {
    const report = '# Report\n\nIntro.\n\n## Result\n\nNot ready. Overview: x.md.\n\n| Part | Status |\n|---|---|\n| Code angle `bugs` | red (4 confirmed) |\n\n## Later\n\n| Other `x` | green |'
    const o = outcome(detail({ report }))
    expect(o.word).toBe('Not ready')
    expect(o.parts).toEqual([{ name: 'Code angle bugs', status: 'red', note: '(4 confirmed)' }])
  })

  it('bullets name parts too, and an empty why takes the next line', () => {
    const o = outcome(detail({ overview: 'Ready\n\nAll [parts](a.md) are green.\n\n- Checks: `node --test`: green, 18 pass\n- Flow `x`: not applicable' }))
    expect(o).toMatchObject({ word: 'Ready', tone: 'ok', why: 'All parts are green.' })
    expect(o.parts).toEqual([
      { name: 'Checks: node --test', status: 'green', note: '18 pass' },
      { name: 'Flow x', status: 'not applicable', note: '' },
    ])
  })

  it('other hunts count approvals', () => {
    const o = outcome(detail({}, [{ approved: true }, { approved: true }, { approved: false }]))
    expect(o.word).toBe('2 of 3 approved')
    expect(o.tone).toBe('plain')
    expect(o.parts).toEqual([])
    // the word already counts approvals: the why names only the rest
    expect(o.why).toBe('Rejected by the alpha: p2.')
    expect(outcome(detail({}, [{ approved: true }, { approved: null }])).why).toBe('No verdict: p1.')
    expect(outcome(detail({}, [{ approved: true }])).why).toBe('')
    expect(outcome(detail({}, [], 'stopped')).word).toBe('Stopped')
    expect(outcome(detail({}, [], 'ended')).word).toBe('Ended without stop')
  })

  it('do next reads the follow-up prompt', () => {
    const n = doNext(fixture('runs/20261129-2105-sniff-test-of-the-whole/followup.md'))
    expect(n.prompt!.startsWith('A sniff test of this repo')).toBe(true)
    expect(n.items).toHaveLength(4)
    expect(n.items[0].startsWith('three confirmed faults')).toBe(true)
    expect(doNext(null)).toEqual({ items: [], prompt: null })
    expect(doNext('  ')).toEqual({ items: [], prompt: null })
    expect(doNext('# Title\n\nDo this:\n1. one\n  - nested\n* two').items).toEqual(['one', 'two'])
  })

  it('export is one page without scripts', () => {
    const html = exportDocument('<x>', '<p>a</p>', '@font-face{font-family:x;src:url(a.woff2)} p{color:red}')
    expect(html).toContain('<title>&lt;x&gt;</title>')
    expect(html).toContain('p{color:red}')
    expect(html).not.toContain('@font-face')
    expect(html).not.toContain('<script')
    expect(html.startsWith('<!doctype html><html lang="en">')).toBe(true)
  })
})
