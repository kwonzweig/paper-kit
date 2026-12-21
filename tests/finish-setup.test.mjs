// scripts/finish-setup.mjs: what has to be right before it installs the daily upkeep, and the result
// it writes once the first backup was restored.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { finishSetup } from '../scripts/finish-setup.mjs'
import { COMPANY, host, write } from './helpers/upkeep-host.mjs'

const run = promisify(execFile)
const [account] = JSON.parse(await readFile(new URL('../docs-site/vendors/setup-accounts.json', import.meta.url), 'utf8'))

async function fixture(t) {
  const h = await host(t)
  const asm = path.join(h.root, 'home', 'company-asm')
  const git = async (...args) => (await run('git', ['-C', asm, ...args])).stdout
  await write(path.join(asm, 'README.md'))
  await git('init', '-q', '-b', 'company')
  await git('remote', 'add', 'origin', 'https://github.com/example/asm.git')
  await git('remote', 'set-url', '--push', 'origin', 'no-push')
  const config = await write(path.join(h.base, 'setup.json'), JSON.stringify({ companyName: 'Moss: Games', purpose: 'Build games', accounts: [account.id] }))
  const state = {
    company: { id: COMPANY, name: 'Moss: Games', description: 'Build games', issuePrefix: 'MOS', status: 'active' },
    cao: { id: 'chief', role: 'ceo', status: 'idle', name: 'CAO', urlKey: 'cao', metadata: { agentStackManagerPackageId: 'cao' },
      runtimeConfig: { heartbeat: { enabled: false } } },
    ar: { id: 'hr', reportsTo: 'chief', status: 'idle', name: 'AI Resources', metadata: { agentStackManagerPackageId: 'ar' }, adapterConfig: { cwd: asm },
      runtimeConfig: { heartbeat: { enabled: true, intervalSec: 86400, skipTimerWhenNoActionableWork: false } } },
    asa: { id: 'audit', reportsTo: 'chief', status: 'idle', name: 'AI Slop Auditor', metadata: { agentStackManagerPackageId: 'asa' },
      permissions: { canCreateAgents: false },
      runtimeConfig: { heartbeat: { enabled: true, intervalSec: 86400, skipTimerWhenNoActionableWork: false } } },
    project: { id: 'project', companyId: COMPANY }, workspace: { isPrimary: true, cwd: asm },
    cleanup: { id: 'cleanup', title: 'Disk cleanup', status: 'paused', description: 'Name `Cleanup folders:` below.\n\n## Company-specific setup', triggers: [] },
  }
  const steps = []
  const answers = { [`/companies/${COMPANY}`]: () => state.company, [`/companies/${COMPANY}/agents`]: () => [state.cao, state.ar, state.asa],
    '/projects/project': () => state.project, '/projects/project/workspaces': () => [state.workspace],
    [`/companies/${COMPANY}/routines`]: () => [state.cleanup], '/routines/cleanup': () => state.cleanup }
  const dependencies = {
    api: async (method, route, body) => {
      if (method === 'GET') return answers[route]()
      if (method === 'PATCH' && route === '/routines/cleanup') return Object.assign(state.cleanup, body)
      if (method === 'PATCH' && route === '/routine-triggers/weekly') return Object.assign(state.cleanup.triggers[0], body)
      assert.deepEqual([method, route], ['POST', '/routines/cleanup/triggers'])
      state.cleanup.triggers.push(body)
    },
    exec: async (command, args) => (await run(command, args)).stdout,
    installUpkeep: async ({ root, company, drive, asm: checkout }) => { steps.push(['install', root, company, drive, checkout]); return { nextRunAt: '2035-01-05T00:00:00.000Z' } },
    check: async ({ drive }) => { steps.push(['restore', drive]); return { day: '2035-01-04' } },
  }
  const finish = (heartbeat, expectAsaHiring) => finishSetup({ config, root: h.root, company: COMPANY, project: 'project', asm, heartbeat, expectAsaHiring }, dependencies)
  return { h, asm, git, state, steps, dependencies, finish, resultFile: path.join(h.base, 'setup-result.json') }
}

test('installs the daily upkeep, restores its first backup and writes the result', async (t) => {
  const f = await fixture(t)
  await f.finish()
  // Drive and the shell take the folder name as it is, so it carries no slash or colon.
  assert.deepEqual(f.steps, [['install', f.h.root, COMPANY, 'drive:Paperclip/Moss- Games', f.asm], ['restore', 'drive:Paperclip/Moss- Games']])
  const result = JSON.parse(await readFile(f.resultFile, 'utf8'))
  assert.deepEqual(result.presets, ['CAO', 'AI Resources', 'AI Slop Auditor'])
  assert.deepEqual([result.status, result.companyUrl, result.caoUrl], ['ready', 'http://127.0.0.1:3100/MOS', 'http://127.0.0.1:3100/MOS/agents/cao'])
  assert.deepEqual([result.backup.folder, result.backup.restoredDay, result.backup.nextRunAt], ['Paperclip/Moss- Games', '2035-01-04', '2035-01-05T00:00:00.000Z'])
})

test('does nothing while the company differs from what was confirmed', async (t) => {
  for (const [change, reason] of [
    [({ state }) => { state.company.status = 'paused' }, /active/],
    [({ state }) => { state.company.name = 'Another' }, /confirmed name/],
    [({ state }) => { state.project.companyId = 'another' }, /ASM project/],
    [({ state }) => { state.workspace.isPrimary = false }, /primary workspace/],
    [({ state }) => { state.ar.reportsTo = null }, /report to CAO/],
    [({ state }) => { state.asa.reportsTo = 'hr' }, /report to CAO/],
    [({ state }) => { state.asa.status = 'paused' }, /enabled/],
    [({ state }) => { state.asa.metadata = {} }, /AI Slop Auditor/],
    [({ state }) => { delete state.asa.permissions }, /canCreateAgents/],
    [({ state }) => { state.asa.permissions.canCreateAgents = true }, /canCreateAgents/],
    [({ state }) => { state.cao.runtimeConfig.heartbeat.enabled = true }, /heartbeat/],
    [({ state }) => { state.ar.runtimeConfig.heartbeat.intervalSec = 3600 }, /heartbeat/],
    [({ state }) => { state.asa.runtimeConfig.heartbeat.enabled = false }, /heartbeat/],
    [({ state }) => { state.asa.runtimeConfig.heartbeat.skipTimerWhenNoActionableWork = true }, /heartbeat/],
    [({ state }) => { state.cao.status = 'paused' }, /enabled/],
    [({ state, asm }) => { state.ar.adapterConfig.cwd = path.dirname(asm) }, /working folder/],
    [({ state }) => { delete state.ar.adapterConfig }, /working folder/],
    [({ git }) => git('branch', '-m', 'company', 'main'), /on main.*switch -c company/],
    [({ git }) => git('remote', 'set-url', '--push', 'origin', 'https://github.com/example/asm.git'), /set-url --push origin no-push/],
  ]) {
    const f = await fixture(t)
    await change(f)
    await assert.rejects(f.finish(), reason)
    assert.deepEqual(f.steps, [])
    assert.equal(f.state.cleanup.status, 'paused')
    await assert.rejects(readFile(f.resultFile), { code: 'ENOENT' })
  }
})

test('a recorded ASA hiring grant is verified without granting it', async (t) => {
  const f = await fixture(t)
  await assert.rejects(f.finish([], true), /canCreateAgents/)
  assert.equal(f.state.asa.permissions.canCreateAgents, false)
  assert.deepEqual(f.steps, [])
  f.state.asa.permissions.canCreateAgents = true
  await f.finish([], true)
  assert.equal(f.state.asa.permissions.canCreateAgents, true)
})

test('the setup check verifies explicit user timer choices without changing them', async (t) => {
  const f = await fixture(t)
  f.state.ar.runtimeConfig.heartbeat.enabled = false
  f.state.asa.runtimeConfig.heartbeat.intervalSec = 7200
  await assert.rejects(f.finish(['ar=off', 'asa=3600']), /heartbeat/)
  await f.finish(['ar=off', 'asa=7200'])
  assert.equal(f.state.ar.runtimeConfig.heartbeat.enabled, false)
  assert.equal(f.state.asa.runtimeConfig.heartbeat.intervalSec, 7200)
})

test('turns the weekly cleanup on once, in the home of the company\'s runs', async (t) => {
  const f = await fixture(t)
  await f.finish()
  await f.finish()
  assert.equal(f.state.cleanup.status, 'active')
  assert.deepEqual(f.state.cleanup.triggers.map((trigger) => trigger.cronExpression), ['0 10 * * 0'])
  assert.ok(f.state.cleanup.description.endsWith(`## Company-specific setup\n\nCleanup folders: ${path.join(f.h.root, 'home')}`))
})

test('writes no result when the first backup cannot be restored', async (t) => {
  const f = await fixture(t)
  f.dependencies.check = async () => { throw new Error('The backup holds no company.') }
  await assert.rejects(f.finish(), /holds no company/)
  await assert.rejects(readFile(f.resultFile), { code: 'ENOENT' })
})

test('does not certify ASM when an additional push URL can reach the upstream', async (t) => {
  const f = await fixture(t)
  await f.git('remote', 'set-url', '--add', '--push', 'origin', 'git@github.com:example/asm.git')
  await assert.rejects(f.finish(), /no-push/)
  assert.deepEqual(f.steps, [])
})

test('re-enables a paused cleanup schedule without replacing its time or adding a duplicate', async (t) => {
  const f = await fixture(t)
  const trigger = { id: 'weekly', kind: 'schedule', cronExpression: '0 12 * * 0', enabled: false }
  f.state.cleanup.triggers.push({ ...trigger })
  await f.finish()
  assert.deepEqual(f.state.cleanup.triggers, [{ ...trigger, enabled: true }])
})
