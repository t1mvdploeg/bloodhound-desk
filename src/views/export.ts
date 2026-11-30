import reportCss from '../styles/report.css?inline'
import tokensCss from '../styles/tokens.css?inline'
import type { RunDetail } from '../types'
import type { Ctx } from './common'
import { outcome, reportView } from './report'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** One standalone page: no scripts, no fonts to fetch (Plex falls back to Segoe UI and Consolas). */
export function exportDocument(title: string, bodyHtml: string, css: string): string {
  const style = css.replace(/@font-face\s*\{[^}]*\}/g, '')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${style}</style></head><body>${bodyHtml}</body></html>`
}

/** The report as one HTML page with its screens inlined, waiting for every image first. */
export async function reportHtml(d: RunDetail, ctx: Ctx): Promise<string> {
  const pending: Promise<unknown>[] = []
  const image: Ctx['image'] = (...a) => {
    const p = ctx.image(...a)
    pending.push(p.catch(() => null))
    return p
  }
  const view = reportView(d, { ...ctx, image }, { forExport: true })
  await Promise.all(pending)
  // the view sets src (or swaps in the failure text) in its own then(), one tick after ours
  await new Promise(r => setTimeout(r))
  const css = tokensCss + reportCss + 'html,body{overflow:auto;height:auto}.wrap{margin:0 auto}'
  return exportDocument(`${outcome(d).word} · ${d.summary.goal}`, view.outerHTML, css)
}

export async function exportReport(d: RunDetail, ctx: Ctx): Promise<void> {
  const id = d.summary.id
  try {
    await ctx.api.exportReport(id, await reportHtml(d, ctx))
    ctx.toast(`Saved bloodhound-${id}.html in Downloads.`, 'ok', {
      label: 'Show in folder',
      run: () => void ctx.api.revealExport(id).catch(e => ctx.toast(e instanceof Error ? e.message : String(e), 'bad')),
    })
  } catch (e) {
    ctx.toast(e instanceof Error ? e.message : String(e), ctx.api.demo ? 'info' : 'bad')
  }
}
