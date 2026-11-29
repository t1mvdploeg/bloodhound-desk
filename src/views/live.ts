import type { Need, Pack, RunDetail } from '../types'
import { age, button, clock, type Ctx, durationNode, h, meter, money, parseTime, stat, tag } from './common'
import { briefSection, mast, models, numberer, packsSection, trailSection } from './report'

const NEED: Record<Need['kind'], { word: string; tone: 'bad' | 'warn'; hint: (p: Pack) => string }> = {
  stuck: { word: 'stuck', tone: 'bad', hint: () => 'The alpha keeps sending it back. Look at what it disagrees on.' },
  howl: { word: 'howl', tone: 'bad', hint: (p) => `No progress since ${clock(p.lastProgressAt) || 'the start'}${p.lastStep ? `; last step ${p.lastStep}` : ''}.` },
  question: { word: 'question', tone: 'warn', hint: (p) => `The pack waits for an answer, asked ${age(p.updatedAt)}.` },
}

function needRow(d: RunDetail, p: Pack, ctx: Ctx): HTMLElement {
  const n = NEED[p.needs!.kind] ?? NEED.stuck
  return h('div', `need ${n.tone}`,
    h('div', 'nk', tag(n.word, n.tone), h('code', null, p.name)),
    h('div', 'nw', h('div', 'what', p.needs!.what), h('div', 'hint', n.hint(p))),
    p.sessionId ? button('Attach', () => ctx.act(`Opened a terminal attached to ${p.name}.`, () => ctx.api.attachPack(d.summary.id, p.name)), 'btn sm') : null)
}

/** A run that is going on now. Elements with `data-since` tick in place (see app.ts). */
export function liveView(d: RunDetail, ctx: Ctx): HTMLElement {
  const s = d.summary
  const sec = numberer()
  const a = d.alpha
  const needs = d.packs.filter(p => p.needs)
  const start = parseTime(s.createdAt) ?? parseTime(d.log[0]?.at)
  const resets = parseTime(a?.resetsAt ?? null)
  const resetIn = resets && resets > Date.now() ? `resets in ${Math.round((resets - Date.now()) / 3600000 * 10) / 10} h` : undefined
  const pupsRunning = d.packs.reduce((x, p) => x + p.pupsRunning, 0)
  return h('div', 'wrap live',
    mast(d, ctx, [h('span', 'livetag', h('i'), 'live')]),
    h('h1', 'goal', s.goal),
    h('p', 'pulse',
      a?.paused ? tag('paused', 'warn') : null,
      h('span', null, 'alpha heartbeat ', h('b', { 'data-age': a?.heartbeat ?? '' }, age(a?.heartbeat ?? null))),
      h('span', null, `${d.packs.length} pack${d.packs.length === 1 ? '' : 's'}`, pupsRunning ? ` · ${pupsRunning} pup${pupsRunning === 1 ? '' : 's'} running` : '')),
    h('div', 'stats',
      stat(start ? h('span', { 'data-since': String(start) }, ...durationNode(Date.now() - start)) : '—', 'elapsed'),
      stat(money(s.packCostUsd), `pack cost${models(d) ? ' · ' + models(d) : ''}`),
      meter('alpha context', a?.contextPct ?? null),
      meter('5-hour usage', a?.fiveHourPct ?? null, resetIn),
      meter('week usage', a?.weekPct ?? null)),
    needs.length
      ? sec('Needs you', `${needs.length} waiting`, h('div', 'needs', needs.map(p => needRow(d, p, ctx))))
      : h('p', 'calm', 'Nothing waits on you. The alpha is on it.'),
    packsSection(sec, d, ctx, true),
    trailSection(sec, d, true),
    briefSection(sec, d),
    h('footer', null, h('span', null, d.folder), h('span', null, 'refreshes every 2 s')),
  )
}
