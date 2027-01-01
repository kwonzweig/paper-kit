import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout } from 'node:timers/promises'
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { normalizeConfig } from '../scripts/setup-form.mjs'
import { unusedPorts } from './helpers/ports.mjs'

const script = fileURLToPath(new URL('../scripts/setup-form.mjs', import.meta.url))

test('a team folder works where browsers provide the URL constructor alone', () => {
  const parse = URL.parse
  try {
    URL.parse = undefined
    const teamPackage = 'https://github.com/example/studio/tree/main/team'
    assert.equal(normalizeConfig({ companyName: 'Studio', purpose: 'Design games', accounts: [{ name: 'Studio account' }],
      teamPackage }).teamPackage, teamPackage)
  } finally {
    URL.parse = parse
  }
})

test('a config too large to reopen is rejected before confirmation', async t => {
  const setup = await fixture(t)
  const accounts = Array.from({ length: 900 }, (_, i) => ({ name: 'Team account ' + i }))
  const choices = { ...setup.submission, accounts }
  assert.ok(Buffer.byteLength(JSON.stringify(choices)) < 32 * 1024)
  assert.ok(Buffer.byteLength(JSON.stringify(choices, null, 2)) > 32 * 1024)
  assert.equal((await setup.submit(choices)).status, 413)
  assert.equal((await setup.state()).config, null)
})

async function startServer(t, args) {
  const child = spawn(process.execPath, [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
  const exit = once(child, 'exit')
  async function stop() { child.kill(); await exit }
  t.after(stop)
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
  const lines = createInterface({ input: child.stdout })
  const address = await Promise.race([
    once(lines, 'line').then(([line]) => line),
    exit.then(([code]) => { throw new Error(`Server exited with ${code}: ${stderr}`) })
  ])
  return { origin: new URL(address).origin, stop }
}

test('a paired desktop form authorizes one runner invocation and reconnects after restart', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'paper-kit-html-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const port = String((await unusedPorts(1))[0])
  const htmlFile = path.join(root, 'Setup form.html')
  const configFile = path.join(root, 'choices.json')
  const resultFile = path.join(root, 'result.json')
  const runnerFile = path.join(root, 'runner.json')
  const promptFile = path.join(root, 'prompt.txt')
  const stub = path.join(root, 'agent.mjs')
  await writeFile(stub, `
    import { appendFile, writeFile } from 'node:fs/promises'
    let input = ''
    for await (const chunk of process.stdin) input += chunk
    await appendFile(process.argv[2], input + '\\nEND\\n')
    await writeFile(process.argv[3], JSON.stringify({ status: 'waiting' }))
  `)
  await writeFile(runnerFile, JSON.stringify({ command: process.execPath, args: [stub, promptFile, resultFile] }))
  const args = ['--html', htmlFile, '--config', configFile, '--runner', runnerFile,
    '--result', resultFile, '--port', port, '--lang', 'ko']
  const first = await startServer(t, args)
  const html = await readFile(htmlFile, 'utf8')
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=|<link\b[^>]*\brel="stylesheet"/i)
  const data = JSON.parse(html.match(/<script type="application\/json" id="portable-setup">([\s\S]*?)<\/script>/)[1])
  assert.equal(data.language, 'ko')
  assert.ok(data.accounts.length)
  assert.equal(data.endpoint, first.origin + '/api/setup')
  assert.match(data.token, /^[A-Za-z0-9_-]{43}$/)
  const headers = { origin: 'null', 'X-Paper-Kit-Install': data.token }
  const preflight = await fetch(data.endpoint, { method: 'OPTIONS', headers: {
    origin: 'null', 'access-control-request-method': 'POST',
    'access-control-request-headers': 'content-type,x-paper-kit-install',
    'access-control-request-private-network': 'true'
  } })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'null')
  assert.equal(preflight.headers.get('access-control-allow-private-network'), 'true')
  const state = async () => (await fetch(data.endpoint, { headers })).json()
  const choices = { companyName: 'Field Studio', purpose: 'Ship a game every Friday',
    accounts: [{ name: 'Studio AI' }] }
  const submit = (value, changes = {}) => fetch(data.endpoint, { method: 'POST',
    headers: { ...headers, 'content-type': 'application/json', ...changes }, body: JSON.stringify(value) })
  assert.equal((await state()).config, null)
  assert.equal((await fetch(data.endpoint, { headers: { origin: 'null' } })).status, 403)
  assert.equal((await fetch(data.endpoint, { headers: { ...headers, origin: first.origin } })).status, 403)
  assert.equal((await fetch(first.origin)).status, 404)
  assert.equal((await submit(choices, { origin: 'https://example.org' })).status, 403)
  assert.equal((await submit(choices, { 'X-Paper-Kit-Install': 'wrong' })).status, 403)
  assert.equal((await submit({ ...choices, purpose: ' ' })).status, 400)
  await assert.rejects(stat(configFile), { code: 'ENOENT' })
  await assert.rejects(stat(promptFile), { code: 'ENOENT' })
  const replies = await Promise.all([submit(choices), submit(choices)])
  assert.deepEqual(replies.map(reply => reply.status), [200, 200])
  assert.equal((await replies[0].json()).config.companyName, choices.companyName)
  for (let i = 0; i < 100 && (await state()).result?.status !== 'needs-attention'; i++) await setTimeout(25)
  assert.deepEqual((await state()).result, { status: 'needs-attention', message: 'runner-no-result' })
  const prompt = await readFile(promptFile, 'utf8')
  // The agent starts at step 2 and can miss the instructions above step 1.
  assert.ok(prompt.includes('AGENTS.md#external-tools'))
  // On macOS the temporary directory is reached through /var -> /private/var.
  assert.ok(prompt.includes(JSON.stringify(await realpath(configFile))))
  assert.ok(prompt.includes(JSON.stringify(await realpath(resultFile))))
  assert.ok(!prompt.includes(choices.purpose))
  assert.equal(prompt.split('\nEND\n').length, 2)
  await writeFile(resultFile, JSON.stringify({ status: 'needs-attention', message: 'Open the test sign-in page.' }))
  await first.stop()
  await startServer(t, args)
  assert.equal(await readFile(htmlFile, 'utf8'), html)
  assert.equal((await submit(choices)).status, 200)
  assert.equal((await submit({ ...choices, purpose: 'A different plan' })).status, 409)
  assert.deepEqual((await state()).result, { status: 'needs-attention', message: 'Open the test sign-in page.' })
  assert.equal(await readFile(promptFile, 'utf8'), prompt)
})

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'paper-kit-setup-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const configPath = path.join(root, 'setup.json')
  const resultPath = path.join(root, 'setup-result.json')
  async function launch() {
    const { origin } = await startServer(t, ['--config', configPath, '--port', '0'])
    const state = () => fetch(origin + '/api/setup').then(response => response.json())
    const submit = (config, headers = {}) => fetch(origin + '/api/setup', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(config)
    })
    return { origin, state, submit }
  }
  const first = await launch()
  const initial = await first.state()
  assert.equal(initial.config, null)
  assert.equal(initial.result, null)
  assert.ok(initial.accounts.length > 0)
  for (const account of initial.accounts) {
    assert.ok(account.id && account.label.en && account.label.ko)
    assert.ok(account.description.en && account.description.ko)
  }
  const submission = {
    companyName: 'Example Studio',
    purpose: 'Build a game',
    accounts: [initial.accounts[0].id],
    teamPackage: null
  }
  return { ...first, launch, configPath, resultPath, submission }
}

test('the form persists a private first confirmation and rereads it after restart', async t => {
  const setup = await fixture(t)
  const page = await fetch(setup.origin + '/?lang=ko')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.match(await page.text(), /<html/i)
  const style = await fetch(setup.origin + '/setup.css')
  assert.equal(style.status, 200)
  assert.match(style.headers.get('content-type'), /^text\/css/)
  const saved = await setup.submit(setup.submission)
  assert.equal(saved.status, 200)
  const { config, result } = await saved.json()
  assert.deepEqual(config, setup.submission)
  assert.equal(result, null)
  assert.deepEqual(JSON.parse(await readFile(setup.configPath, 'utf8')), setup.submission)
  if (process.platform !== 'win32') assert.equal((await stat(setup.configPath)).mode & 0o777, 0o600)
  const revisit = await setup.launch()
  assert.deepEqual((await revisit.state()).config, setup.submission)
  assert.equal((await revisit.submit(setup.submission)).status, 200)
  assert.equal((await revisit.submit({ ...setup.submission, purpose: 'A different plan' })).status, 409)
  assert.deepEqual((await setup.state()).config, setup.submission)
})

test('different concurrent confirmations across servers yield one winner', async t => {
  const setup = await fixture(t)
  const second = await setup.launch()
  const different = { ...setup.submission, companyName: 'Another Studio' }
  const replies = await Promise.all([setup.submit(setup.submission), second.submit(different)])
  assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 409])
  const winner = await replies.find(reply => reply.ok).json()
  assert.deepEqual((await second.state()).config, winner.config)
})

test('config requests check origin, host, media type, and structured input', async t => {
  const setup = await fixture(t)
  assert.equal((await setup.submit(setup.submission, { origin: 'https://example.org' })).status, 403)
  assert.equal((await setup.submit(setup.submission, { 'content-type': 'text/plain' })).status, 415)
  const address = new URL(setup.origin)
  const rebound = await new Promise((resolve, reject) => {
    http.get(setup.origin + '/api/setup', { headers: { host: `example.org:${address.port}` } }, response => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject)
  })
  assert.equal(rebound, 403)
  for (const changes of [
    { accounts: [] },
    { accounts: ['unknown'] },
    { accounts: [{ name: ' ' }] },
    { accounts: [{ name: 'x'.repeat(121) }] },
    { accounts: [{ name: 'Example\nAI' }] },
    { accounts: [{ name: 'Example AI' }, { name: ' example AI ' }] },
    { accounts: [{ name: 'Example AI', credential: 'secret' }] },
    { accounts: [{ name: 'Example AI', command: 'shell' }] },
    { purpose: '' },
    { teamPackage: 'https://github.com.example.org/owner/repo/tree/main/team' },
    { teamPackage: 'https://github.com/owner/repo/blob/main/package.yaml' },
    { password: 'unexpected-field' }
  ]) assert.equal((await setup.submit({ ...setup.submission, ...changes })).status, 400)
  assert.equal((await setup.state()).config, null)
  assert.equal((await fetch(setup.origin + '/setup-result.json')).status, 404)
})

test('only imported operator evidence can report readiness', async t => {
  const setup = await fixture(t)
  const result = {
    status: 'ready',
    companyUrl: 'http://127.0.0.1:3100/companies/example',
    caoUrl: 'http://127.0.0.1:3100/example/agents/cao',
    asmWorkspace: 'http://127.0.0.1:4100/workspaces/example',
    presets: ['CAO', 'AI Resources'],
    backup: {
      folder: 'Paperclip/Example Studio',
      nextRunAt: '2026-11-20T07:00:00-06:00',
      verifiedAt: '2026-11-19T20:00:00Z'
    },
    message: 'Both agent and backup checks passed.'
  }
  await writeFile(setup.resultPath, JSON.stringify({ ...result, companyName: setup.submission.companyName }))
  assert.equal((await setup.state()).result, null)
  await setup.submit(setup.submission)
  assert.deepEqual((await setup.state()).result, result)
  await writeFile(setup.resultPath, JSON.stringify(result))
  assert.equal((await setup.state()).result.status, 'needs-attention')
  await writeFile(setup.resultPath, JSON.stringify({ ...result, companyName: 'Another Studio' }))
  assert.equal((await setup.state()).result.status, 'needs-attention')
  await writeFile(setup.resultPath, JSON.stringify({ ...result, companyName: setup.submission.companyName, companyUrl: 'javascript:alert(1)' }))
  const invalid = (await setup.state()).result
  assert.equal(invalid.status, 'needs-attention')
  assert.equal(invalid.companyUrl, undefined)

  await writeFile(setup.resultPath, JSON.stringify({ ...result, companyName: setup.submission.companyName }))
  await writeFile(setup.configPath, JSON.stringify({ ...setup.submission, companyName: 'Replacement Studio' }))
  const repurposed = await setup.state()
  assert.equal(repurposed.config.companyName, 'Replacement Studio')
  assert.equal(repurposed.result.status, 'needs-attention')
})

test('a valid optional team folder and multiline purpose can be confirmed', async t => {
  const setup = await fixture(t)
  const submission = {
    ...setup.submission,
    purpose: 'Build a game.\nPublish the playable demo.',
    teamPackage: 'https://github.com/owner/repo/tree/main/team'
  }
  const saved = await setup.submit(submission)
  assert.deepEqual((await saved.json()).config, submission)
  assert.equal(saved.status, 200)
})

test('custom account routes can be confirmed without any catalog selection', async t => {
  const setup = await fixture(t)
  const submission = {
    ...setup.submission,
    accounts: [{ name: '  Example AI (work)' }, { name: 'Example AI (research)' }]
  }
  const expected = [{ name: 'Example AI (work)' }, { name: 'Example AI (research)' }]
  const saved = await setup.submit(submission)
  assert.equal(saved.status, 200)
  assert.deepEqual((await saved.json()).config.accounts, expected)
  const revisit = await setup.launch()
  assert.deepEqual((await revisit.state()).config.accounts, expected)
})
