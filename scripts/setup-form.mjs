import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { lstat, mkdir, readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { RequestError, httpUrl, invalid, maxSetupBytes, normalizeSetupChoices, record, setupFileJson, text } from './setup-config.mjs'
import { installPair, readPrivateJson, writePrivateOnce } from './setup-runner.mjs'

const installHeader = 'x-paper-kit-install'
const host = '127.0.0.1'
const accounts = JSON.parse(readFileSync(new URL('../docs-site/vendors/setup-accounts.json', import.meta.url), 'utf8'))
const accountIds = accounts.map(account => account.id)
const webRoot = fileURLToPath(new URL('../setup/', import.meta.url))
const routes = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/setup.css', 'setup.css'],
  ['/setup.js', 'setup.js'],
  ['/setup/', 'index.html'],
  ['/setup/index.html', 'index.html'],
  ['/setup/setup.css', 'setup.css'],
  ['/setup/setup.js', 'setup.js']
])
const mediaTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2']
])
const assetRoute = /^\/(?:setup\/)?(assets\/[\w.-]+(?:\/[\w.-]+)*)$/
export function normalizeConfig(value) {
  return normalizeSetupChoices(value, accountIds)
}

async function state(configFile, resultFile, pair) {
  const config = await readConfig(configFile)
  const operatorResult = () => readResult(resultFile, config)
  const result = config ? await (pair ? pair.result(operatorResult) : operatorResult()) : null
  return { config, result, accounts }
}

async function readConfig(file) {
  const saved = await readPrivateJson(file)
  if (saved === null) return null
  try {
    return normalizeConfig(saved)
  } catch {
    throw new Error('Invalid saved setup choices')
  }
}

function timestamp(value, field) {
  const date = text(value, field, 40)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(date) ||
    !Number.isFinite(Date.parse(date))) invalid(field)
  return date
}

async function readResult(file, config) {
  try {
    const input = await readPrivateJson(file)
    if (!input) return null
    const { status } = input
    if (!['waiting', 'ready', 'needs-attention'].includes(status)) invalid('status')
    const ready = status === 'ready'
    if ((ready || input.companyName !== undefined) && input.companyName !== config.companyName) invalid('companyName')
    const result = { status }
    for (const field of ['companyUrl', 'caoUrl']) {
      if (ready || input[field] != null) result[field] = httpUrl(input[field], field).href
    }
    if (ready || input.asmWorkspace != null) result.asmWorkspace = text(input.asmWorkspace, 'asmWorkspace', 2048)
    if (ready || input.presets != null) {
      if (!Array.isArray(input.presets) || !input.presets.length || input.presets.length > 30) invalid('presets')
      result.presets = input.presets.map(preset => text(preset, 'presets', 256))
    }
    if (ready || input.backup != null) {
      const backup = record(input.backup, 'backup')
      result.backup = {}
      if (ready || backup.folder != null) result.backup.folder = text(backup.folder, 'backup.folder', 512)
      for (const field of ['nextRunAt', 'verifiedAt']) {
        if (ready || backup[field] != null) result.backup[field] = timestamp(backup[field], `backup.${field}`)
      }
    }
    if (input.message != null) result.message = text(input.message, 'message', 2000, true)
    return result
  } catch {
    return { status: 'needs-attention', message: 'invalid-operator-result' }
  }
}

async function confirm(file, config) {
  const contents = setupFileJson(config)
  const expected = JSON.stringify(config)
  const saved = await readConfig(file)
  if (saved !== null) {
    if (JSON.stringify(saved) !== expected) throw new RequestError(409, 'already-confirmed')
    return
  }

  if (!await writePrivateOnce(file, contents) && JSON.stringify(await readConfig(file)) !== expected) {
    throw new RequestError(409, 'already-confirmed')
  }
}

async function requestConfig(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'expected-json')
  }
  if (Number(request.headers['content-length']) > maxSetupBytes) throw new RequestError(413, 'request-too-large')
  let size = 0
  const chunks = []
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxSetupBytes) throw new RequestError(413, 'request-too-large')
    chunks.push(chunk)
  }
  let input
  try {
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    throw new RequestError(400, 'invalid-json')
  }
  return normalizeConfig(input)
}

function send(response, code, type, body) {
  response.writeHead(code, { 'content-type': type })
  response.end(body)
}

function json(response, code, value) {
  send(response, code, 'application/json; charset=utf-8', JSON.stringify(value))
}

async function serveStatic(response, route) {
  const filename = routes.get(route) ?? assetRoute.exec(route)?.[1]
  const type = filename && mediaTypes.get(path.extname(filename))
  if (!type || filename.split('/').some(segment => segment === '.' || segment === '..')) {
    throw new RequestError(404, 'not-found')
  }
  try {
    const root = await realpath(webRoot)
    const target = path.join(root, filename)
    if (await realpath(target) !== target) throw new RequestError(404, 'not-found')
    send(response, 200, type, await readFile(target))
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') throw new RequestError(404, 'not-found')
    throw error
  }
}

function authorizePairedRequest(request, response, pair) {
  if (request.headers.origin !== 'null') throw new RequestError(403, 'forbidden')
  response.setHeader('access-control-allow-origin', 'null')
  response.setHeader('vary', 'Origin')
  if (request.method === 'OPTIONS') {
    const method = request.headers['access-control-request-method']
    const headers = (request.headers['access-control-request-headers'] ?? '').toLowerCase()
      .split(',').map(header => header.trim())
    if (!['GET', 'POST'].includes(method) || !headers.includes(installHeader) ||
      headers.some(header => ![installHeader, 'content-type'].includes(header))) {
      throw new RequestError(403, 'forbidden')
    }
    response.setHeader('access-control-allow-methods', 'GET, POST')
    response.setHeader('access-control-allow-headers', 'Content-Type, X-Paper-Kit-Install')
    if (request.headers['access-control-request-private-network'] === 'true') {
      response.setHeader('access-control-allow-private-network', 'true')
    }
    response.writeHead(204).end()
    return false
  }
  if (!pair.authenticates(request.headers[installHeader])) throw new RequestError(403, 'forbidden')
  return true
}

async function handleRequest(request, response, { origin, configFile, resultFile, pair }) {
  response.setHeader('cache-control', 'no-store')
  response.setHeader('x-content-type-options', 'nosniff')
  response.setHeader('referrer-policy', 'no-referrer')
  response.setHeader('content-security-policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")

  try {
    if (`http://${request.headers.host}` !== origin) throw new RequestError(403, 'forbidden')
    const route = request.url.split('?')[0]
    if (pair) {
      if (route !== '/api/setup') throw new RequestError(404, 'not-found')
      if (!authorizePairedRequest(request, response, pair)) return
    } else if ((request.headers.origin !== undefined && request.headers.origin !== origin) ||
      request.headers['sec-fetch-site'] === 'cross-site') {
      throw new RequestError(403, 'forbidden')
    }
    if (route === '/api/setup') {
      if (request.method === 'POST') {
        if (!pair && request.headers.origin !== origin) throw new RequestError(403, 'forbidden')
        await confirm(configFile, await requestConfig(request))
        if (pair) await pair.launch()
      } else if (request.method !== 'GET') {
        response.setHeader('allow', 'GET, POST')
        throw new RequestError(405, 'method-not-allowed')
      }
      json(response, 200, await state(configFile, resultFile, pair))
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('allow', 'GET, HEAD')
      throw new RequestError(405, 'method-not-allowed')
    }
    await serveStatic(response, route)
  } catch (error) {
    if (error instanceof RequestError) {
      if (error.status === 413) response.setHeader('connection', 'close')
      json(response, error.status, { error: error.message, field: error.field })
    } else {
      json(response, 500, { error: 'setup-file-error' })
    }
  }
}

async function writePortableForm(file, language, endpoint, token) {
  const [template, css, app] = await Promise.all(
    ['index.html', 'setup.css', 'setup.js'].map(name => readFile(path.join(webRoot, name), 'utf8')))
  const data = JSON.stringify({ accounts, language, endpoint, token }).replaceAll('<', '\\u003c')
  const cssBody = '\n' + css.replaceAll('\r\n', '\n') + '\n'
  const scriptBody = '\n' + app.replaceAll('\r\n', '\n').replace(/<\/script/gi, '<\\/script') + '\n'
  const scriptHash = createHash('sha256').update(scriptBody).digest('base64')
  const cssHash = createHash('sha256').update(cssBody).digest('base64')
  const policy = `default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'sha256-${cssHash}'; connect-src ${endpoint}; base-uri 'none'; form-action 'none'`
  const html = template
    .replace('<link rel="stylesheet" href="./setup.css">', () =>
      `<meta http-equiv="Content-Security-Policy" content="${policy}">\n<style>${cssBody}</style>`)
    .replace('<script src="./setup.js" defer></script>', '')
    .replace('</body>', () => '<script type="application/json" id="portable-setup">' + data + '</script>\n' +
      '<script type="module">' + scriptBody + '</script>\n</body>')
  if (await writePrivateOnce(file, html)) return
  const details = await lstat(file)
  if (!details.isFile() || details.size !== Buffer.byteLength(html) || await readFile(file, 'utf8') !== html) {
    throw new Error('Choose an unused HTML path for this setup form.')
  }
}

async function main() {
  const usage = [
    'Usage: node scripts/setup-form.mjs --html <file.html> --config <private-setup.json>',
    '       --runner <private-runner.json> --port <port> [--result <path>] [--lang ko|en]',
    '       node scripts/setup-form.mjs --config <private-setup.json> [--port 0] [--result <path>]'
  ].join('\n')
  const { values } = parseArgs({ options: {
    config: { type: 'string' }, result: { type: 'string' }, port: { type: 'string' }, help: { type: 'boolean' },
    html: { type: 'string' }, lang: { type: 'string' }, runner: { type: 'string' }
  } })
  if (values.help) {
    console.log(usage)
    return
  }

  const paired = values.html !== undefined
  const port = Number(values.port ?? '0')
  if (!values.config?.trim() || values.result === '' || !/^\d+$/.test(values.port ?? '0') || port > 65535 ||
    (paired && (!/\.html$/i.test(values.html) || !values.runner?.trim() || port === 0)) ||
    (!paired && (values.lang !== undefined || values.runner !== undefined)) ||
    (values.lang !== undefined && !['ko', 'en'].includes(values.lang))) throw new Error(usage)

  async function resolvedDirectory(directory) {
    try {
      return await realpath(directory)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      const parent = path.dirname(directory)
      if (parent === directory) throw error
      return path.join(await resolvedDirectory(parent), path.basename(directory))
    }
  }
  async function resolvedFile(value) {
    const absolute = path.resolve(value)
    return path.join(await resolvedDirectory(path.dirname(absolute)), path.basename(absolute))
  }
  const configFile = await resolvedFile(values.config)
  const resultFile = await resolvedFile(values.result ?? path.join(path.dirname(configFile), 'setup-result.json'))
  const htmlFile = paired ? await resolvedFile(values.html) : null
  const runnerFile = paired ? await resolvedFile(values.runner) : null
  const pairFile = paired ? configFile + '.pair' : null
  const launchFile = paired ? configFile + '.launch' : null
  const files = [configFile, resultFile, htmlFile, runnerFile, pairFile, launchFile].filter(Boolean)
  const unique = new Set(files.map(file => process.platform === 'win32' ? file.toLowerCase() : file))
  if (unique.size !== files.length) throw new Error('Choose different paths for the setup files.')

  const staticDir = await realpath(webRoot)
  for (const file of files) {
    const relative = path.relative(staticDir, file)
    if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
      throw new Error('Choose setup file paths outside the setup web directory.')
    }
  }
  await mkdir(path.dirname(configFile), { recursive: true, mode: 0o700 })
  const pair = paired ? await installPair({ configFile, resultFile, runnerFile, pairFile, launchFile, port }) : null
  const server = createServer({ requestTimeout: 15_000 }, (request, response) => {
    const origin = `http://${host}:${server.address().port}`
    void handleRequest(request, response, { origin, configFile, resultFile, pair })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })
  const origin = `http://${host}:${server.address().port}`
  try {
    if (pair) await writePortableForm(htmlFile, values.lang ?? null, origin + '/api/setup', pair.token)
  } catch (error) {
    server.close()
    throw error
  }
  console.log(origin + '/')
  if (pair) console.log(htmlFile)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.field ? error.message + ': ' + error.field : error.message)
    process.exitCode = 1
  })
}
