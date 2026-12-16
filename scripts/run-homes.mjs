// Removes the agent homes that an agent adapter makes for a single run in a company's folder of the
// instance and leaves behind when the run ends. A home goes only when its auth.json links to a sign-in
// file that is gone (the run's temporary sign-in folder was removed), nothing in it changed for a day
// and no process of this user names it. A home that later runs reuse keeps a working auth.json and
// stays. It follows no symbolic link.
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const DAY = 24 * 60 * 60 * 1000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
// An agent adapter keeps a home per run under <company>/<adapter home>/<kind>/<agent id>/<digest>.
const RUN_HOME_KINDS = ['skill-runtimes', 'connector-runtimes']
const RUN_HOME_DIGEST = /^[0-9a-f]{64}$/

export async function entries(dir) {
  try {
    return await fs.readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return []
    throw error
  }
}

/** True for a folder, false for a link to one. */
export async function isFolder(dir) {
  return (await fs.lstat(dir).catch(() => null))?.isDirectory() ?? false
}

/** Everything under a folder, with its details. It follows no link. */
export async function* under(dir) {
  const pending = [dir]
  while (pending.length > 0) {
    const current = pending.pop()
    for (const entry of await entries(current)) {
      const file = path.join(current, entry.name)
      const details = await fs.lstat(file).catch(() => null)
      if (!details) continue
      if (details.isDirectory()) pending.push(file)
      yield { file, details }
    }
  }
}

/** The size of a folder; null once something in it is newer than since. */
async function quietSize(dir, since) {
  if ((await fs.lstat(dir)).mtimeMs > since) return null
  let bytes = 0
  for await (const { details } of under(dir)) {
    if (details.mtimeMs > since) return null
    if (!details.isDirectory()) bytes += details.size
  }
  return bytes
}

/** The run that made the home ended: its auth.json links to a sign-in file that is gone. */
async function runEnded(dir) {
  const link = path.join(dir, 'auth.json')
  if (!(await fs.lstat(link).catch(() => null))?.isSymbolicLink()) return false
  return fs.stat(link).then(() => false, (error) => error.code === 'ENOENT')
}

/** The working folder, command and environment of every process of this user, as one text. */
export async function processText({ platform = process.platform, procRoot = '/proc' } = {}) {
  const uid = process.getuid()
  if (platform === 'darwin') {
    const options = { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
    const commands = await exec('/bin/ps', ['-Eww', '-U', String(uid), '-o', 'command='], options)
    // lsof ends with 1 when it could not read one of the processes, and still lists the others.
    const folders = await exec('/usr/sbin/lsof', ['-a', '-u', String(uid), '-d', 'cwd', '-Fn'], options).catch((error) => error)
    if (!commands.stdout || !folders.stdout) throw new Error('could not list this user\'s processes')
    return commands.stdout + folders.stdout
  }
  const found = []
  for (const entry of await fs.readdir(procRoot, { withFileTypes: true })) {
    if (!/^\d+$/.test(entry.name)) continue
    const dir = path.join(procRoot, entry.name)
    try {
      if ((await fs.stat(dir)).uid !== uid) continue
    } catch { continue }
    for (const read of [() => fs.readlink(path.join(dir, 'cwd')), () => fs.readFile(path.join(dir, 'cmdline'), 'utf8'), () => fs.readFile(path.join(dir, 'environ'), 'utf8')]) {
      found.push(await read().catch(() => ''))
    }
  }
  return found.join('\0')
}

/** The run homes in the company's folder, passing no link on the way. */
async function runHomes(folder, company) {
  const companyDir = path.join(folder, 'companies', company)
  if (!(await isFolder(path.dirname(companyDir))) || !(await isFolder(companyDir))) return []
  const homes = []
  for (const home of await entries(companyDir)) {
    if (!home.isDirectory()) continue
    for (const kind of RUN_HOME_KINDS) {
      const kindDir = path.join(companyDir, home.name, kind)
      if (!(await isFolder(kindDir))) continue
      for (const agent of await entries(kindDir)) {
        if (!agent.isDirectory() || !UUID.test(agent.name)) continue
        for (const run of await entries(path.join(kindDir, agent.name))) {
          if (run.isDirectory() && RUN_HOME_DIGEST.test(run.name)) homes.push(path.join(kindDir, agent.name, run.name))
        }
      }
    }
  }
  return homes
}

export async function removeEndedRunHomes({ folder, company, now = Date.now(), processes = processText }) {
  if (!UUID.test(company ?? '')) throw new Error('The company must be its ID.')
  const result = { removed: 0, bytes: 0, kept: 0 }
  const homes = await runHomes(folder, company)
  if (homes.length === 0) return result
  const running = await processes()
  for (const home of homes) {
    const bytes = await runEnded(home) && !running.includes(path.basename(home)) ? await quietSize(home, now - DAY) : null
    if (bytes === null) { result.kept += 1; continue }
    await fs.rm(home, { recursive: true, force: true })
    result.removed += 1
    result.bytes += bytes
  }
  return result
}
