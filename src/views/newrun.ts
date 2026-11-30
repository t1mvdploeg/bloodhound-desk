import type { StartMode } from '../types'
import { type Ctx, h } from './common'

const MODES: { mode: StartMode; hint: string; goal: string }[] = [
  { mode: 'alpha', hint: 'Any goal: one session directs packs and approves their work', goal: 'Add dark mode to the settings page' },
  { mode: 'sniff', hint: 'Release check: review, user test, tests and leak check', goal: 'all' },
  { mode: 'nose', hint: 'Code review from several angles, every finding confirmed', goal: 'all' },
  { mode: 'trail', hint: 'Test a site as a user, one flow per pack, with screens', goal: 'http://localhost:5173 checkout' },
  { mode: 'fetch', hint: 'Deep research with sources, one pack per domain', goal: 'Which Rust crates read EXIF data?' },
  { mode: 'dig', hint: 'Reverse engineer an app, binary, package or site', goal: 'path/to/app.exe' },
]

/** The goal as Rust passes it on (launch.rs start_command): one line, no ASCII `"`, no trailing backslash. */
export const cleanGoal = (g: string) => g.trim().replace(/\s*[\r\n]+\s*/g, ' ').replace(/"/g, '”').replace(/\\+$/, '').trimEnd()

const isMac = () => typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent)

/** The command line the terminal will run: sh single-quoted on a Mac (launch.rs sh_quote), else PowerShell (ps_quote). */
export function previewCommand(mode: string, goal: string, mac = isMac()): string {
  const g = cleanGoal(goal)
  const text = `/bloodhound:${mode}${g ? ' ' + g : ' …'}`
  return `claude '${mac ? text.replace(/'/g, "'\\''") : text.replace(/['‘’‚‛]/g, "''")}'`
}

/** The New hunt dialog. Opens a terminal with `claude '/bloodhound:<mode> <goal>'` in the chosen folder. */
export async function openNewRun(ctx: Ctx, opener?: HTMLElement): Promise<void> {
  let mode: StartMode = 'alpha'
  const dir = h('input', { id: 'nr-dir', class: 'mono', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: 'Absolute path of the project folder', required: true })
  const goal = h('textarea', { id: 'nr-goal', rows: 3, maxlength: 2000, placeholder: MODES[0].goal })
  const count = h('span', 'count', '0 / 2000')
  const preview = h('code', 'preview')
  const recent = h('div', 'recent')
  const err = h('p', { class: 'err', role: 'alert' })
  const start = h('button', { class: 'btn primary', type: 'submit' }, 'Open terminal')

  const update = () => {
    count.textContent = `${goal.value.length} / 2000`
    preview.textContent = previewCommand(mode, goal.value)
    err.textContent = ''
  }
  const modes = h('div', { class: 'modes', role: 'radiogroup', 'aria-label': 'Kind of hunt' }, MODES.map((m, i) => {
    const input = h('input', { type: 'radio', name: 'nr-mode', value: m.mode, checked: i === 0 })
    input.addEventListener('change', () => { mode = m.mode; goal.placeholder = m.goal; update() })
    return h('label', 'mode', input, h('b', null, m.mode), h('span', null, m.hint))
  }))
  goal.addEventListener('input', update)
  dir.addEventListener('input', update)

  const dlg = h('dialog', { class: 'newrun', 'aria-labelledby': 'nr-title' })
  const form = h('form', { method: 'dialog' },
    h('header', null, h('h2', { id: 'nr-title' }, 'New hunt'), h('p', null, 'Opens a terminal in the folder and starts Claude with the command below. The app itself starts nothing else.')),
    h('label', { class: 'fl', for: 'nr-dir' }, 'Folder'), dir, recent,
    h('div', 'fl', 'Kind of hunt'), modes,
    h('label', { class: 'fl', for: 'nr-goal' }, 'Goal ', count), goal,
    h('div', 'cmd', h('span', 'k', 'runs'), preview),
    err,
    h('footer', null, h('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'), start),
  )
  dlg.append(form)
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const g = cleanGoal(goal.value)
    if (!dir.value.trim()) { err.textContent = 'Choose a folder.'; dir.focus(); return }
    if (!g) { err.textContent = 'Write a goal.'; goal.focus(); return }
    start.disabled = true
    const ok = await ctx.act(`Opened a terminal: /bloodhound:${mode}.`, () => ctx.api.startRun(dir.value.trim(), mode, g))
    start.disabled = false
    if (ok) dlg.close()
  })
  goal.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit() })
  dlg.addEventListener('close', () => { dlg.remove(); opener?.focus() })
  document.body.append(dlg)
  update()
  dlg.showModal()
  dir.focus()

  try {
    const folders = await ctx.api.recentFolders()
    if (folders.length) {
      if (!dir.value) { dir.value = folders[0]; update() }
      recent.append(h('span', 'k', 'recent'), ...folders.slice(0, 6).map(f =>
        h('button', { type: 'button', class: 'folder', title: f, onclick: () => { dir.value = f; update(); goal.focus() } }, f.split(/[\\/]/).filter(Boolean).pop() ?? f)))
    }
  } catch { /* no recent folders: the field stays empty */ }
}
