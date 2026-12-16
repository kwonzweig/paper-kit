// scripts/restore.mjs against a backup that the daily upkeep wrote: check counts and cleans up after
// itself, restore brings the files and the database to another folder and leaves the company paused.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { upkeep } from '../scripts/daily-upkeep.mjs'
import { checkBackup, moveFolders, restore } from '../scripts/restore.mjs'
import { COMPANY, DRIVE, exists, filesIn, host, write } from './helpers/upkeep-host.mjs'

const backUp = (h, day) => upkeep({ root: h.root, drive: DRIVE, asm: h.asm, company: COMPANY },
  { api: async () => null, exec: h.exec, now: new Date(2026, 11, day, 9), processes: async () => '', disks: async () => [] })

/** A database server that records what it is told, with one company in whatever it loads. */
function server({ companies = 1 } = {}) {
  const log = [], loaded = []
  return { log, loaded, tools: {
    load: async (name, file) => { loaded.push([name, gunzipSync(await fs.readFile(file)).toString()]) },
    open: (name) => ({ unsafe: async (text) => { log.push(`${name}: ${text}`); return [{ n: text.includes('companies') ? companies : 3 }] }, end: async () => {} }),
  } }
}

test('check restores the newest backup beside the company, counts it and removes it', async (t) => {
  const h = await host(t)
  h.exec.offline = false
  await backUp(h, 15)
  await fs.writeFile(path.join(h.drive, '2026-12-15/database.sql.gz'), gzipSync('the dump'))
  const { log, loaded, tools } = server()
  const result = await checkBackup({ root: h.root, drive: DRIVE }, { exec: h.exec, tools })
  assert.deepEqual(result, { day: '2026-12-15', restored: { companies: 1, agents: 3, projects: 3, issues: 3, routines: 3 } })
  const [[database]] = loaded
  assert.deepEqual(loaded, [[database, 'the dump']])
  assert.deepEqual(log.filter((line) => line.startsWith('postgres:')), [
    `postgres: create database ${database}`,
    `postgres: drop database ${database} with (force)`,
  ])
})

test('simultaneous checks use separate databases and never drop the old shared scratch database', async (t) => {
  const h = await host(t)
  await backUp(h, 15)
  await fs.writeFile(path.join(h.drive, '2026-12-15/database.sql.gz'), gzipSync('the dump'))
  const { log, loaded, tools } = server()
  const check = () => checkBackup({ root: h.root, drive: DRIVE }, { exec: h.exec, tools })
  await Promise.all([check(), check()])
  assert.equal(new Set(loaded.map(([database]) => database)).size, 2)
  assert.ok(log.every((line) => !/database (?:paperclip|paper_kit_check)\b/.test(line)))
})

test('check refuses a backup without a company and a day that Drive does not have whole', async (t) => {
  const h = await host(t)
  await backUp(h, 15)
  await fs.writeFile(path.join(h.drive, '2026-12-15/database.sql.gz'), gzipSync('empty'))
  await assert.rejects(checkBackup({ root: h.root, drive: DRIVE }, { exec: h.exec, tools: server({ companies: 0 }).tools }), /holds no company/)
  await assert.rejects(checkBackup({ root: h.root, drive: DRIVE, day: '2026-12-01' }, { exec: h.exec, tools: server().tools }), /It has 2026-12-15/)
})

async function installedDatabase(t, h, psql) {
  const modules = path.join(h.root, 'data/cli/current/node_modules')
  await write(path.join(modules, '@paperclipai/db/package.json'), '{"type":"module"}')
  await write(path.join(modules, '@paperclipai/db/dist/backup-lib.js'),
    'export async function runDatabaseRestore() { throw new Error("Paperclip SQL fallback used") }')
  await write(path.join(modules, 'postgres/package.json'), '{"exports":"./index.mjs"}')
  await write(path.join(modules, 'postgres/index.mjs'),
    'export default () => ({ unsafe: async () => [{ n: 1 }], end: async () => {} })')
  const psqlPath = path.join(h.base, 'local tools', 'psql')
  if (psql) {
    await write(`${psqlPath}.cjs`, [
      'if (process.argv.includes("--version")) { console.log("psql (PostgreSQL) 16.16"); process.exit() }',
      psql,
      '',
    ].join('\n'))
    const node = process.execPath.replaceAll("'", "'\\''")
    await write(psqlPath, `#!/bin/sh\nexec '${node}' "$0.cjs" "$@"\n`)
    await fs.chmod(psqlPath, 0o755)
  }
  const previous = process.env.PAPERCLIP_PSQL_PATH
  process.env.PAPERCLIP_PSQL_PATH = psqlPath
  t.after(() => {
    if (previous === undefined) delete process.env.PAPERCLIP_PSQL_PATH
    else process.env.PAPERCLIP_PSQL_PATH = previous
  })
}

test('restore commands report a missing psql before looking up the backup', async (t) => {
  const h = await host(t)
  await backUp(h, 15)
  h.calls.length = 0
  await installedDatabase(t, h)
  const options = { root: h.root, drive: DRIVE }
  await assert.rejects(checkBackup(options, { exec: h.exec }), /PostgreSQL client.*PAPERCLIP_PSQL_PATH/)
  await assert.rejects(restore(options, { exec: h.exec, api: async () => [] }), /PostgreSQL client.*PAPERCLIP_PSQL_PATH/)
  assert.ok(h.calls.every(([command]) => command !== 'rclone'))
})

const posixOnly = { skip: process.platform === 'win32' }

test('check sends the SQL bytes to psql without altering Unicode separators', posixOnly, async (t) => {
  const h = await host(t)
  await backUp(h, 15)
  const sql = `SELECT '{"text":"one\u2028two\u2029three"}'::jsonb;\n--> statement-breakpoint\n`
  await fs.writeFile(path.join(h.drive, '2026-12-15/database.sql.gz'), gzipSync(sql))
  await installedDatabase(t, h, `
    const actual = require('node:fs').readFileSync(0)
    const expected = Buffer.from(${JSON.stringify(sql)})
    require('node:assert/strict').deepEqual(actual, expected)
  `)
  const result = await checkBackup({ root: h.root, drive: DRIVE }, { exec: h.exec })
  assert.equal(result.restored.companies, 1)
})

test('check reports an SQL restore failure from psql without retrying through Paperclip', posixOnly, async (t) => {
  const h = await host(t)
  await backUp(h, 15)
  await fs.writeFile(path.join(h.drive, '2026-12-15/database.sql.gz'), gzipSync('broken SQL'))
  await installedDatabase(t, h, `
    require('node:fs').readFileSync(0)
    console.error('psql:<stdin>:1: ERROR: syntax error')
    process.exitCode = 3
  `)
  await assert.rejects(checkBackup({ root: h.root, drive: DRIVE }, { exec: h.exec }), /psql.*syntax error/)
})

/** The old computer's backup on the Drive of a new computer whose instance has no company yet. */
async function move(t, { attachments = true, legacy = false } = {}) {
  const old = await host(t), fresh = await host(t, { instanceId: 'moss-mac' })
  if (attachments) await write(path.join(old.storage, COMPANY, 'issues/task/2026/12/01/shot.png'), 'picture')
  else await fs.mkdir(path.join(old.storage, COMPANY), { recursive: true })
  await backUp(old, 15)
  if (legacy) {
    const unpacked = path.join(old.base, 'unpacked')
    const archive = path.join(old.drive, '2026-12-15/files.tar.gz')
    await fs.mkdir(unpacked)
    await old.exec('tar', ['-xzf', archive, '-C', unpacked])
    const metadata = path.join(unpacked, 'backup.json')
    const data = JSON.parse(await fs.readFile(metadata, 'utf8'))
    delete data.hasAttachments
    await fs.writeFile(metadata, JSON.stringify(data))
    await old.exec('tar', ['-czf', archive, '-C', unpacked, '.'])
  }
  await fs.writeFile(path.join(old.drive, '2026-12-15/database.sql.gz'),
    gzipSync(`path\t${old.folder}/companies/x\tcwd\t${old.asm}\tbeside\t${old.root}-2\tother\t${old.root}/home   끝\n`))
  await fs.rm(fresh.folder, { recursive: true })
  await fs.rm(fresh.asm, { recursive: true })
  await fs.cp(old.drive, fresh.drive, { recursive: true })
  return { old, fresh }
}

test('restore brings the company to the folders of a new computer and leaves it paused', async (t) => {
  const { old, fresh } = await move(t)
  await write(path.join(fresh.drive, 'attachments/other-company/private.png'))
  const { log, loaded, tools } = server()
  const result = await restore({ root: fresh.root, drive: DRIVE }, { exec: fresh.exec, api: async () => [], tools, log: () => {} })
  assert.equal(result.paused, true)
  assert.equal(result.asm, fresh.asm)
  assert.deepEqual(loaded, [['paperclip_restored',
    `path\t${fresh.folder}/companies/x\tcwd\t${fresh.asm}\tbeside\t${old.root}-2\tother\t${fresh.root}/home   끝\n`]])
  assert.deepEqual(await filesIn(fresh.folder), [`companies/${COMPANY}/agents/cao/instructions/AGENTS.md`,
    `data/storage/${COMPANY}/issues/task/2026/12/01/shot.png`, `skills/${COMPANY}/notes/SKILL.md`])
  assert.equal(await fs.readFile(path.join(fresh.asm, '.git/HEAD'), 'utf8'), 'ref: refs/heads/moss')
  const paused = log.findIndex((line) => line.includes(`set status = 'paused'`)), swapped = log.findIndex((line) => line.includes('rename to paperclip_empty'))
  assert.ok(paused >= 0 && paused < swapped)
  assert.deepEqual(fresh.calls.at(-1), ['paperclip', 'service', 'restart', '--instance', 'moss-mac'])
})

test('restore accepts a legacy backup with no attachment folder', async (t) => {
  const { fresh } = await move(t, { attachments: false, legacy: true })
  await fs.rm(path.join(fresh.drive, 'attachments'), { recursive: true, force: true })
  const result = await restore({ root: fresh.root, drive: DRIVE }, {
    exec: fresh.exec, api: async () => [], tools: server().tools, log: () => {},
  })
  assert.equal(result.paused, true)
})

test('restore accepts an empty attachment folder in a new backup', async (t) => {
  const { fresh } = await move(t, { attachments: false })
  await fs.rm(path.join(fresh.drive, 'attachments'), { recursive: true, force: true })
  const result = await restore({ root: fresh.root, drive: DRIVE }, {
    exec: fresh.exec, api: async () => [], tools: server().tools, log: () => {},
  })
  assert.equal(result.paused, true)
})

test('restore reports missing attachments when the backup recorded files', async (t) => {
  const { fresh } = await move(t)
  await fs.rm(path.join(fresh.drive, 'attachments', COMPANY), { recursive: true })
  await assert.rejects(restore({ root: fresh.root, drive: DRIVE }, {
    exec: fresh.exec, api: async () => [], tools: server().tools, log: () => {},
  }), /attachments.*missing/i)
})

test('restore refuses an instance with a company, an older Paperclip and a checkout that is in the way, and changes nothing', async (t) => {
  const { fresh } = await move(t)
  const { log, tools } = server()
  const attempt = (api = async () => []) => restore({ root: fresh.root, drive: DRIVE }, { exec: fresh.exec, api, tools, log: () => {} })
  await assert.rejects(attempt(async () => [{ id: 'one' }]), /already has a company/)
  await write(path.join(fresh.asm, 'file'))
  await assert.rejects(attempt(), /already exists/)
  await fs.rm(fresh.asm, { recursive: true })
  await write(path.join(fresh.root, 'data/cli/current/node_modules/paperclipai/package.json'), JSON.stringify({ version: '2026.1117.0' }))
  await assert.rejects(attempt(), /Update Paperclip here first/)
  assert.deepEqual(log, [])
  assert.equal(await exists(fresh.folder), false)
})

test('moveFolders leaves the backup alone when the folders are the same', async (t) => {
  const h = await host(t)
  assert.equal(await moveFolders('/backup.sql.gz', path.join(h.base, 'out'), [[h.root, h.root], [null, null]]), '/backup.sql.gz')
})
