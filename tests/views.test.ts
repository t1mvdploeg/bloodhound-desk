import { describe, expect, it } from 'vitest'
import { isSkipKey } from '../src/intro'
import { detailKey, MAX_LOG_LINES, projectRoot, span, visibleLog } from '../src/views/common'
import { cleanGoal, previewCommand } from '../src/views/newrun'
import type { RunDetail } from '../src/types'

const BS = String.fromCharCode(92)
const detail = (log: { at: string; who: string | null; text: string }[], heartbeat = '2026-11-30T09:00:00Z') =>
  ({ summary: { createdAt: '2026-11-30T09:00:00Z', lastEventAt: null, state: 'ended' }, alpha: { heartbeat, contextPct: 5 }, packs: [], log }) as unknown as RunDetail

describe('views', () => {
  it('detailKey ignores the heartbeat only', () => {
    expect(detailKey(detail([], 'a'))).toBe(detailKey(detail([], 'b')))
    expect(detailKey(detail([{ at: 'x', who: null, text: 't' }]))).not.toBe(detailKey(detail([])))
  })

  it('span survives a huge log', () => {
    const log = Array.from({ length: 300000 }, (_, i) => ({ at: new Date(Date.parse('2026-11-30T09:00:00Z') + i * 1000).toISOString(), who: null, text: 'x' }))
    expect(span(detail(log))![1] - span(detail(log))![0]).toBe(299999000)
  })

  it('only the last 500 log lines are drawn', () => {
    const log = Array.from({ length: 800 }, (_, i) => ({ at: '2026-11-30T09:00:00Z', who: null, text: `line ${i}` }))
    const v = visibleLog(log)
    expect(v).toHaveLength(MAX_LOG_LINES)
    expect(v[v.length - 1].text).toBe('line 799')
    expect(v[0].text).toBe('line 300')
  })

  it('preview matches what Rust runs', () => {
    expect(previewCommand('sniff', "it's", true)).toBe("claude '/bloodhound:sniff it'\\''s'")
    expect(previewCommand('sniff', "it's", false)).toBe("claude '/bloodhound:sniff it''s'")
    expect(previewCommand('alpha', 'Add dark mode', false)).toBe("claude '/bloodhound:alpha Add dark mode'")
    expect(previewCommand('alpha', '', false)).toBe("claude '/bloodhound:alpha \u2026'")
    expect(previewCommand('fetch', 'what\'s "new"\nin \u2018x\u2019 \\', false)).toBe("claude '/bloodhound:fetch what''s \u201Dnew\u201D in ''x'''")
    expect(cleanGoal('a "b" ' + BS)).toBe('a ' + String.fromCharCode(0x201D) + 'b' + String.fromCharCode(0x201D))
  })

  it('projectRoot drops the worktree suffix', () => {
    expect(projectRoot(['C:', 'w', 'app', '.claude', 'worktrees', 'x'].join(BS))).toBe(['C:', 'w', 'app'].join(BS))
    expect(projectRoot('/w/app')).toBe('/w/app')
  })

  it('any key skips the intro, a lone modifier does not', () => {
    const k = (key: string, o = {}) => isSkipKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...o })
    expect(k('a')).toBe(true)
    expect(k('Enter')).toBe(true)
    expect(k('ArrowDown')).toBe(true)
    expect(k('Shift')).toBe(false)
    expect(k('Control')).toBe(false)
    expect(k('r', { ctrlKey: true })).toBe(false)
  })
})
