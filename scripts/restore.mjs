// Brings a company back from its daily backup on Google Drive.
//   check    restores a backup into a database of its own on the running instance, counts what is in
//            it and removes it again. The company's own data is not touched.
//   restore  puts a backup into an instance that host-prepare just made and that has no company yet.
// docs-site/manage-existing-company.md says when to use each.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { createGunzip, createGzip } from 'node:zlib'
import { execute, rcloneOf, savedDays } from './drive.mjs'
import { boardApi, readInstance } from './instance.mjs'

const COUNTED = ['companies', 'agents', 'projects', 'issues', 'routines']

async function findPsql(exec) {
  const configured = process.env.PAPERCLIP_PSQL_PATH
  const brew = process.platform === 'darwin' ? [process.env.HOMEBREW_PREFIX, '/opt/homebrew', '/usr/local'].filter(Boolean) : []
  const candidates = configured ? [configured] : ['psql', ...brew.map((prefix) => path.join(prefix, 'opt/libpq/bin/psql'))]
  for (const client of new Set(candidates)) {
    try {
      await exec(client, ['--version'])
      return client
    } catch {}
  }
  const install = process.platform === 'darwin' ? 'Install it with `brew install libpq`.' : 'Install your distribution’s PostgreSQL client (postgresql-client on Debian and Ubuntu).'
  throw new Error(`A working PostgreSQL client (psql) is required. ${install} Check PATH or set PAPERCLIP_PSQL_PATH to its executable.`)
}

/** Load the plain SQL dump byte for byte. Paperclip's JavaScript fallback can turn Unicode
 * line separators inside values into newlines. */
async function loadWithPsql(client, address, file) {
  const child = spawn(client, [`--dbname=${address}`, '--set=ON_ERROR_STOP=1', '--set=VERBOSITY=terse',
    '--quiet', '--no-psqlrc', '--no-password'], {
    env: { ...process.env, PGCONNECT_TIMEOUT: '30', PGCLIENTENCODING: 'UTF8' },
    stdio: ['pipe', 'ignore', 'pipe'],
  })
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', (text) => { stderr = (stderr + text).slice(-4000) })
  const exit = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`psql could not restore ${path.basename(file)}: ${stderr.trim() || `exited with ${signal ?? code}`}`))
    })
  })
  const [loaded, input] = await Promise.allSettled([exit, pipeline(createReadStream(file), createGunzip(), child.stdin)])
  // A client that exits early closes stdin. Prefer its diagnosis over that pipe error.
  if (input.status === 'rejected' && !['EPIPE', 'ERR_STREAM_PREMATURE_CLOSE'].includes(input.reason.code)) throw input.reason
  if (loaded.status === 'rejected') throw loaded.reason
  if (input.status === 'rejected') throw input.reason
}

/** Use the instance's PostgreSQL library for counts and database administration. */
async function databaseTools(instance, exec) {
  const psql = await findPsql(exec)
  const modules = path.join(await fs.realpath(path.join(instance.root, 'data/cli/current')), 'node_modules')
  const resolve = createRequire(path.join(modules, '@paperclipai/db/package.json')).resolve
  const { default: postgres } = await import(pathToFileURL(resolve('postgres')))
  const address = (name) => `postgres://paperclip:paperclip@127.0.0.1:${instance.databasePort}/${name}`
  return { load: (name, file) => loadWithPsql(psql, address(name), file),
    open: (name) => postgres(address(name), { max: 1, onnotice: () => {} }) }
}

async function loadInto(tools, name, file) {
  await tools.load(name, file)
  const database = tools.open(name)
  try {
    const counts = {}
    for (const table of COUNTED) counts[table] = Number((await database.unsafe(`select count(*) as n from ${table}`))[0].n)
    if (counts.companies < 1) throw new Error('The backup holds no company.')
    return counts
  } finally {
    await database.end()
  }
}

async function download(rclone, drive, day) {
  const saved = await savedDays(rclone, drive)
  const chosen = day ?? saved.at(-1)
  if (!saved.includes(chosen)) throw new Error(saved.length > 0 ? `${drive} has no whole backup of ${day}. It has ${saved.join(', ')}.` : `${drive} has no backup.`)
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'paper-kit-restore-'))
  await rclone('copy', `${drive}/${chosen}`, dir)
  return { day: chosen, dir, database: path.join(dir, 'database.sql.gz'), files: path.join(dir, 'files.tar.gz') }
}

/** Writes the database backup again with the folders of the old computer replaced by the ones here. */
export async function moveFolders(file, output, folders) {
  // latin1 keeps every byte as it is, whatever text the backup holds.
  const bytes = (text) => Buffer.from(text).toString('latin1')
  const moved = new Map(folders.filter(([from, to]) => from && to && from !== to).map((pair) => pair.map(bytes)))
  if (moved.size === 0) return file
  const longestFirst = [...moved.keys()].sort((a, b) => b.length - a.length)
  const pattern = new RegExp(`(?:${longestFirst.map(RegExp.escape).join('|')})(?![\\w.-])`, 'g')
  const rewrite = (text) => Buffer.from(text.replace(pattern, (from) => moved.get(from)), 'latin1')
  async function* rewritten(input) {
    let rest = ''
    for await (const chunk of input) {
      const text = rest + chunk.toString('latin1')
      // Up to the last line end, so that no folder name is cut in two.
      const end = text.lastIndexOf('\n') + 1
      rest = text.slice(end)
      yield rewrite(text.slice(0, end))
    }
    yield rewrite(rest)
  }
  await pipeline(createReadStream(file), createGunzip(), rewritten, createGzip(), createWriteStream(output, { mode: 0o600 }))
  return output
}

export async function checkBackup({ root, drive, day }, { exec = execute, tools } = {}) {
  const instance = await readInstance(root)
  tools ??= await databaseTools(instance, exec)
  const backup = await download(rcloneOf(instance, exec), drive, day)
  const admin = tools.open('postgres')
  const name = `paper_kit_check_${randomUUID().replaceAll('-', '')}`
  try {
    await admin.unsafe(`create database ${name}`)
    try {
      const counts = await loadInto(tools, name, backup.database)
      await exec('tar', ['-tzf', backup.files])
      return { day: backup.day, restored: counts }
    } finally {
      await admin.unsafe(`drop database ${name} with (force)`)
    }
  } finally {
    await admin.end()
    await fs.rm(backup.dir, { recursive: true, force: true })
  }
}

const versionOf = (text) => (text ?? '').split('.').map(Number)
const older = (a, b) => { const [x, y] = [versionOf(a), versionOf(b)]; const at = x.findIndex((part, index) => part !== y[index]); return at >= 0 && x[at] < y[at] }

export async function restore({ root, drive, day, asm }, { exec = execute, api, tools, log = (line) => process.stderr.write(`${line}\n`) } = {}) {
  const instance = await readInstance(root)
  api ??= await boardApi(instance)
  if ((await api('GET', '/companies')).length > 0) throw new Error('This instance already has a company. Restore into one that host-prepare just made.')
  tools ??= await databaseTools(instance, exec)
  const rclone = rcloneOf(instance, exec)
  const backup = await download(rclone, drive, day)
  try {
    const unpacked = path.join(backup.dir, 'files')
    await fs.mkdir(unpacked)
    await exec('tar', ['-xzf', backup.files, '-C', unpacked])
    const from = JSON.parse(await fs.readFile(path.join(unpacked, 'backup.json'), 'utf8'))
    const installed = JSON.parse(await fs.readFile(path.join(root, 'data/cli/current/node_modules/paperclipai/package.json'), 'utf8')).version
    if (older(installed, from.paperclip)) throw new Error(`The backup comes from Paperclip ${from.paperclip} and this instance runs ${installed}. Update Paperclip here first.`)

    // The checkout keeps its place under the instance directory, or goes where --asm says.
    const inside = from.asm?.startsWith(`${from.root}/`)
    const checkout = asm ?? (inside ? path.join(root, from.asm.slice(from.root.length + 1)) : null)
    if (from.asm && !checkout) throw new Error(`The company's ASM checkout was at ${from.asm}. Say where it goes here with --asm.`)
    if (checkout && await fs.stat(checkout).catch(() => null)) throw new Error(`${checkout} already exists. Move it away and run this again.`)

    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(from.company)) throw new Error('The backup has no valid company ID.')
    const attachments = `attachments/${from.company}`
    const foldersOnDrive = JSON.parse(await rclone('lsjson', drive, '--dirs-only', '-R', '--max-depth', '2', '--include', `/${attachments}/**`))
    if (foldersOnDrive.some((folder) => folder.Path === attachments)) {
      log('Copying the attachments back.')
      await rclone('copy', `${drive}/${attachments}`, path.join(instance.folder, 'data', 'storage', from.company), '--fast-list')
    } else if (from.hasAttachments === true) {
      throw new Error(`The attachments folder for this backup is missing from ${drive}.`)
    }
    for (const name of ['companies', 'skills']) {
      const source = path.join(unpacked, name)
      if (await fs.stat(source).catch(() => null)) await fs.cp(source, path.join(instance.folder, name), { recursive: true, verbatimSymlinks: true })
    }

    log('Restoring the database.')
    const folders = [[from.asm, checkout], [`${from.root}/data/instances/${from.instanceId}`, instance.folder], [from.root, root]]
    const database = await moveFolders(backup.database, path.join(backup.dir, 'moved.sql.gz'), folders)
    const admin = tools.open('postgres')
    let counts
    try {
      await admin.unsafe('drop database if exists paperclip_restored with (force)')
      await admin.unsafe('create database paperclip_restored')
      counts = await loadInto(tools, 'paperclip_restored', database)
      // Missed schedules run when the server starts, so the company stays paused until its sign-ins are back.
      const restored = tools.open('paperclip_restored')
      await restored.unsafe(`update companies set status = 'paused' where status = 'active'`)
      await restored.end()
      if (checkout) {
        await fs.mkdir(path.dirname(checkout), { recursive: true })
        await fs.cp(path.join(unpacked, path.basename(from.asm)), checkout, { recursive: true, verbatimSymlinks: true })
      }
      await admin.unsafe('alter database paperclip with allow_connections false')
      await admin.unsafe(`select pg_terminate_backend(pid) from pg_stat_activity where datname = 'paperclip'`)
      await admin.unsafe('alter database paperclip rename to paperclip_empty')
      await admin.unsafe('alter database paperclip_restored rename to paperclip')
      await admin.unsafe('drop database paperclip_empty with (force)')
    } finally {
      await admin.end()
    }
    await exec(path.join(root, 'paperclip'), ['service', 'restart', '--instance', instance.instanceId])
    return { day: backup.day, restored: counts, asm: checkout, paused: true }
  } finally {
    await fs.rm(backup.dir, { recursive: true, force: true })
  }
}

const usage = `Paper Kit restore

  node scripts/restore.mjs check   --root <root> --drive <remote:folder> [--day 2026-12-16]
  node scripts/restore.mjs restore --root <root> --drive <remote:folder> [--day 2026-12-16] [--asm <new checkout path>]

check proves that a backup can be restored, without touching the company. restore brings a company into
an instance that host-prepare just made, and leaves it paused. Both take the newest backup unless --day
names another.
`

async function main(argv) {
  const { values, positionals: [command] } = parseArgs({ args: argv, allowPositionals: true, options: { root: { type: 'string' }, drive: { type: 'string' },
    day: { type: 'string' }, asm: { type: 'string' }, help: { type: 'boolean' } } })
  const work = { check: checkBackup, restore }[command]
  if (values.help || !work) return process.stdout.write(usage)
  process.stdout.write(`${JSON.stringify(await work(values), null, 2)}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`)
    process.exitCode = 1
  })
}
