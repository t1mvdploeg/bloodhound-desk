// A small markdown reader for report.md and followup.md. Everything ends up as text nodes:
// no HTML from files, no links (a link shows its text), no images.

export type Span = { t: 'text' | 'code' | 'b' | 'i'; v: string }
export type Block =
  | { t: 'h'; level: number; spans: Span[] }
  | { t: 'p' | 'quote'; spans: Span[] }
  | { t: 'ul' | 'ol'; start: number; items: Span[][] }
  | { t: 'table'; head: Span[][]; rows: Span[][][] }
  | { t: 'pre'; text: string }
  | { t: 'hr' }

export function parseInline(s: string): Span[] {
  const out: Span[] = []
  const push = (t: Span['t'], v: string) => {
    const last = out[out.length - 1]
    if (t === 'text' && last?.t === 'text') last.v += v
    else if (v) out.push({ t, v })
  }
  const re = /`([^`]+)`|\*\*(.+?)\*\*|__(.+?)__|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?!\w)|(?<!\w)_(?!\s)(.+?)(?<!\s)_(?!\w)|\[([^\]]+)\]\([^)\s]*\)/g
  let at = 0
  for (const m of s.matchAll(re)) {
    push('text', s.slice(at, m.index))
    if (m[1] != null) push('code', m[1])
    else if (m[2] != null || m[3] != null) push('b', m[2] ?? m[3])
    else if (m[4] != null || m[5] != null) push('i', m[4] ?? m[5])
    else push('text', m[6])
    at = m.index! + m[0].length
  }
  push('text', s.slice(at))
  return out
}

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => parseInline(c.trim()))
const isRule = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)
const listItem = /^\s{0,3}(?:([-*+])|(\d+)[.)])\s+(.*)$/

export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    const fence = line.match(/^\s*(```|~~~)/)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].trimStart().startsWith(fence[1])) body.push(lines[i++])
      i++
      out.push({ t: 'pre', text: body.join('\n') })
      continue
    }
    const hd = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/)
    if (hd) { out.push({ t: 'h', level: hd[1].length, spans: parseInline(hd[2]) }); i++; continue }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push({ t: 'hr' }); i++; continue }
    if (line.trimStart().startsWith('|') && i + 1 < lines.length && isRule(lines[i + 1])) {
      const head = cells(line)
      const rows: Span[][][] = []
      i += 2
      while (i < lines.length && lines[i].trimStart().startsWith('|')) rows.push(cells(lines[i++]))
      out.push({ t: 'table', head, rows })
      continue
    }
    if (/^\s{0,3}>/.test(line)) {
      const body: string[] = []
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^\s{0,3}>\s?/, ''))
      out.push({ t: 'quote', spans: parseInline(body.join(' ')) })
      continue
    }
    const li = line.match(listItem)
    if (li) {
      const ordered = li[2] != null
      const items: string[] = []
      while (i < lines.length) {
        const m = lines[i].match(listItem)
        if (m && (m[2] != null) === ordered) { items.push(m[3]); i++ }
        else if (lines[i].trim() && /^\s+\S/.test(lines[i]) && items.length) { items[items.length - 1] += ' ' + lines[i].trim(); i++ }
        else break
      }
      out.push({ t: ordered ? 'ol' : 'ul', start: ordered ? Number(li[2]) : 1, items: items.map(parseInline) })
      continue
    }
    // A paragraph always takes its first line, so a line no block above claimed (`| x` without a rule row,
    // an indented `    # x`) can never stall the loop.
    const body: string[] = [lines[i++].trim()]
    while (i < lines.length && lines[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>|\|)/.test(lines[i]) && !listItem.test(lines[i])) body.push(lines[i++].trim())
    out.push({ t: 'p', spans: parseInline(body.join(' ')) })
  }
  return out
}

function spans(parent: Node, list: Span[]) {
  for (const s of list) {
    if (s.t === 'text') { parent.appendChild(document.createTextNode(s.v)); continue }
    const e = document.createElement(s.t === 'b' ? 'strong' : s.t === 'i' ? 'em' : 'code')
    e.textContent = s.v
    parent.appendChild(e)
  }
}

function el(tag: string, list?: Span[]): HTMLElement {
  const e = document.createElement(tag)
  if (list) spans(e, list)
  return e
}

/** Markdown as DOM nodes. Headings shift down two levels (`#` → h3) because the text sits inside a section. */
export function renderMarkdown(text: string): DocumentFragment {
  const frag = document.createDocumentFragment()
  for (const b of parseMarkdown(text)) {
    let e: HTMLElement
    switch (b.t) {
      case 'h': e = el(`h${Math.min(6, b.level + 2)}`, b.spans); break
      case 'p': e = el('p', b.spans); break
      case 'quote': e = el('blockquote', b.spans); break
      case 'hr': e = el('hr'); break
      case 'pre': { e = el('pre'); const c = el('code'); c.textContent = b.text; e.appendChild(c); break }
      case 'ul': case 'ol':
        e = el(b.t)
        if (b.t === 'ol' && b.start !== 1) e.setAttribute('start', String(b.start))
        for (const it of b.items) e.appendChild(el('li', it))
        break
      case 'table': {
        e = el('div'); e.className = 'tablewrap'
        const t = el('table'), th = el('thead'), tr = el('tr'), tb = el('tbody')
        for (const c of b.head) tr.appendChild(el('th', c))
        th.appendChild(tr); t.appendChild(th)
        for (const r of b.rows) { const row = el('tr'); for (const c of r) row.appendChild(el('td', c)); tb.appendChild(row) }
        t.appendChild(tb); e.appendChild(t)
        break
      }
    }
    frag.appendChild(e)
  }
  return frag
}
