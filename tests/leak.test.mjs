// Nothing private in the repo: no paths of the author's computer, no terms from the private list.
// node --test tests/   (set BLOODHOUND_PRIVATE_TERMS to a file with one term per line, # for comments)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
// Tracked files plus new files that are not ignored, so the check also runs before the first commit.
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: repo, encoding: 'utf8' })
  .split('\0')
  .filter((f) => f && fs.existsSync(path.join(repo, f)))

const isText = (buf) => !buf.subarray(0, 8000).includes(0)
// Built from pieces so this file does not trip over itself.
const patterns = [
  [new RegExp(String.raw`[A-Za-z]:\\+` + 'Users', 'i'), 'Windows user path'],
  [new RegExp(String.raw`[A-Za-z]:/` + 'Users', 'i'), 'Windows user path'],
  [new RegExp('/' + 'Users/[^/\\s]+'), 'macOS user path'],
  [new RegExp('/' + 'home/[a-z][a-z0-9_-]*'), 'Linux user path'],
]
const termsFile = process.env.BLOODHOUND_PRIVATE_TERMS
const terms = termsFile
  ? fs.readFileSync(termsFile, 'utf8').split(/\r?\n/).map((t) => t.trim()).filter((t) => t && !t.startsWith('#')).map((t) => t.toLowerCase())
  : []

test('no private paths or terms in any repo text file', () => {
  const hits = []
  for (const f of files) {
    const buf = fs.readFileSync(path.join(repo, f))
    if (!isText(buf)) continue
    // Embedded images (data: URLs) are random letters; scanning them only gives false hits.
    const text = buf.toString('utf8').replace(/base64,[A-Za-z0-9+/=]+/g, 'base64,')
    for (const [re, what] of patterns) if (re.test(text)) hits.push(`${f}: ${what}`)
    const lower = text.toLowerCase()
    for (const t of terms) if (lower.includes(t)) hits.push(`${f}: private term (line ${terms.indexOf(t) + 1} of the terms file)`)
  }
  assert.deepEqual(hits, [])
})

test('the scan sees the repo', () => {
  assert.ok(files.includes('package.json') && files.length > 10, `only ${files.length} files`)
})
