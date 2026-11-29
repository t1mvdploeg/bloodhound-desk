import { beforeAll, describe, expect, it } from 'vitest'
import { parseMarkdown, renderMarkdown } from '../src/md'

// No DOM library in this repo: a tiny stand-in document that records what renderMarkdown builds.
type FakeNode = { tag: string; text?: string; kids: FakeNode[]; attrs: Record<string, string>; className?: string }
function fake(tag: string): FakeNode & Record<string, unknown> {
  const n: FakeNode & Record<string, unknown> = {
    tag, kids: [], attrs: {},
    appendChild(c: FakeNode) { n.kids.push(c); return c },
    setAttribute(k: string, v: string) { n.attrs[k] = v },
  }
  Object.defineProperty(n, 'textContent', { set(v: string) { n.kids = [{ tag: '#text', text: v, kids: [], attrs: {} }] } })
  return n
}
beforeAll(() => {
  ;(globalThis as Record<string, unknown>).document = {
    createElement: fake,
    createDocumentFragment: () => fake('#frag'),
    createTextNode: (v: string) => ({ tag: '#text', text: v, kids: [], attrs: {} }),
  }
})
const walk = (n: FakeNode): FakeNode[] => [n, ...n.kids.flatMap(walk)]
const render = (s: string) => renderMarkdown(s) as unknown as FakeNode
const text = (n: FakeNode) => walk(n).filter(x => x.tag === '#text').map(x => x.text).join('')

describe('md', () => {
  it('md never stalls on lines no block claims', () => {
    for (const s of ['| x', 'a\n| x', '| x\nb', '    # x', '    > x', '|', '    ```x']) {
      expect(parseMarkdown(s).length).toBeGreaterThan(0)
    }
  })

  it('md escapes html', () => {
    for (const src of ['<script>x</script>', '<img src=x onerror="alert(1)">', 'a <b onclick=x>b</b> [c](javascript:alert(1))']) {
      const root = render(src)
      const tags = new Set(walk(root).map(n => n.tag))
      tags.delete('#frag'); tags.delete('#text'); tags.delete('p')
      expect([...tags]).toEqual([])
      expect(walk(root).every(n => Object.keys(n.attrs).length === 0)).toBe(true)
    }
    expect(text(render('<script>x</script>'))).toBe('<script>x</script>')
    expect(text(render('<img src=x onerror="alert(1)">'))).toContain('onerror')
  })

  it('md renders headings lists tables code', () => {
    const src = [
      '# Report', '## Result', '### Parts', '',
      'Not **ready**: `total()` adds.', '',
      '- one', '- two', '  continued', '',
      '1. first', '2. second', '',
      '| a | b |', '|---|---|', '| `x` | **y** |', '',
      '```', '<b>raw</b>', '```',
    ].join('\n')
    const b = parseMarkdown(src)
    expect(b.map(x => x.t)).toEqual(['h', 'h', 'h', 'p', 'ul', 'ol', 'table', 'pre'])
    expect(b.slice(0, 3).map(x => (x as { level: number }).level)).toEqual([1, 2, 3])
    expect(b[3]).toEqual({ t: 'p', spans: [{ t: 'text', v: 'Not ' }, { t: 'b', v: 'ready' }, { t: 'text', v: ': ' }, { t: 'code', v: 'total()' }, { t: 'text', v: ' adds.' }] })
    expect(b[4]).toMatchObject({ t: 'ul', items: [[{ v: 'one' }], [{ v: 'two continued' }]] })
    expect(b[5]).toMatchObject({ t: 'ol', start: 1, items: [[{ v: 'first' }], [{ v: 'second' }]] })
    expect(b[6]).toMatchObject({ t: 'table', head: [[{ v: 'a' }], [{ v: 'b' }]], rows: [[[{ t: 'code', v: 'x' }], [{ t: 'b', v: 'y' }]]] })
    expect(b[7]).toEqual({ t: 'pre', text: '<b>raw</b>' })

    const tags = walk(render(src)).map(n => n.tag)
    for (const t of ['h3', 'h4', 'h5', 'strong', 'code', 'ul', 'ol', 'li', 'table', 'th', 'td', 'pre']) expect(tags).toContain(t)
  })
})
