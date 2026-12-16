#!/usr/bin/env node
// Docs integrity check: internal link targets, anchors, audience separation,
// user-page leaks and names not used.
//
// Usage:  node scripts/check-docs.mjs <docs-root> [--base /] [--dist path] [--repo path]
//
// Link targets are resolved against the markdown sources. Anchors are resolved
// against the built HTML in <docs-root>/.vitepress/dist when that build exists,
// so anchor checking uses the real generated ids instead of a re-implemented
// slugifier. Run `npm run build` in the docs root first to enable it.
//
// Audience separation: pages under internal/ in either locale are for maintainers.
// User sidebar/body links stay out of internal pages. Document links stay in the
// source locale, except explicit hreflang switches. User pages must not carry task
// IDs or personal machine paths.
//
// Names Paper Kit does not use: no docs page, README.md, INSTALL.md or AGENTS.md
// may name them. The repository root is the docs root's parent unless --repo
// names it.

import fs from 'node:fs'
import path from 'node:path'

const [docsRootArg = '.', ...options] = process.argv.slice(2)
let baseArg = '/'
let distArg = null
let repoArg = null
for (let index = 0; index < options.length; index += 1) {
  if (!options[index + 1] || !['--base', '--dist', '--repo'].includes(options[index])) {
    console.error('Usage: node scripts/check-docs.mjs <docs-root> [--base /] [--dist path] [--repo path]')
    process.exit(1)
  }
  if (options[index] === '--base') baseArg = options[index + 1]
  if (options[index] === '--dist') distArg = options[index + 1]
  if (options[index] === '--repo') repoArg = options[index + 1]
  index += 1
}
if (!baseArg.startsWith('/')) {
  console.error(`--base must start with "/"; received "${baseArg}"`)
  process.exit(1)
}
const siteBase = baseArg === '/' ? '/' : `/${baseArg.replace(/^\/+|\/+$/g, '')}/`
const docsRoot = path.resolve(docsRootArg)
const distRoot = distArg ? path.resolve(distArg) : path.join(docsRoot, '.vitepress', 'dist')
const repoRoot = repoArg ? path.resolve(repoArg) : path.dirname(docsRoot)
const errors = []
const notes = []

// Decode URL escapes, but deliberately do not Unicode-normalize. Browsers pass
// the decoded fragment to getElementById verbatim; NFC and NFD are distinct ids.
function decodeFragment(value) {
  let decoded = value
  try {
    decoded = decodeURIComponent(decoded)
  } catch {
    // leave percent-escapes as written
  }
  return decoded
}

function stripSiteBase(targetPath) {
  if (siteBase === '/') return targetPath
  const withoutTrailingSlash = siteBase.slice(0, -1)
  if (targetPath === withoutTrailingSlash || targetPath === siteBase) return '/'
  return targetPath.startsWith(siteBase) ? `/${targetPath.slice(siteBase.length)}` : targetPath
}

function walk(dir, filter) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.vitepress' || entry.name === '.git') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full, filter))
    else if (filter(entry.name)) out.push(full)
  }
  return out
}

// A README.md in a docs folder is a note for editors that the site leaves out (srcExclude in
// .vitepress/config.ts): it is not a page, but names not used are still checked in it.
const noteFiles = walk(docsRoot, (n) => n === 'README.md')
const mdFiles = walk(docsRoot, (n) => n.endsWith('.md') && n !== 'README.md')
if (mdFiles.length === 0) {
  console.error(`No markdown files under ${docsRoot}`)
  process.exit(1)
}

// ---- page inventory -------------------------------------------------------
const pageIds = new Set() // route-like id, e.g. "setup", "internal/validation-install", "index"
for (const file of mdFiles) {
  const rel = path.relative(docsRoot, file).split(path.sep).join('/')
  pageIds.add(rel.replace(/\.md$/, ''))
}
const pageLocale = (id) => id === 'ko' || id.startsWith('ko/') ? 'ko' : 'en'
const withoutLocale = (id) => id.replace(/^ko(?:\/|$)/, '')
const isInternal = (id) => withoutLocale(id) === 'internal' || withoutLocale(id).startsWith('internal/')
const externalLink = (raw) => /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(raw)
const languageSwitch = (tag) => /\bhreflang\s*=\s*["'][^"']+["']/i.test(tag)

for (const id of pageIds) {
  const counterpart = pageLocale(id) === 'ko' ? withoutLocale(id) : `ko/${id}`
  if (!pageIds.has(counterpart)) errors.push(`locale: missing ${pageLocale(id) === 'ko' ? 'English' : 'Korean'} counterpart for ${id}`)
}

function targetPageId(fromId, raw) {
  const target = raw.split(/[?#]/)[0]
  if (!target) return fromId
  const joined = target.startsWith('/')
    ? stripSiteBase(target).replace(/^\//, '')
    : path.posix.join(path.posix.dirname(fromId), target)
  return joined.replace(/\.(?:md|html)$/, '').replace(/\/$/, '') || 'index'
}

// ---- anchors from built HTML ---------------------------------------------
const anchors = new Map() // route id -> Set(anchor)
const builtHtml = new Map() // route id -> html
let anchorsAvailable = false
if (fs.existsSync(distRoot)) {
  anchorsAvailable = true
  for (const file of walk(distRoot, (n) => n.endsWith('.html'))) {
    const rel = path.relative(distRoot, file).split(path.sep).join('/').replace(/\.html$/, '')
    const html = fs.readFileSync(file, 'utf8')
    const ids = new Set()
    for (const m of html.matchAll(/\sid="([^"]+)"/g)) ids.add(m[1])
    anchors.set(rel, ids)
    builtHtml.set(rel, html)
  }
} else {
  notes.push('dist not found; rendered page, audience and asset checks skipped (run the docs build first)')
}

// VitePress's same-page locale switch preserves the current fragment. Every
// English document heading therefore needs a reachable anchor in its Korean page.
if (anchorsAvailable) for (const id of pageIds) {
  if (pageLocale(id) !== 'en' || !builtHtml.has(id) || !anchors.has(`ko/${id}`)) continue
  for (const match of documentBody(builtHtml.get(id)).matchAll(/<h[1-6]\b[^>]*\bid="([^"]+)"/gi)) {
    if (!anchors.get(`ko/${id}`).has(match[1])) errors.push(`locale: ko/${id} is missing language-switch heading anchor ${match[1]}`)
  }
}

// ---- link check -----------------------------------------------------------
const linkRe = /\[[^\]]*\]\(([^)\s]+)\)/g
for (const file of mdFiles) {
  const rel = path.relative(docsRoot, file).split(path.sep).join('/')
  const fromId = rel.replace(/\.md$/, '')
  const body = fs.readFileSync(file, 'utf8')
  for (const [, name] of body.matchAll(/^#{1,6} .+ \{#([^}]+)\}[ \t]*$/gm)) {
    errors.push(`GitHub anchor: ${rel} uses a heading ID suffix for #${name}; use a named anchor before the heading`)
  }
  if (builtHtml.has(fromId)) {
    const rendered = documentBody(builtHtml.get(fromId))
    const ids = [...rendered.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1])
    const headings = new Set([...rendered.matchAll(/<h[1-6]\b[^>]*\sid="([^"]+)"/g)].map((match) => match[1]))
    for (const [, name] of body.matchAll(/^<a name="([a-z\d-]+)"><\/a>[ \t]*\r?\n(?:[ \t]*\r?\n)+#{1,6} /gm)) {
      if (!headings.has(name) || ids.filter((id) => id === name).length !== 1) {
        errors.push(`GitHub anchor: ${rel} must render #${name} as exactly one heading ID`)
      }
    }
  }
  const sourceLinks = [
    ...[...body.matchAll(linkRe)].map((match) => ({ raw: match[1], switchLocale: false })),
    ...[...body.matchAll(/^\s*\[[^\]]+\]:\s*<?([^\s>]+)/gm)].map((match) => ({ raw: match[1], switchLocale: false })),
    ...[...body.matchAll(/<a\s[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)].map((match) => ({ raw: match[1], switchLocale: languageSwitch(match[0]) }))
  ]
  for (const { raw, switchLocale } of sourceLinks) {
    if (externalLink(raw)) continue
    const anchor = raw.split('#')[1]
    let targetId = targetPageId(fromId, raw)
    if (targetId === '.') targetId = 'index'
    const candidates = [targetId, `${targetId}/index`, targetId.replace(/\/index$/, '')]
    const resolved = candidates.find((c) => pageIds.has(c))
    if (!isInternal(fromId) && isInternal(targetId)) {
      errors.push(`${rel}: user markdown has internal link -> ${raw}`)
    }
    if (!switchLocale && pageLocale(fromId) !== pageLocale(targetId)) {
      errors.push(`locale: ${rel} has cross-locale document link -> ${raw}`)
    }
    if (!resolved) {
      errors.push(`${rel}: dead internal link -> ${raw}`)
      continue
    }
    if (anchor && anchorsAvailable) {
      const routeCandidates = [resolved, `${resolved}/index`, resolved === 'index' ? '' : null].filter(Boolean)
      const ids = routeCandidates.map((r) => anchors.get(r)).find(Boolean)
      if (!ids) {
        errors.push(`${rel}: link ${raw} has no built page to check its anchor against`)
      } else if (!ids.has(decodeFragment(anchor))) {
        errors.push(`${rel}: dead anchor -> ${raw}`)
      }
    }
  }
}

function htmlLinks(html) {
  return [...html.matchAll(/<a\s[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
}

function documentBody(html) {
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)
  if (!main) return ''
  const start = main[1].search(/<div\b[^>]*\bclass="[^"]*\bvp-doc\b[^"]*"/i)
  return start === -1 ? '' : main[1].slice(start)
}

function htmlText(html) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
  return html.replace(/<!--[\s\S]*?-->|<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (raw, entity) => {
    if (entity[0] !== '#') return entities[entity] || raw
    const number = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
    return number <= 0x10ffff ? String.fromCodePoint(number) : raw
  }).replace(/\s+/g, ' ').trim()
}

// VitePress sidebar/config links are not present in markdown source. Validate
// every rendered internal page target, including links without fragments. Then
// check fragments against the actual rendered ids.
if (anchorsAvailable) {
  for (const id of pageIds) {
    if (!builtHtml.has(id)) errors.push(`build: markdown page ${id} has no built HTML`)
  }
  for (const id of builtHtml.keys()) {
    if (id === '404') continue
    if (!pageIds.has(id)) errors.push(`build: rendered page ${id} has no markdown source`)
  }

  const seenRenderedChecks = new Set()
  for (const [fromId, html] of builtHtml) {
    for (const m of html.matchAll(/<a\s[^>]*\bhref="([^"]+)"[^>]*>/gi)) {
      const raw = m[1]
      if (/^(https?:|mailto:|tel:|javascript:|\/\/)/i.test(raw)) continue
      const [targetWithQuery, anchor] = raw.split('#')
      const targetRaw = targetWithQuery.split('?')[0]
      let targetId
      if (!targetRaw) {
        targetId = fromId
      } else if (targetRaw.startsWith('/')) {
        const targetPath = stripSiteBase(targetRaw)
        targetId = targetPath.replace(/^\//, '').replace(/\.html$/, '').replace(/\/$/, '') || 'index'
      } else {
        targetId = path.posix.join(path.posix.dirname(fromId), targetRaw).replace(/\.html$/, '').replace(/\/$/, '')
      }
      // A relative link up to the docs root normalizes to '.', which is the
      // same page as '/' and '/index', rather than a literal dot route.
      if (targetId === '.' || targetId === '') targetId = 'index'
      // A fragment on a non-page static asset is not a document anchor. VitePress
      // pages use clean routes (or .html), so an extension is a narrow exclusion.
      const assetTarget = targetRaw.startsWith('/') ? stripSiteBase(targetRaw) : targetRaw
      if (assetTarget && assetTarget !== '/' && path.posix.extname(assetTarget) && !assetTarget.endsWith('.html')) continue
      const candidates = [targetId, `${targetId}/index`, targetId.replace(/\/index$/, '')]
      const resolved = candidates.find((candidate) => anchors.has(candidate))
      if (!resolved) {
        errors.push(`rendered link: dead internal page -> ${raw} (from ${fromId})`)
        continue
      }
      if (!anchor) continue
      const fragment = decodeFragment(anchor)
      const key = `${resolved}#${fragment}`
      if (seenRenderedChecks.has(key)) continue
      seenRenderedChecks.add(key)
      if (!anchors.get(resolved).has(fragment)) {
        errors.push(`rendered link: dead anchor -> ${raw} (target ${resolved})`)
      }
    }
  }

  // The top navigation may offer Internal and the language switch. Sidebar/body
  // document links retain locale, and user pages retain their audience boundary.
  for (const [fromId, html] of builtHtml) {
    if (fromId === '404') continue
    const sidebar = html.match(/<aside class="VPSidebar[\s\S]*?<\/aside>/)
    for (const [region, content] of [['sidebar', sidebar?.[0] || ''], ['body', documentBody(html)]]) {
      const leaked = new Set()
      const otherLocale = new Set()
      for (const m of htmlLinks(content)) {
        const raw = m[1]
        if (externalLink(raw) || raw.startsWith('#')) continue
        const target = raw.split(/[?#]/)[0]
        const targetId = targetPageId(fromId, raw)
        if (!isInternal(fromId) && isInternal(targetId)) leaked.add(raw)
        if (path.posix.extname(target) && !/\.(?:html|md)$/.test(target)) continue
        if (!languageSwitch(m[0]) && pageLocale(fromId) !== pageLocale(targetId)) otherLocale.add(raw)
      }
      for (const link of leaked) errors.push(`audience: user page ${fromId} has internal ${region} link -> ${link}`)
      for (const link of otherLocale) errors.push(`locale: page ${fromId} has cross-locale ${region} link -> ${link}`)
    }
  }

  // Verify root-relative static assets independently of page links. This includes
  // scripts, styles and images, and respects a non-root deployment base.
  const checkedAssets = new Set()
  for (const [fromId, html] of builtHtml) {
    for (const m of html.matchAll(/<([a-z][a-z\d-]*)\b[^>]*\b(href|src)="([^"]+)"[^>]*>/gi)) {
      const raw = m[3]
      if (!raw.startsWith('/') || raw.startsWith('//')) continue
      const target = raw.split(/[?#]/)[0]
      const asset = stripSiteBase(target)
      if (m[2].toLowerCase() !== 'src' && !asset.startsWith('/assets/') && (!path.posix.extname(asset) || asset.endsWith('.html'))) continue
      if (checkedAssets.has(raw)) continue
      checkedAssets.add(raw)
      if (siteBase !== '/' && !target.startsWith(siteBase)) {
        errors.push(`asset: root URL is outside base ${siteBase} -> ${raw} (from ${fromId})`)
      }
      const file = path.resolve(distRoot, `.${decodeFragment(asset)}`)
      const rel = path.relative(distRoot, file)
      if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        errors.push(`asset: missing built file -> ${raw} (from ${fromId})`)
      }
    }
  }

  const hashMapFile = path.join(distRoot, 'hashmap.json')
  if (!fs.existsSync(hashMapFile)) errors.push('build: hashmap.json is missing')
  else {
    try {
      const hashMap = JSON.parse(fs.readFileSync(hashMapFile, 'utf8'))
      for (const [page, hash] of Object.entries(hashMap)) {
        for (const suffix of ['js', 'lean.js']) {
          const asset = `${page}.${hash}.${suffix}`
          if (!fs.existsSync(path.join(distRoot, 'assets', asset))) errors.push(`build: hash map asset is missing -> ${asset}`)
        }
      }
    } catch (error) {
      errors.push(`build: cannot read hashmap.json -> ${error.message}`)
    }
  }
}

// ---- user-page leaks: task IDs and personal machine paths -----------------
const leakRe = /\b[A-Z]{2,6}-\d+\b|[A-Z]:[\\/]Users[\\/]|\/mnt\/[a-z]\/|\/home\/[a-z]|\/Users\/[A-Za-z]/g
for (const file of mdFiles) {
  const rel = path.relative(docsRoot, file).split(path.sep).join('/')
  const id = rel.replace(/\.md$/, '')
  if (isInternal(id)) continue
  const body = fs.readFileSync(file, 'utf8')
  for (const m of body.matchAll(leakRe)) {
    errors.push(`${rel}: user page contains a task ID or personal path -> ${m[0]}`)
  }
}

// ---- names not used ---------------------------------------------------------
// Names Paper Kit does not use: no docs page, README.md, INSTALL.md or AGENTS.md
// may name them, so no agent is led to them.
const retiredNames = [
  ['Company-wide Skills', /company-wide skills/i],
  ['operating contract', /operating[- ]contract/i],
  ['work-process', /work[- ]process/i],
  ['maintenance operator', /maintenance operator/i],
  ['Assign Agent Stacks', /assign agent stacks/i],
  ['Technology Researcher', /technology researcher/i],
  ['host-update', /host-update/i]
]
const retiredSources = [
  ...[...mdFiles, ...noteFiles].map((file) => [path.relative(docsRoot, file).split(path.sep).join('/'), file]),
  ...['README.md', 'INSTALL.md', 'AGENTS.md']
    .map((name) => [name, path.join(repoRoot, name)])
    .filter(([, file]) => fs.existsSync(file))
]
for (const [label, file] of retiredSources) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
  lines.forEach((line, index) => {
    for (const [name, pattern] of retiredNames) {
      if (pattern.test(line)) errors.push(`name not used: ${label}:${index + 1} names ${name}`)
    }
  })
}

// ---- report ---------------------------------------------------------------
const userPages = [...pageIds].filter((id) => !isInternal(id)).length
console.log(`docs root: ${docsRoot}`)
console.log(`base: ${siteBase}`)
console.log(`pages: ${userPages} user guide / ${pageIds.size - userPages} internal`)
console.log(`anchor check: ${anchorsAvailable ? 'enabled (built HTML ids)' : 'skipped'}`)
for (const note of notes) console.log(`note: ${note}`)
if (errors.length) {
  console.error(`\nFAIL (${errors.length})`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
console.log(
  anchorsAvailable
    ? '\nPASS: links and anchors resolve, sidebar/body links retain locale and user audience, built assets exist, no user-page leaks or names not used'
    : '\nPASS (partial): no dead internal links, user-page leaks or names not used; rendered checks need a build'
)
