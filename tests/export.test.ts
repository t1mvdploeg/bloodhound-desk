import { describe, expect, it } from 'vitest'
import { exportDocument } from '../src/views/export'

describe('export', () => {
  it('escapes a hostile title and keeps the page free of scripts and font fetches', () => {
    const html = exportDocument('</title><script>alert(1)</script> "x"', '<p>ok</p>', '@font-face{src:url(x.woff2)}body{margin:0}')
    expect(html).toContain('<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt; &quot;x&quot;</title>')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('@font-face')
    expect(html).toContain('body{margin:0}')
  })
})
