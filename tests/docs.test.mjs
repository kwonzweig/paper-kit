// scripts/check-docs.mjs against small fixture sites: dead links and anchors, locale pairs and
// language switches, the user/internal audience boundary, leaks, built assets and names not used.
// No case pins the content of a diagram; tests/structure.test.mjs checks that they are current.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const checker = fileURLToPath(new URL('../scripts/check-docs.mjs', import.meta.url))
const ids = ['index', 'page', 'internal/index', 'ko/index', 'ko/page', 'ko/internal/index']
const html = (body, sidebar = '') => `<html><body><nav><a href="/ko/" hreflang="ko">한국어</a></nav><aside class="VPSidebar">${sidebar}</aside><main><div class="vp-doc"><h1 id="heading">Title</h1>${body}</div></main></body></html>`

// A repository with README.md, INSTALL.md and AGENTS.md beside docs-site/, as in this repo.
function fixture(t, options = {}) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-kit-docs-'))
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }))
  const root = path.join(repo, 'docs-site')
  const write = (name, body, base = root) => {
    const target = path.join(base, name)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, body)
  }
  for (const id of ids) {
    write(id + '.md', options.markdown?.[id] || '# Title\n')
    write(`dist/${id}.html`, html(options.body?.[id] || '', options.sidebar?.[id] || ''))
  }
  write('dist/hashmap.json', '{}')
  for (const name of ['README.md', 'INSTALL.md', 'AGENTS.md']) write(name, options.repo?.[name] || `# ${name}\n`, repo)
  const base = options.base || '/'
  return {
    repo, root, write,
    run() {
      const result = spawnSync(process.execPath, [checker, root, '--dist', path.join(root, 'dist'), '--base', base], { encoding: 'utf8' })
      return { status: result.status, output: result.stdout + result.stderr }
    }
  }
}

function rejects(site, pattern) {
  const result = site.run()
  assert.equal(result.status, 1, result.output)
  assert.match(result.output, pattern)
}

test('bilingual docs accept Korean internal evidence and explicit language switches', (t) => {
  const site = fixture(t, {
    markdown: { 'ko/internal/index': '# Internal\nDEMO-42 and /home/maintainer/evidence\n' },
    body: { index: '<a href="/ko/" hreflang="ko">한국어</a>', 'ko/index': '<a href="/" hreflang="en">English</a>' },
    sidebar: { 'ko/internal/index': '<a href="/ko/internal/">Internal</a>' }
  })
  const result = site.run()
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /pages: 4 user guide \/ 2 internal/)
})

test('source document links stay in the source locale with queries and fragments', (t) => {
  rejects(fixture(t, { markdown: { 'ko/index': '[Page](/page?view=all#heading)' } }), /locale: ko\/index\.md.*\/page/)
})

test('reference and raw HTML source links retain the locale', async (t) => {
  for (const markdown of ['[other]: /ko/page', '<a href="/ko/page">Other</a>']) {
    await t.test(markdown, (t) => rejects(fixture(t, { markdown: { index: markdown } }), /locale: index\.md/))
  }
})

test('dead source links are reported', (t) => {
  rejects(fixture(t, { markdown: { index: '[Gone](./gone.md)' } }), /dead internal link -> \.\/gone\.md/)
})

test('Korean user markdown cannot link to Korean internal pages', (t) => {
  rejects(fixture(t, { markdown: { 'ko/index': '[Internal](/ko/internal/)' } }), /user markdown has internal link/)
})

test('Korean internal bodies must keep document links in Korean', (t) => {
  rejects(fixture(t, { body: { 'ko/internal/index': '<a href="/internal/">Internal</a>' } }), /locale:.*ko\/internal\/index.*body/)
})

test('rendered sidebars and bodies preserve locale without treating the nav language menu as a leak', async (t) => {
  for (const region of ['body', 'sidebar']) {
    await t.test(region, (t) => rejects(fixture(t, { [region]: { 'ko/index': '<a href="/page">Page</a>' } }), new RegExp(`locale:.*ko/index.*${region}`)))
  }
})

test('English user sidebars cannot link to Korean internal pages', (t) => {
  rejects(fixture(t, { sidebar: { index: '<a href="/ko/internal/">Internal</a>' } }), /audience: user page index has internal sidebar/)
})

test('internal static links retain the user audience boundary', (t) => {
  const site = fixture(t, { body: { index: '<a href="/internal/diagram.svg">Diagram</a>' } })
  site.write('dist/internal/diagram.svg', '<svg></svg>')
  rejects(site, /audience: user page index has internal body/)
})

test('external links in an inline diagram are not checked as pages', (t) => {
  const svg = '<svg><a href="https://github.com/paperclipai/paperclip"><text>Paperclip</text></a></svg>'
  const site = fixture(t, { body: { index: svg, 'ko/index': svg } })
  const result = site.run()
  assert.equal(result.status, 0, result.output)
})

test('Korean rendered fragments are checked against the actual built IDs', (t) => {
  rejects(fixture(t, { body: { 'ko/index': '<a href="/ko/page#missing">Page</a>' } }), /rendered link: dead anchor/)
})

test('GitHub-facing headings reject VitePress-only ID suffixes', (t) => {
  rejects(fixture(t, { markdown: { page: '# Title\n\n## Setup {#accounts}\n' } }), /GitHub anchor: page\.md.*#accounts/)
})

test('a named anchor renders as exactly one VitePress heading ID', async (t) => {
  const markdown = { page: '# Title\n\n<a name="accounts"></a>\n\n## Setup\n' }
  for (const [name, body] of [
    ['missing', '<h2>Setup</h2>'],
    ['duplicated', '<a id="accounts"></a><h2 id="accounts">Setup</h2>']
  ]) await t.test(name, (t) => rejects(fixture(t, { markdown, body: { page: body } }), /GitHub anchor: page\.md.*#accounts/))
  const body = { page: '<h2 id="accounts">Setup</h2>', 'ko/page': '<h2 id="accounts">설치</h2>' }
  const result = fixture(t, { markdown, body }).run()
  assert.equal(result.status, 0, result.output)
})

test('localized pages respect a deployment base', (t) => {
  const site = fixture(t, { base: '/review/', markdown: { 'ko/index': '[Page](/review/ko/page?view=all#heading)' } })
  const result = site.run()
  assert.equal(result.status, 0, result.output)
})

test('every source page needs its counterpart for same-page language switching', (t) => {
  const site = fixture(t)
  site.write('untranslated.md', '# Untranslated\n')
  site.write('dist/untranslated.html', html(''))
  rejects(site, /locale: missing Korean counterpart.*untranslated/)
})

test('a README.md in a docs folder is a note for editors, not a page, and names not used still fail in it', (t) => {
  const site = fixture(t)
  site.write('vendors/README.md', '# Notes\n\nOne page per account.\n')
  const result = site.run()
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /pages: 4 user guide \/ 2 internal/)
  site.write('vendors/README.md', '# Notes\n\nThe technology researcher scans.\n')
  rejects(site, /name not used: vendors\/README\.md:3 names Technology Researcher/)
})

test('translated heading anchors preserve language-switch fragments even without incoming links', (t) => {
  rejects(fixture(t, { body: { page: '<h2 id="stable-section">Section</h2>', 'ko/page': '<h2 id="translated-section">Section</h2>' } }), /locale: ko\/page.*stable-section/)
})

test('leak, dead-page and built-asset checks remain active', async (t) => {
  for (const [name, options, error] of [
    ['task ID', { markdown: { 'ko/index': 'DEMO-42' } }, /user page contains a task ID/],
    ['personal path', { markdown: { index: 'C:\\Users\\someone\\paper-kit' } }, /user page contains a task ID or personal path/],
    ['dead page', { body: { 'ko/index': '<a href="/ko/missing">Missing</a>' } }, /rendered link: dead internal page/],
    ['asset', { body: { 'ko/index': '<img src="/assets/missing.png">' } }, /asset: missing built file/]
  ]) await t.test(name, (t) => rejects(fixture(t, options), error))
})

test('names not used fail in any docs page, internal pages and Korean pages included', async (t) => {
  for (const [page, text, name] of [
    ['index', 'Company-wide Skills connects methods.', 'Company-wide Skills'],
    ['internal/index', 'The operating contract lists them.', 'operating contract'],
    ['ko/page', 'work-process를 읽습니다.', 'work-process'],
    ['ko/internal/index', 'The Work Process skill.', 'work-process'],
    ['page', 'Install the maintenance operator.', 'maintenance operator'],
    ['index', 'CAO runs Assign Agent Stacks.', 'Assign Agent Stacks'],
    ['internal/index', 'Technology Researcher reports to CAO.', 'Technology Researcher']
  ]) {
    await t.test(`${page}: ${name}`, (t) => rejects(fixture(t, { markdown: { [page]: `# Title\n\n${text}\n` } }),
      new RegExp(`name not used: ${page.replace('/', '\\/')}\\.md:3 names ${name}`)))
  }
})

test('names not used fail in README.md, INSTALL.md and AGENTS.md beside the docs', async (t) => {
  for (const file of ['README.md', 'INSTALL.md', 'AGENTS.md']) {
    await t.test(file, (t) => rejects(fixture(t, { repo: { [file]: '# Title\nThe technology researcher scans.\n' } }), new RegExp(`name not used: ${file}:2 names Technology Researcher`)))
  }
})

test('the check for names not used reads the repository named by --repo', (t) => {
  const site = fixture(t)
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-kit-repo-'))
  t.after(() => fs.rmSync(other, { recursive: true, force: true }))
  fs.writeFileSync(path.join(other, 'AGENTS.md'), 'Keep the Company-wide Skills plugin.\n')
  const result = spawnSync(process.execPath, [checker, site.root, '--dist', path.join(site.root, 'dist'), '--repo', other], { encoding: 'utf8' })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /name not used: AGENTS\.md:1 names Company-wide Skills/)
})
