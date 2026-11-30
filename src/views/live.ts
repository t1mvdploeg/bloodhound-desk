import type { Pack, RunDetail } from '../types'
import { age, briefSection, button, clock, type Ctx, durationNode, fig, h, modelName, money, numberer, parseTime, pct, project, runHead, totalCost, trailSection } from './common'

type Stop = 'none' | 'asked' | 'late'

/** The desk asked the alpha to stop: `late` once the plugin has not picked it up for 90 s. */
export function stopState(d: RunDetail, now: number): Stop {
  const at = parseTime(d.stopAskedAt)
  if (d.summary.state !== 'live' || at == null) return 'none'
  return now - at <= 90000 ? 'asked' : 'late'
}

const NEED_WORD = { question: 'Waiting on you', howl: 'Silent', stuck: 'Stuck' }
const STATUS_WORD: Record<string, string> = {
  working: 'Working', review: 'Ready for review', approved: 'Approved', rejected: 'Rejected', waiting: 'Waiting',
  paused: 'Paused', pups: 'Pups working', handover: 'Handing over', planned: 'Planned',
}

export function stateWord(p: Pack): { text: string; hot: boolean } {
  if (p.needs) return { text: NEED_WORD[p.needs.kind] ?? 'Stuck', hot: true }
  return { text: STATUS_WORD[p.status] ?? p.status, hot: false }
}

const HINT = {
  stuck: () => 'The alpha keeps sending it back. Look at what it disagrees on.',
  howl: (p: Pack) => `No progress since ${clock(p.lastProgressAt) || 'the start'}${p.lastStep ? `; last step ${p.lastStep}` : ''}.`,
  question: (p: Pack) => `The pack waits for an answer, asked ${age(p.updatedAt)}.`,
}
const KIND_WORD = { question: 'Question', howl: 'Howl', stuck: 'Stuck' }

function needRow(d: RunDetail, p: Pack, ctx: Ctx): HTMLElement {
  const n = p.needs!
  const kind = n.kind in HINT ? n.kind : 'stuck'
  const t = parseTime(p.lastProgressAt)
  const line = kind === 'question' ? p.question ?? n.what
    : kind === 'howl' ? (t != null ? `Silent for ${Math.max(1, Math.round((Date.now() - t) / 60000))} minutes` : n.what)
    : `Stuck: ${n.what}`
  return h('div', 'ask',
    h('div', 'who', p.name),
    h('div', null, h('div', 'q', line), h('div', 'hint', h('b', null, KIND_WORD[kind]), ' · ', HINT[kind](p))),
    p.sessionId ? button('Attach', () => ctx.act(`Opened a terminal attached to ${p.name}.`, () => ctx.api.attachPack(d.summary.id, p.name)), 'btn') : null)
}

function packsTable(d: RunDetail): HTMLElement {
  const row = (p: Pack) => {
    const w = stateWord(p)
    return h('tr', null,
      h('td', null, h('span', 'id', p.name)),
      h('td', null, [p.kind, modelName(p.model)].filter(Boolean).join(' · ') || '—'),
      h('td', null, h('span', w.hot ? 'hot' : null, w.text)),
      h('td', 'r', String(p.pupsRunning)), h('td', 'r', pct(p.contextPct)), h('td', 'r', money(p.costUsd)))
  }
  const total = d.packs.reduce((x, p) => x + p.costUsd, 0)
  return h('table', null,
    h('thead', null, h('tr', null, h('th', null, 'Pack'), h('th', null, 'Job'), h('th', null, 'State'), h('th', 'r', 'Pups running'), h('th', 'r', 'Context'), h('th', 'r', 'Cost'))),
    h('tbody', null, d.packs.map(row)),
    h('tfoot', null, h('tr', null, h('td', { colspan: 5 }, `${d.packs.length} pack${d.packs.length === 1 ? '' : 's'}`), h('td', 'r', money(total)))))
}

const asked = new Set<string>()

/** A hunt that is going on now. Elements with `data-since` and `data-age` tick in place, `data-stop-at` shows after 90 s (see app.ts). */
export function liveView(d: RunDetail, ctx: Ctx): HTMLElement {
  const s = d.summary, a = d.alpha
  const sec = numberer()
  const needs = d.packs.filter(p => p.needs)
  const start = parseTime(s.createdAt) ?? parseTime(d.log[0]?.at)
  const stop = stopState(d, Date.now())
  const stopping = stop !== 'none' || asked.has(s.id) // the alpha empties the request within seconds: remember the click
  const at = parseTime(d.stopAskedAt)
  const running = d.packs.reduce((x, p) => x + p.pupsRunning, 0)
  const pups = d.packs.reduce((x, p) => x + p.pups, 0)
  const approved = d.packs.filter(p => p.status === 'approved').length

  const stopBtn = h('button', {
    class: 'btn', type: 'button', disabled: stopping,
    title: 'Ask the alpha to stop all packs and write what it has',
    onclick: async () => {
      if (!stopBtn.disabled && await ctx.confirm('Stop this hunt? The alpha ends it within 30 s and releases its packs.', 'Stop hunt')
        && await ctx.act('Stop asked. The alpha ends the hunt within 30 s.', () => ctx.api.requestStop(s.id))) { asked.add(s.id); stopBtn.disabled = true; stopBtn.replaceChildren('Stopping…') }
    },
  }, stopping ? null : h('span', 'sq'), stopping ? 'Stopping…' : 'Stop hunt')

  const head = runHead(d,
    [button('Open folder', () => ctx.act('Opened the hunt folder.', () => ctx.api.openFolder(s.id)), 'btn quiet'), stopBtn],
    [h('span', null, h('span', 'live', 'Live'), start ? ` since ${clock(new Date(start).toISOString())}` : ''),
      project(d), `${s.kind === 'unknown' ? '' : s.kind + ' '}hunt`,
      h('span', null, 'alpha heartbeat ', h('span', { 'data-age': a?.heartbeat ?? '' }, age(a?.heartbeat ?? null)), a?.paused ? ' · paused: usage limit' : '')])

  return h('div', 'wrap live',
    head,
    stop !== 'none' && at != null
      ? h('p', { class: 'notice', 'data-stop-at': String(at), hidden: stop === 'asked' }, "The alpha has not picked up the stop. Type /bloodhound-stop in the alpha's terminal.")
      : null,
    h('div', 'figs',
      fig(start ? h('span', { 'data-since': String(start) }, ...durationNode(Date.now() - start)) : '—', 'Elapsed'),
      fig(money(totalCost(s)), s.alphaCostUsd == null ? 'Packs only, alpha not recorded' : `Packs ${money(s.packCostUsd)} · alpha ${money(s.alphaCostUsd)}`),
      fig([String(running), h('span', 'u', ` of ${pups}`)], 'Pups running'),
      fig(pct(a?.contextPct ?? null), 'Alpha context'),
      fig([String(approved), h('span', 'u', ` of ${d.packs.length}`)], 'Packs approved')),
    needs.length
      ? h('section', null, h('h2', null, 'Needs you ', h('span', 'urgent', `${needs.length} waiting`)), needs.map(p => needRow(d, p, ctx)))
      : h('p', 'calm', 'Nothing waits on you. The alpha is on it.'),
    d.packs.length ? h('section', null, h('h2', null, 'Packs ', h('span', 'aside', `${approved} of ${d.packs.length} approved`)), packsTable(d)) : null,
    trailSection(sec, d, true),
    briefSection(sec, d),
    h('footer', null, h('span', null, d.folder), h('span', null, 'refreshes every 2 s')))
}
