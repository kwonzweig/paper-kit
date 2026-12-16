// The diagrams in docs-site/public/ are current, and they are drawn from the files that own each
// part, so a change in those files changes them.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { DIAGRAMS, main, render } from '../scripts/render-structure.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const script = path.join(repo, 'scripts', 'render-structure.mjs')
const sourceFiles = ['company', 'plugin/package.json', 'plugin/src', 'scripts/import.mjs', 'INSTALL.md', 'docs-site/manage-existing-company.md']

// A copy of only the files the diagrams are drawn from.
function copy(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-kit-structure-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const item of sourceFiles) fs.cpSync(path.join(repo, item), path.join(root, item), { recursive: true })
  return root
}

const edit = (root, file, change) => fs.writeFileSync(path.join(root, file), change(fs.readFileSync(path.join(root, file), 'utf8')))

test('render-structure --check passes: the committed diagrams are current', () => {
  const result = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  for (const name of DIAGRAMS) assert.match(result.stdout, new RegExp(`docs-site/public/${name} is up to date`))
})

test('render-structure --check fails on a stale or missing diagram, and a redraw makes it pass', (t) => {
  const root = copy(t)
  fs.cpSync(path.join(repo, 'docs-site/public'), path.join(root, 'docs-site/public'), { recursive: true })
  const [stale, missing, kept] = DIAGRAMS
  edit(root, `docs-site/public/${stale}`, (text) => `${text}<!-- hand edit -->\n`)
  fs.rmSync(path.join(root, `docs-site/public/${missing}`))
  const run = (argv) => {
    const lines = []
    const log = t.mock.method(console, 'log', (line) => lines.push(line))
    const error = t.mock.method(console, 'error', (line) => lines.push(line))
    const status = main(argv, root)
    log.mock.restore()
    error.mock.restore()
    return { status, output: lines.join('\n') }
  }

  const checked = run(['--check'])
  assert.equal(checked.status, 1, checked.output)
  assert.match(checked.output, new RegExp(`docs-site/public/${stale} is out of date`))
  assert.match(checked.output, new RegExp(`docs-site/public/${missing} is out of date`))
  assert.match(checked.output, new RegExp(`docs-site/public/${kept} is up to date`))

  assert.equal(run([]).status, 0)
  const rechecked = run(['--check'])
  assert.equal(rechecked.status, 0, rechecked.output)
  for (const name of DIAGRAMS) assert.match(rechecked.output, new RegExp(`docs-site/public/${name} is up to date`))
})

test('the diagrams are well-formed SVG files that a docs page can include as one HTML block', () => {
  for (const [name, svg] of Object.entries(render())) {
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>\n/, name)
    assert.ok(svg.endsWith('</svg>\n'), name)
    assert.ok(!/\n\s*\n/.test(svg), `${name} has a blank line`)
    assert.equal((svg.match(/<a /g) || []).length, (svg.match(/<\/a>/g) || []).length, name)
  }
})

test('the diagrams follow the files: a new routine and a changed status text show', (t) => {
  const root = copy(t)
  const routines = fs.readdirSync(path.join(repo, 'company/tasks')).length
  fs.mkdirSync(path.join(root, 'company/tasks/weekly-report'))
  fs.writeFileSync(path.join(root, 'company/tasks/weekly-report/TASK.md'), '---\nname: Weekly report\nassignee: cao\n---\n\nBody.\n')
  edit(root, 'plugin/src/view.ts', (text) => text.replace("up_to_date: 'Up to date'", "up_to_date: 'Matches ASM'"))
  const before = render()
  const after = render(root)
  assert.notEqual(after['structure.svg'], before['structure.svg'])
  assert.match(after['structure.svg'], new RegExp(`${routines + 1} routines`))
  assert.match(after['plugin-check.svg'], />Matches ASM</)
})

test('the diagrams follow the files: a new default ASM branch in the plugin and the import script shows', (t) => {
  const root = copy(t)
  edit(root, 'plugin/src/config.ts', (text) => text.replace("ref: 'main'", "ref: 'release'"))
  edit(root, 'scripts/import.mjs', (text) => text.replace('/agent-stack-manager/main/', '/agent-stack-manager/release/'))
  const before = render()
  const after = render(root)
  assert.notEqual(after['structure.svg'], before['structure.svg'])
  assert.notEqual(after['plugin-check.svg'], before['plugin-check.svg'])
  assert.match(after['structure.svg'], />on release</)
  assert.match(after['plugin-check.svg'], /on release</)
})

test('an INSTALL.md section the setup diagram does not know fails the render instead of being left out', (t) => {
  const root = copy(t)
  edit(root, 'INSTALL.md', (text) => `${text}\n## 10. Celebrate\n\nDone.\n`)
  assert.throws(() => render(root), /INSTALL\.md section "Celebrate" is not in the setup diagram/)
})

test('the setup diagram shows the user starting installation from the paired HTML form', () => {
  const svg = render()['setup.svg']
  assert.match(svg, /On Windows[\s\S]*Open the local setup form[\s\S]*Pairs the HTML with the installation agent[\s\S]*presses Install[\s\S]*Prepare the host/)
})

test('the import script and the plugin must read the same ASM repository and branch', (t) => {
  const root = copy(t)
  edit(root, 'plugin/src/config.ts', (text) => text.replace("ref: 'main'", "ref: 'release'"))
  assert.throws(() => render(root), /scripts\/import\.mjs reads .* but the plugin defaults to .*@release/)
})
