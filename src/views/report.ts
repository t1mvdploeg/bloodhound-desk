import { renderMarkdown } from '../md'
import type { Finding, Pack, RunDetail } from '../types'
import {
  button, clock, type Ctx, durationNode, h, logList, longDate, modelName, money, packCard, projectRoot, section, severityCounts, span, stat, statusTone,
  tag, timeline,
} from './common'

/** Numbers the sections that are actually shown: 01, 02, … */
export function numberer() {
  let n = 0
  return (title: string, aside: string | null, ...body: (Node | null)[]) => section(String(++n).padStart(2, '0'), title, aside, ...body)
}

/** The project folder name, from the first pack's cwd without a worktree suffix. */
export function project(d: RunDetail): string | null {
  const cwd = d.packs.find(p => p.cwd)?.cwd
  return cwd ? projectRoot(cwd).split(/[\\/]/).filter(Boolean).pop() ?? null : null
}

export function models(d: RunDetail): string {
  return [...new Set(d.packs.map(p => modelName(p.model)).filter(Boolean))].join(', ')
}

export function mast(d: RunDetail, ctx: Ctx, extra: (Node | null)[] = []): HTMLElement {
  const s = d.summary
  const sp = span(d)
  const branch = [...new Set(d.packs.map(p => p.branch).filter(Boolean))]
  const meta = [
    longDate(s.createdAt ?? s.lastEventAt),
    sp ? `${clock(new Date(sp[0]).toISOString())}–${s.state === 'live' ? 'now' : clock(new Date(sp[1]).toISOString())}` : '',
    project(d), branch.length === 1 ? branch[0] : '',
  ].filter(Boolean).join(' · ')
  return h('header', 'mast',
    h('div', 'id',
      h('div', 'kind', ...extra, h('span', `k ${s.kind}`, s.kind === 'unknown' ? 'run' : s.kind), h('span', 'rid', s.id)),
      meta ? h('div', 'kind', meta) : null),
    h('div', 'acts',
      s.state !== 'live' && d.alpha?.sessionId ? button('Resume alpha', () => ctx.act('Opened a terminal with the alpha.', () => ctx.api.resumeAlpha(s.id))) : null,
      button('Open folder', () => ctx.act('Opened the run folder.', () => ctx.api.openFolder(s.id)), 'btn ghost')),
  )
}

export function packsSection(sec: ReturnType<typeof numberer>, d: RunDetail, ctx: Ctx, live: boolean): HTMLElement | null {
  if (!d.packs.length) return null
  const approved = d.packs.filter(p => p.verdict?.approved || p.status === 'approved').length
  const aside = `${approved === d.packs.length ? 'all approved' : `${approved} of ${d.packs.length} approved`} · ${money(d.summary.packCostUsd)}`
  return sec('Packs', aside, h('div', 'packs', d.packs.map(p =>
    packCard(p, d.summary.packCostUsd, { verdictFirst: !live, onAttach: p.sessionId ? () => ctx.act(`Opened a terminal attached to ${p.name}.`, () => ctx.api.attachPack(d.summary.id, p.name)) : undefined }))))
}

export function trailSection(sec: ReturnType<typeof numberer>, d: RunDetail, live: boolean): HTMLElement | null {
  if (!d.log.length) return null
  const sp = span(d)
  const tl = timeline(d)
  const log = h('details', { 'data-key': 'log', open: live ? true : null },
    h('summary', null, `log.md · ${d.log.length} line${d.log.length === 1 ? '' : 's'}${live ? ' · newest first' : ''}`),
    logList(d.log, live))
  return sec(live ? 'Trail so far' : 'Timeline', sp ? `${clock(new Date(sp[0]).toISOString())} – ${live ? 'now' : clock(new Date(sp[1]).toISOString())}` : null, tl, log)
}

export function briefSection(sec: ReturnType<typeof numberer>, d: RunDetail): HTMLElement | null {
  if (!d.mandate && !d.decisions.length && !d.criteria.length) return null
  const box = (title: string, items: string[], cls = '') => items.length ? h('div', `box ${cls}`, h('h3', null, title), h('ol', null, items.map(i => h('li', null, i)))) : null
  return sec('Brief', 'set at intake',
    d.mandate ? h('p', 'asked', h('b', null, 'Mandate'), d.mandate) : null,
    d.decisions.length || d.criteria.length ? h('div', 'two', box('Decisions', d.decisions), box('Done when', d.criteria)) : null)
}

function findingRow(f: Finding): HTMLElement {
  const dl = h('dl')
  const row = (k: string, v: Node | string | null) => { if (v) dl.append(h('dt', null, k), h('dd', null, v)) }
  row('where', f.where ? h('code', null, f.where) : null)
  row('repro', f.scenario)
  row('evidence', f.evidence)
  const conf = f.confirmed == null ? null : h('span', 'conf', tag(f.confirmed ? 'confirmed' : 'refuted', f.confirmed ? 'ok' : 'dim'), f.confirmNote ? ' ' + f.confirmNote : '')
  row('check', conf ?? f.confirmNote)
  const sev = (f.severity ?? '').toLowerCase()
  return h('article', { class: `f${f.confirmed === false ? ' refuted' : ''}` },
    h('span', 'fid', f.id), h('div', 't', f.title),
    f.severity ? h('span', `sev ${['critical', 'high', 'medium', 'low'].includes(sev) ? sev : 'other'}`, f.severity) : h('span'),
    dl.childNodes.length ? dl : null)
}

function findingsSection(sec: ReturnType<typeof numberer>, d: RunDetail): HTMLElement | null {
  const packs = d.packs.filter(p => p.findings?.items.length)
  if (!packs.length) return null
  const all = packs.flatMap(p => p.findings!.items)
  const confirmed = all.filter(f => f.confirmed === true).length
  const refuted = all.filter(f => f.confirmed === false).length
  return sec('Findings', `${confirmed} confirmed · ${refuted} refuted`, h('div', 'flist', packs.flatMap(p => [
    h('div', 'fgroup', h('b', null, p.name), p.findings!.scope ? h('span', null, p.findings!.scope) : null),
    ...p.findings!.items.map(findingRow),
  ])))
}

function screensSection(sec: ReturnType<typeof numberer>, d: RunDetail, ctx: Ctx): HTMLElement | null {
  const packs = d.packs.filter(p => p.screens.length)
  if (!packs.length) return null
  const shots = packs.flatMap(p => p.screens.map(path => {
    const name = path.split(/[\\/]/).pop() ?? path
    const img = h('img', { alt: `Screen ${name} from ${p.name}` })
    ctx.image(d.summary.id, p.name, path).then(url => { if (url.startsWith('data:image/')) img.src = url }, () => img.replaceWith(h('span', 'noimg', 'could not read this image')))
    const btn = h('button', { class: 'shot', type: 'button', 'aria-label': `Show the whole screen ${name}`, 'aria-expanded': 'false' }, img)
    const fig = h('figure', null, btn, h('figcaption', null, h('b', null, p.name), name))
    btn.addEventListener('click', () => { const on = fig.classList.toggle('full'); btn.setAttribute('aria-expanded', String(on)) })
    return fig
  }))
  return sec('Screens', packs.map(p => p.name).join(' · '), h('div', 'screens', shots), h('div', 'hint', 'click a screen to see all of it'))
}

function partsSection(sec: ReturnType<typeof numberer>, d: RunDetail): HTMLElement | null {
  if (!d.packs.length) return null
  const why = (p: Pack) => severityCounts(p) || (p.verdict ? (p.verdict.approved ? `approved${p.verdict.round ? `, round ${p.verdict.round}` : ''}` : 'rejected') : p.status)
  const tone = (p: Pack) => p.findings?.items.some(f => f.confirmed !== false && /^(critical|high|medium)$/i.test(f.severity ?? '')) ? 'bad' : statusTone(p.verdict ? (p.verdict.approved ? 'approved' : 'rejected') : p.status)
  const red = d.packs.filter(p => tone(p) === 'bad').length
  return sec('Parts', red ? `${red} with open faults` : null, h('div', 'parts', d.packs.map(p =>
    h('div', 'part', h('span', { class: `st ${tone(p)}`, title: tone(p) === 'bad' ? 'open faults' : p.status }),
      h('div', 'what', h('code', null, p.name), p.kind ? h('span', 'pk', p.kind) : null),
      h('div', 'why', why(p))))))
}

function summaryLine(d: RunDetail): string {
  const n = d.packs.length
  if (!n) return 'No packs ran in this run.'
  const ok = d.packs.filter(p => p.verdict?.approved).length
  const rejected = d.packs.filter(p => p.verdict && !p.verdict.approved).map(p => p.name)
  const parts = [ok === n ? `All ${n} pack${n === 1 ? '' : 's'} approved by the alpha.` : `${ok} of ${n} packs approved by the alpha${rejected.length ? `; ${rejected.join(', ')} rejected` : ''}.`]
  const all = d.packs.flatMap(p => p.findings?.items ?? [])
  if (all.length) {
    const c = all.filter(f => f.confirmed).length
    const serious = all.filter(f => f.confirmed !== false && /^(critical|high)$/i.test(f.severity ?? '')).length
    parts.push(`${all.length} finding${all.length === 1 ? '' : 's'}, ${c === all.length ? 'all' : c} confirmed${serious ? `, ${serious} high or worse` : ''}.`)
  }
  return parts.join(' ')
}

/** An ended or stopped run, as in mockup 2A. */
export function reportView(d: RunDetail, ctx: Ctx): HTMLElement {
  const s = d.summary
  const sec = numberer()
  const sp = span(d)
  const pups = d.packs.reduce((a, p) => a + p.pups, 0)
  const findings = d.packs.flatMap(p => p.findings?.items ?? [])
  const rejections = d.packs.reduce((a, p) => a + p.rejections, 0)
  const stopped = s.state === 'stopped'
  return h('div', 'wrap',
    mast(d, ctx),
    h('div', `verdict ${stopped ? 'stopped' : 'ended'}`, h('h1', null, stopped ? 'Stopped' : 'Ended without stop'), h('p', null, summaryLine(d))),
    h('p', 'asked', h('b', null, 'Asked'), s.goal),
    h('div', 'stats',
      stat(sp ? durationNode(sp[1] - sp[0]) : '—', 'duration'),
      stat(money(s.packCostUsd), `pack cost${models(d) ? ' · ' + models(d) : ''}`),
      stat([String(d.packs.length), h('small', null, ' / '), String(pups)], 'packs / pups'),
      stat(String(findings.length), findings.length ? `findings, ${findings.every(f => f.confirmed) ? 'all' : findings.filter(f => f.confirmed).length} confirmed` : 'findings',findings.some(f => f.confirmed !== false && /^(critical|high)$/i.test(f.severity ?? '')) ? 'bad' : ''),
      stat(String(rejections), 'rejections by the alpha')),
    partsSection(sec, d),
    findingsSection(sec, d),
    screensSection(sec, d, ctx),
    trailSection(sec, d, false),
    packsSection(sec, d, ctx, false),
    d.report ? sec('The alpha\'s report', 'report.md', h('div', 'md panel', renderMarkdown(d.report)),
      d.followup ? h('details', { 'data-key': 'followup' }, h('summary', null, 'followup.md · prompt for the next session'), h('div', 'md inner', renderMarkdown(d.followup))) : null) : null,
    briefSection(sec, d),
    h('footer', null, h('span', null, d.folder), h('span', null, d.alpha?.sessionId ? `alpha ${d.alpha.sessionId.slice(0, 8)}` : '')),
  )
}
