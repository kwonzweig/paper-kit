// scripts/run-homes.mjs removes the agent homes that ended runs left in a company's folder, and
// nothing else.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { processText, removeEndedRunHomes } from '../scripts/run-homes.mjs'
import { COMPANY, DAY, exists, write } from './helpers/upkeep-host.mjs'

const NOW = Date.parse('2026-12-15T12:00:00Z')
const AGENT = '66666666-7777-4888-8999-aaaaaaaaaaaa'
const digest = (n) => String(n).repeat(64).slice(0, 64)

async function age(target, days) {
  const time = new Date(NOW - days * DAY)
  await fs.lutimes(target, time, time)
}

/** Ages a folder and everything in it, deepest first so a parent keeps its own time. */
async function ageTree(dir, days) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await ageTree(full, days)
    else await age(full, days)
  }
  await age(dir, days)
}

async function instance(t) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'paper-kit-run-homes-')))
  t.after(() => fs.rm(base, { recursive: true, force: true }))
  const folder = path.join(base, 'instance'), company = path.join(folder, 'companies', COMPANY)
  const runs = path.join(company, 'agent-home', 'skill-runtimes', AGENT)
  const clean = (text = '') => removeEndedRunHomes({ folder, company: COMPANY, now: NOW, processes: async () => text })
  return { base, folder, company, runs, clean }
}

/**
 * A home like the one an agent adapter makes for a run. Its auth.json links to the run's temporary
 * sign-in file, which is gone once the run ended; a home that later runs reuse keeps a file of its own.
 */
async function runHome(i, n, days, signIn = 'ended', runs = i.runs) {
  const home = path.join(runs, digest(n))
  await write(path.join(home, 'sessions', 'session.jsonl'), 'x'.repeat(100))
  if (signIn === 'file') {
    await write(path.join(home, 'auth.json'), '{}')
  } else {
    const target = path.join(i.base, 'sign-ins', `run-${n}`, 'auth.json')
    if (signIn === 'running') await write(target, '{}')
    await fs.symlink(target, path.join(home, 'auth.json'))
  }
  await ageTree(home, days)
  return home
}

test('removes only homes of ended runs that nothing changed for a day or uses', async (t) => {
  const i = await instance(t)
  const ended = await runHome(i, 1, 3)
  const fresh = await runHome(i, 2, 3)
  await age(path.join(fresh, 'sessions', 'session.jsonl'), 0.1)
  const used = await runHome(i, 3, 3)
  const running = await runHome(i, 4, 3, 'running')
  const reused = await runHome(i, 5, 30, 'file')
  const other = path.join(i.runs, 'not-a-digest')
  await fs.mkdir(other)
  await ageTree(other, 30)
  const result = await i.clean(`AGENT_HOME=/another/way/to/${path.basename(used)}/sessions`)
  assert.equal(result.removed, 1)
  assert.equal(result.kept, 4)
  assert.ok(result.bytes >= 100)
  assert.equal(await exists(ended), false)
  for (const home of [fresh, used, running, reused, other]) assert.ok(await exists(home), home)
})

test('removes a link inside a home without following it', async (t) => {
  const i = await instance(t)
  const kept = await write(path.join(i.base, 'outside', 'keep.txt'), 'keep')
  const home = await runHome(i, 5, 3)
  await fs.symlink(path.dirname(kept), path.join(home, 'skills'))
  await ageTree(home, 3)
  assert.equal((await i.clean()).removed, 1)
  assert.equal(await exists(home), false)
  assert.equal(await fs.readFile(kept, 'utf8'), 'keep')
})

test('follows no link that stands for the company folder or a folder of homes', async (t) => {
  for (const linked of ['company', 'kind']) {
    const i = await instance(t)
    const elsewhere = path.join(i.base, 'elsewhere')
    const link = linked === 'company' ? i.company : path.dirname(i.runs)
    const home = await runHome(i, 7, 3, 'ended', path.join(elsewhere, path.relative(link, i.runs)))
    await fs.mkdir(path.dirname(link), { recursive: true })
    await fs.symlink(elsewhere, link)
    assert.equal((await i.clean()).removed, 0, linked)
    assert.ok(await exists(home), linked)
  }
})

test('touches no other company, and refuses a company that is not an ID', async (t) => {
  const i = await instance(t)
  const theirs = await runHome(i, 6, 30, 'ended', path.join(i.folder, 'companies', '99999999-2222-4333-8444-555555555555', 'agent-home', 'skill-runtimes', AGENT))
  assert.equal((await i.clean()).removed, 0)
  assert.ok(await exists(theirs))
  await assert.rejects(removeEndedRunHomes({ folder: i.folder, company: '../other' }), /must be its ID/)
})

test('removes nothing when it cannot list the processes', async (t) => {
  const i = await instance(t)
  const home = await runHome(i, 8, 3)
  await assert.rejects(removeEndedRunHomes({ folder: i.folder, company: COMPANY, now: NOW, processes: async () => { throw new Error('no list') } }), /no list/)
  assert.ok(await exists(home))
})

test('reads the working folder, command and environment of this user\'s processes', { skip: process.platform !== 'linux' }, async (t) => {
  const { base } = await instance(t)
  await write(path.join(base, 'proc', '101', 'environ'), 'AGENT_HOME=/homes/one\0PATH=/bin\0')
  await write(path.join(base, 'proc', '101', 'cmdline'), 'agent\0--home\0/homes/two\0')
  await fs.symlink('/homes/three', path.join(base, 'proc', '101', 'cwd'))
  await write(path.join(base, 'proc', 'uptime'), '/homes/four')
  const text = await processText({ platform: 'linux', procRoot: path.join(base, 'proc') })
  for (const name of ['one', 'two', 'three']) assert.ok(text.includes(`/homes/${name}`), name)
  assert.equal(text.includes('/homes/four'), false)
  await assert.rejects(processText({ platform: 'linux', procRoot: path.join(base, 'no-proc') }))
  assert.ok((await processText()).includes(process.cwd()))
})

test('reads the same on a Mac', { skip: process.platform !== 'darwin' }, async () => {
  const text = await processText()
  assert.ok(text.includes(process.cwd()))
  assert.ok(text.includes(`HOME=${os.homedir()}`))
})
