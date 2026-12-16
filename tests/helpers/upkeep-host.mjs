// An instance folder and the commands the upkeep runs, for tests: the management command writes a
// database backup, tar is the real one, and rclone's remote "drive:" is a folder beside the instance.
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
export const DAY = 24 * 60 * 60 * 1000
export const COMPANY = '11111111-2222-4333-8444-555555555555'
export const DRIVE = 'drive:Paperclip/Moss'

export const exists = (file) => fs.lstat(file).then(() => true, () => false)

export async function write(file, content = 'x', time) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, content)
  if (time) await fs.utimes(file, new Date(time), new Date(time))
  return file
}

export async function filesIn(dir, base = dir) {
  const found = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...await filesIn(full, base))
    else found.push(path.relative(base, full))
  }
  return found.sort()
}

export async function host(t, { instanceId = 'moss' } = {}) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'paper-kit-upkeep-test-')))
  t.after(() => fs.rm(base, { recursive: true, force: true }))
  const root = path.join(base, 'instance'), folder = path.join(root, 'data', 'instances', instanceId), drive = path.join(base, 'drive')
  await write(path.join(root, 'paper-kit-host.json'), JSON.stringify({ target: { root, instanceId, port: 3100, databasePort: 54329, nodePath: '/opt/node/bin/node' } }))
  await write(path.join(root, 'data/cli/current/node_modules/paperclipai/package.json'), JSON.stringify({ version: '2026.1214.0' }))
  await write(path.join(folder, 'companies', COMPANY, 'agents', 'cao', 'instructions', 'AGENTS.md'), 'You are the CAO.')
  await write(path.join(folder, 'companies', COMPANY, 'codex-home', 'auth.json'), 'a sign-in')
  await write(path.join(folder, 'secrets', 'master.key'), 'the key')
  await write(path.join(folder, 'skills', COMPANY, 'notes', 'SKILL.md'), '# Notes')
  const asm = path.join(root, 'home', 'asm')
  await write(path.join(asm, '.git', 'HEAD'), 'ref: refs/heads/moss')
  await write(path.join(asm, 'node_modules', 'big.js'))
  await fs.mkdir(path.join(drive, 'Paperclip/Moss'), { recursive: true })

  const calls = []
  let backup = 0
  const remote = (place) => place.startsWith('drive:') ? path.join(drive, place.slice('drive:'.length)) : place
  const verbs = {
    mkdir: ([dir]) => fs.mkdir(remote(dir), { recursive: true }),
    copyto: async ([from, to]) => { await fs.mkdir(path.dirname(remote(to)), { recursive: true }); await fs.copyFile(from, remote(to)) },
    copy: ([from, to]) => fs.cp(remote(from), remote(to), { recursive: true, preserveTimestamps: true }),
    moveto: ([from, to]) => fs.rename(remote(from), remote(to)),
    lsjson: async ([file], flags) => {
      if (flags['--stat']) return JSON.stringify({ Name: path.basename(file), Size: (await fs.stat(remote(file))).size })
      if (flags['--dirs-only']) {
        const directory = flags['--include'].slice(1, -3)
        const stat = await fs.stat(path.join(remote(file), directory)).catch((error) => {
          if (error.code !== 'ENOENT') throw error
          return null
        })
        return JSON.stringify(stat?.isDirectory() ? [{ Path: directory, IsDir: true }] : [])
      }
      const names = flags['--include'].match(/\{(.+)\}/)[1].split(',')
      const items = []
      for (const name of await filesIn(remote(file))) {
        const parts = name.split(path.sep)
        if (parts.length === 2 && names.includes(parts[1])) items.push({ Path: parts.join('/'), Size: (await fs.stat(path.join(remote(file), name))).size })
      }
      return JSON.stringify(items)
    },
    lsf: async ([dir]) => (await fs.readdir(remote(dir))).join('\n'),
    delete: async ([dir], flags) => {
      for (const name of flags['--include'].match(/\{(.+)\}/)[1].split(',')) {
        const file = path.join(remote(dir), name)
        if ((await fs.lstat(file).catch(() => null))?.isFile()) await fs.rm(file)
      }
    },
    rmdir: ([dir]) => fs.rmdir(remote(dir)),
    config: () => '',
    about: () => JSON.stringify({ free: run.driveFree ?? 10 * 1024 ** 3 }),
  }
  const VALUED = ['--config', '--stats', '--stats-log-level', '--max-depth', '--include']
  const run = async (command, args, options = {}) => {
    const name = path.basename(command)
    if (name === 'rclone') {
      const flags = {}, words = []
      for (let i = 0; i < args.length; i += 1) {
        if (VALUED.includes(args[i])) flags[args[i]] = args[i += 1]
        else if (args[i].startsWith('-')) flags[args[i]] = true
        else words.push(args[i])
      }
      calls.push(['rclone', ...words])
      if (run.offline) throw new Error('couldn\'t fetch token: invalid_grant')
      return await verbs[words[0]](words.slice(1), flags) ?? ''
    }
    calls.push([name, ...args])
    if (name === 'paperclip' && args[0] === 'db:backup') {
      backup += 1
      await write(path.join(args[args.indexOf('--dir') + 1], `paperclip-2026121${6}-09000${backup}.sql.gz`), `dump ${backup}`)
      return ''
    }
    if (name === 'paperclip') return ''
    return (await exec(command, args, { env: { ...process.env, ...options.env } })).stdout
  }
  return { base, root, folder, drive: path.join(drive, 'Paperclip/Moss'), asm, calls, exec: run, storage: path.join(folder, 'data', 'storage') }
}
