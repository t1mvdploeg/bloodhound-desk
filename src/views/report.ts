import { parseInline, renderMarkdown } from '../md'
import type { Finding, RunDetail } from '../types'
import {
  briefSection, button, clock, type Ctx, duration, h, type Kid, logList, models, money, numberer, span, timeline, totalCost,
} from './common'
import { exportReport } from './export'

type Part = { name: string; status: string; note: string }
export type Outcome = { word: string; why: string; tone: 'bad' | 'warn' | 'ok' | 'plain'; parts: Part[] }

const VERDICT = /^(Not ready|Not fully checked|Ready)\b[\s:.—-]*(.*)$/
const STATUS = '(green|red|not checked|not applicable|not part of this run)'
const ROW = new RegExp(`^\\s*\\|\\s*([^|]+?)\\s*\\|\\s*${STATUS}\\b([^|]*)\\|`, 'i')
const BULLET = new RegExp(`^\\s*[-*]\\s+(.+?):\\s+${STATUS}\\b(.*)$`, 'i')
const noLinks = (s: string) => s.replace(/\[([^\]]+)\]\([^)\s]*\)/g, '$1')
const isBlock = (l: string) => /^\s*(#|\||[-*+]\s|\d+[.)]\s)/.test(l)

/** Where a sniff verdict lives: overview.md, else the `## Result` part of report.md (up to the next heading). */
function verdictLines(d: RunDetail): string[] | null {
  if (d.overview) return d.overview.split(/\r?\n/)
  const lines = d.report?.split(/\r?\n/) ?? []
  const i = lines.findIndex(l => /^##\s+Result\s*$/.test(l.trim()))
  if (i < 0) return null
  const rest = lines.slice(i + 1)
  const end = rest.findIndex(l => /^#{1,2}\s/.test(l))
  return end < 0 ? rest : rest.slice(0, end)
}

function summaryLine(d: RunDetail): string {
  const n = d.packs.length
  if (!n) return 'No packs ran in this hunt.'
  // the outcome word already says `<ok> of <n> approved`: name only the packs that were not
  const rejected = d.packs.filter(p => p.verdict && !p.verdict.approved).map(p => p.name)
  const open = d.packs.filter(p => !p.verdict).map(p => p.name)
  const parts: string[] = []
  if (rejected.length) parts.push(`Rejected by the alpha: ${rejected.join(', ')}.`)
  if (open.length) parts.push(`No verdict: ${open.join(', ')}.`)
  const all = d.packs.flatMap(p => p.findings?.items ?? [])
  if (all.length) {
    const c = all.filter(f => f.confirmed).length
    const serious = all.filter(f => f.confirmed !== false && /^(critical|high)$/i.test(f.severity ?? '')).length
    parts.push(`${all.length} finding${all.length === 1 ? '' : 's'}, ${c === all.length ? 'all' : c} confirmed${serious ? `, ${serious} high or worse` : ''}.`)
  }
  return parts.join(' ')
}

/** The answer first: a sniff hunt's verdict (Not ready, Not fully checked, Ready) with its parts, else how many packs the alpha approved. */
export function outcome(d: RunDetail): Outcome {
  const lines = verdictLines(d)
  const at = lines?.findIndex(l => VERDICT.test(l.trim())) ?? -1
  if (lines && at >= 0) {
    const [, word, rest] = lines[at].trim().match(VERDICT)!
    const why = noLinks(rest.trim() || lines.slice(at + 1).find(l => l.trim() && !isBlock(l))?.trim() || '')
    const parts: Part[] = []
    for (const l of lines) {
      const m = l.match(ROW) ?? l.match(BULLET)
      if (m) parts.push({ name: m[1].replace(/`/g, '').trim(), status: m[2].toLowerCase(), note: m[3].trim().replace(/^[,:;.—-]+\s*/, '') })
    }
    return { word, why, tone: word === 'Ready' ? 'ok' : word === 'Not ready' ? 'bad' : 'warn', parts }
  }
  const n = d.packs.length
  const word = n ? `${d.packs.filter(p => p.verdict?.approved).length} of ${n} approved` : d.summary.state === 'stopped' ? 'Stopped' : 'Ended without stop'
  return { word, why: summaryLine(d), tone: 'plain', parts: [] }
}

/** followup.md as steps: the prompt (after a `---` line, or without the `# ` title) and its top-level bullets. */
export function doNext(followup: string | null): { items: string[]; prompt: string | null } {
  const text = followup?.replace(/\r\n?/g, '\n').trim()
  if (!text) return { items: [], prompt: null }
  const lines = text.split('\n')
  const rule = lines.findIndex(l => l.trim() === '---')
  const prompt = (rule >= 0 ? lines.slice(rule + 1).join('\n') : text.replace(/^# .*\n?/, '')).trim()
  if (!prompt) return { items: [], prompt: null }
  const items = prompt.split('\n').map(l => l.match(/^(?:[-*]|\d+\.)\s+(.*)$/)?.[1]?.replace(/;$/, '')).filter((x): x is string => !!x)
  return { items: items.slice(0, 8), prompt }
}

/** Markdown inline marks (code, bold, italic) as nodes; links keep only their text. */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const inline = (s: string): Kid[] => parseInline(s).map(x => x.t === 'text' ? x.v : h(x.t === 'code' ? 'code' : x.t === 'b' ? 'b' : 'i', null, x.v))

const KIND: Record<string, string> = { build: 'Build', check: 'Check', research: 'Research', mixed: 'Mixed' }
const SEV = ['critical', 'high', 'medium', 'low']
const rank = (f: Finding) => { const i = SEV.indexOf((f.severity ?? '').toLowerCase()); return i < 0 ? SEV.length : i }
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const partTone = (status: string) => status === 'red' ? 'bad' : status === 'green' ? 'ok' : status === 'not checked' ? 'skip' : 'off'

function outcomeBlock(d: RunDetail, o: Outcome): HTMLElement {
  const s = d.summary
  const sp = span(d)
  const sniff = o.tone !== 'plain'
  const n = d.packs.length
  const ok = d.packs.filter(p => p.verdict?.approved).length
  const pups = d.packs.reduce((a, p) => a + p.pups, 0)
  const found = d.packs.flatMap(p => p.findings?.items ?? [])
  const confirmed = found.filter(f => f.confirmed).length
  const b = (x: string) => h('b', 'num', x)
  const facts: (Kid | Kid[])[] = [
    sp ? [b(duration(sp[1] - sp[0]))] : null,
    [b(money(totalCost(s))), ' ', s.alphaCostUsd == null ? `(packs ${money(s.packCostUsd)}, alpha not recorded)` : `(packs ${money(s.packCostUsd)} + alpha ${money(s.alphaCostUsd)})`],
    models(d) || null,
    n ? [b(String(n)), n === 1 ? ' pack · ' : ' packs · ', b(String(pups)), pups === 1 ? ' pup' : ' pups'] : null,
    found.length ? [b(String(found.length)), ` finding${found.length === 1 ? '' : 's'}, ${confirmed === found.length ? 'all' : confirmed} confirmed`] : null,
  ]
  const trust = 'Approved means the alpha accepted the packs\' checking, not that the code is right.'
  const counts = ['red', 'not checked'].map(st => [st, o.parts.filter(p => p.status === st).length] as const).filter(([, c]) => c).map(([st, c]) => `${c} ${st}`)
  return h('div', `outcome${o.parts.length ? '' : ' solo'}`,
    h('div', 'oc',
      h('div', 'eyebrow', `${sniff ? 'Release check' : KIND[s.kind] ?? 'Hunt'} · ${s.state === 'stopped' ? 'stopped' : 'ended'}${sp ? ' ' + clock(new Date(sp[1]).toISOString()) : ''}`),
      h('h1', `verdict ${o.tone}`, o.word),
      o.why ? h('p', 'why', inline(cap(o.why))) : null,
      // a non-sniff word already is the count, so only the caveat is left
      n ? h('p', 'trust', sniff ? `${ok} of ${n} approved. ${trust}` : trust) : null),
    o.parts.length ? h('div', 'checked',
      h('div', 'eyebrow', 'What was checked', h('span', null, counts.join(' · ') || 'all green')),
      o.parts.map(p => h('div', `part ${partTone(p.status)}`,
        h('i', { class: `mk ${partTone(p.status)}`, 'aria-hidden': 'true' }),
        h('div', 'n', p.name),
        h('div', 'r', h('b', null, p.status), p.note ? ' · ' + p.note.replace(/^\((.*)\)$/, '$1') : '')))) : null,
    h('div', 'facts', facts.filter(Boolean).map(f => h('span', null, f))))
}

function findingRow(f: Finding, pack: string): HTMLElement {
  const mark = f.confirmed === true ? ['ok', '✓ confirmed'] : f.confirmed === false ? ['no', '✕ refuted'] : ['open', '○ unconfirmed']
  const dl = h('dl')
  const row = (k: string, v: string | null) => { if (v) dl.append(h('dt', null, k), h('dd', null, v)) }
  row('repro', f.scenario)
  row('evidence', f.evidence)
  row('check', f.confirmNote)
  const sev = (f.severity ?? '').toLowerCase()
  return h('article', `finding${f.confirmed === false ? ' refuted' : ''}`,
    h('div', `sev ${SEV.includes(sev) ? sev : 'other'}`, f.severity ?? '—'),
    h('div', 'fb',
      h('div', 'fh', h('div', 't', inline(f.title)), h('span', `mark ${mark[0]}`, mark[1])),
      h('div', 'fm', h('code', 'fid', f.id), h('span', null, pack), f.where ? h('code', null, f.where) : null),
      dl.childNodes.length ? dl : null))
}

/** An ended or stopped hunt: 1A's content and order in the 2A look. `forExport` drops the buttons, opens every block and shows screens as plain images. */
export function reportView(d: RunDetail, ctx: Ctx, opts: { forExport?: boolean } = {}): HTMLElement {
  const s = d.summary
  const id = s.id
  const ex = !!opts.forExport
  const o = outcome(d)
  const sec = numberer()
  const next = doNext(d.followup)

  const acts = ex ? [] : [
    s.state !== 'live' && d.alpha?.sessionId ? button('Resume alpha', () => ctx.act('Opened a terminal with the alpha.', () => ctx.api.resumeAlpha(id))) : null,
    s.state === 'ended' && d.current ? h('button', {
      class: 'btn', type: 'button', title: 'The alpha is gone: open a terminal that ends this hunt',
      onclick: async () => {
        if (await ctx.confirm('Stop this hunt? Its alpha is gone; a new session ends it and releases its packs.', 'Stop hunt'))
          await ctx.act('Opened a terminal with /bloodhound-stop. If Claude does not run it, type /bloodhound-stop there.', () => ctx.api.stopDeadRun(id))
      },
    }, h('span', 'sq'), 'Stop hunt') : null,
    button('Export', () => void exportReport(d, ctx)),
    button('Open folder', () => ctx.act('Opened the hunt folder.', () => ctx.api.openFolder(id)), 'btn quiet'),
  ]

  const all = d.packs.flatMap(p => (p.findings?.items ?? []).map(f => ({ f, pack: p.name }))).sort((a, b) => rank(a.f) - rank(b.f))
  const confirmed = all.filter(x => x.f.confirmed === true).length
  const refuted = all.filter(x => x.f.confirmed === false).length

  const shots = d.packs.flatMap(p => p.screens.map(path => {
    const name = path.split(/[\\/]/).pop() ?? path
    const img = h('img', { alt: `Screen ${name} from ${p.name}` })
    ctx.image(id, p.name, path).then(url => { if (url.startsWith('data:image/')) img.src = url }, () => img.replaceWith(h('span', 'noimg', 'could not read this image')))
    const cap = h('figcaption', null, h('b', null, p.name), name)
    if (ex) return h('figure', null, img, cap)
    const btn = h('button', { class: 'shot', type: 'button', 'aria-label': `Show the whole screen ${name}`, 'aria-expanded': 'false' }, img)
    const fig = h('figure', null, btn, cap)
    btn.addEventListener('click', () => { const on = fig.classList.toggle('full'); btn.setAttribute('aria-expanded', String(on)) })
    return fig
  }))

  // keyed per hunt: app.ts keeps open blocks across redraws, but another hunt starts from its own defaults
  const rec = (key: string, label: string, aside: string | null, open: boolean, ...body: (Node | null)[]) =>
    h('details', { 'data-key': `${id}:${key}`, open: ex || open }, h('summary', null, label, aside ? h('span', 's', aside) : null), ...body)
  const sp = span(d)
  const tl = timeline(d)
  const approved = d.packs.filter(p => p.verdict?.approved).length
  const record = [
    tl ? rec('timeline', 'Timeline', sp ? `${clock(new Date(sp[0]).toISOString())} – ${clock(new Date(sp[1]).toISOString())}` : null, false, tl) : null,
    d.log.length ? rec('log', `log.md · ${plural(d.log.length, 'line')}`, null, false, logList(d.log)) : null,
    d.packs.length ? rec('packs', 'Packs', `${approved} of ${d.packs.length} approved · ${money(s.packCostUsd)}`, o.tone === 'plain' && !d.report, h('table', 'ptable',
      h('thead', null, h('tr', null, h('th', null, 'Pack'), h('th', null, 'Verdict'), h('th', 'r', 'Pups'), h('th', 'r', 'Cost'), h('th', null, 'The alpha said'))),
      h('tbody', null, d.packs.map(p => {
        const v = p.verdict
        return h('tr', null,
          h('td', null, h('code', null, p.name)),
          h('td', v && !v.approved ? 'no' : null, v ? `${v.approved ? 'approved' : 'rejected'}${v.round ? `, round ${v.round}` : ''}` : p.status),
          h('td', 'r', String(p.pups)),
          h('td', 'r', money(p.costUsd)),
          h('td', 'said', v?.notes || p.lastFromAlpha || ''))
      })))) : null,
    // without a sniff verdict the alpha's report is the account of the hunt: open it
    d.report ? rec('report', 'report.md', 'the alpha\'s report', o.tone === 'plain', h('div', 'md', renderMarkdown(d.report))) : null,
    d.followup ? rec('followup', 'followup.md', 'prompt for the next session', false, h('div', 'md', renderMarkdown(d.followup))) : null,
    briefSection((title, aside, ...body) => rec('brief', title, aside, false, ...body), d),
  ].filter((x): x is HTMLElement => !!x)

  return h('div', `wrap report${ex ? ' export' : ''}`,
    h('header', 'head', h('div', 'rid', id), h('div', 'acts', acts), h('p', 'goal', s.goal)),
    outcomeBlock(d, o),
    next.prompt ? sec('Do next', 'from followup.md',
      next.items.length ? h('ol', 'next', next.items.map(i => h('li', null, h('span', null, inline(cap(i)))))) : null,
      ex ? null : h('div', 'nextbar', button('Copy follow-up prompt', () => void ctx.act('Copied the follow-up prompt.', () => navigator.clipboard.writeText(next.prompt!)), 'btn sm'))) : null,
    all.length ? sec('Findings', `${plural(all.length, 'finding')} · ${confirmed} confirmed · ${refuted} refuted`, h('div', 'findings', all.map(x => findingRow(x.f, x.pack)))) : null,
    shots.length ? sec('Screens', d.packs.filter(p => p.screens.length).map(p => p.name).join(' · '), h('div', 'screens', shots), ex ? null : h('div', 'hint', 'click a screen to see all of it')) : null,
    record.length ? sec('Hunt record', 'how the hunt went', h('div', 'record', record)) : null,
    ex ? null : h('footer', null, h('span', null, d.folder), h('span', null, d.alpha?.sessionId ? `alpha ${d.alpha.sessionId.slice(0, 8)}` : '')),
  )
}
