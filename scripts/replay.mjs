// Plays a fake live run for the app: node scripts/replay.mjs [tempdir]
// Copies fixtures/ into <tempdir>, then advances the live run every 3 s for about two minutes.
// Start the app with the printed BLOODHOUND_HOME.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures')
const dest = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'bloodhound-replay'))
const base = dest.replaceAll('\\', '/')
const LIVE = '20261130-0900-add-dark-mode-to-the-settings'
const TICK_MS = 3000
const TICKS = 40

/** ${FIXTURE}, ${NOW}, ${NOW-40M}, ${NOW+2M}, ${NOW-30S} */
export function fill(text, now = Date.now()) {
  return text
    .replaceAll('${FIXTURE}', base)
    .replace(/\$\{NOW(?:([-+])(\d+)([MS]))?\}/g, (_, sign, n, unit) => {
      const delta = n ? Number(n) * (unit === 'M' ? 60_000 : 1000) * (sign === '-' ? -1 : 1) : 0
      return new Date(now + delta).toISOString()
    })
}

function copy(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name)
    if (e.isDirectory()) copy(a, b)
    else if (/\.(json|md)$/.test(e.name) || e.name === 'current') fs.writeFileSync(b, fill(fs.readFileSync(a, 'utf8')))
    else fs.copyFileSync(a, b)
  }
}

const write = (file, text) => {
  fs.writeFileSync(file + '.tmp', text) // the app ignores *.tmp, so it never sees a half-written file
  fs.renameSync(file + '.tmp', file)
}
const edit = (file, fn) => {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'))
  fn(j)
  write(file, JSON.stringify(j, null, 2))
}

// tick -> what happens (tick 1 is 3 s after the start)
const script = {
  4: (c) => c.pack('theme', (p) => { p.lastProgressAt = c.iso(); p.lastStep = 'Edit'; p.cost.usd += 0.05 }, 'theme made progress'),
  8: (c) => c.pack('theme', (p) => { p.status = 'review'; p.lastProgressAt = c.iso() }, 'theme signed off for review'),
  12: (c) => c.pack('theme', (p) => { p.status = 'approved'; p.cost.running = 0 }, 'verdict theme: approved (round 1)'),
  6: (c) => c.pack('tests', (p) => { p.status = 'waiting'; p.question = 'Should the dark theme follow the system by default?'; p.lastProgressAt = c.iso() }, 'tests asked a question'),
  10: (c) => c.pack('tests', (p) => { p.status = 'working'; p.question = null; p.lastProgressAt = c.iso() }, 'alpha: tests answered, working again'),
  14: (c) => c.alpha((a) => { a.paused = 'usage' }, 'alpha: paused, usage limit'),
  20: (c) => c.alpha((a) => { a.paused = null }, 'alpha: resumed'),
  16: (c) => c.pack('store', (p) => { p.status = 'working'; p.question = null; p.lastProgressAt = c.iso() }, 'alpha: store answered, working again'),
  24: (c) => c.pack('store', (p) => { p.status = 'review'; p.lastProgressAt = c.iso() }, 'store signed off for review'),
  32: (c) => c.pack('store', (p) => { p.status = 'approved' }, 'verdict store: approved (round 1)'),
  36: (c) => c.pack('tests', (p) => { p.status = 'approved' }, 'verdict tests: approved (round 1)'),
}

if (process.argv[1]?.endsWith('replay.mjs')) {
  fs.rmSync(dest, { recursive: true, force: true })
  copy(path.join(root, 'runs'), path.join(dest, 'home', 'runs'))
  copy(path.join(root, 'projects'), path.join(dest, 'projects'))
  fs.copyFileSync(path.join(root, 'current'), path.join(dest, 'home', 'current'))
  console.log(`BLOODHOUND_HOME=${dest.replaceAll('\\', '/')}/home`)

  const dir = path.join(dest, 'home', 'runs', LIVE)
  const ctx = {
    iso: () => new Date().toISOString(),
    log: (line) => fs.appendFileSync(path.join(dir, 'log.md'), `${new Date().toISOString()} ${line}\n`),
    alpha: (fn, line) => {
      edit(path.join(dir, 'alpha.json'), fn)
      ctx.log(line)
    },
    pack: (name, fn, line) => {
      edit(path.join(dir, 'pack', `${name}.json`), (p) => { fn(p); p.updatedAt = ctx.iso() })
      ctx.log(line.startsWith('alpha:') || line.startsWith('verdict') ? line : `${name} ${line.replace(`${name} `, '')}`)
    },
  }
  let tick = 0
  const timer = setInterval(() => {
    tick++
    edit(path.join(dir, 'alpha.json'), (a) => { a.heartbeat = ctx.iso(); if (a.cost) a.cost.usd += 0.01 })
    script[tick]?.(ctx)
    if (tick >= TICKS) {
      clearInterval(timer)
      ctx.log('run stopped')
      console.log('replay finished')
    }
  }, TICK_MS)
}
