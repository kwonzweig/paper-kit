// One company's daily upkeep. It is a script and uses no AI: it removes what ended runs left in the
// instance and copies the company to Google Drive. `install` makes the Upkeep employee and the Daily
// upkeep routine in Paperclip and proves the first run; Paperclip then runs `run` every day.
// docs-site/routines/daily-upkeep.md says what it removes, copies and keeps.
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { BACKUP_FILES, DATABASE, FILES, PENDING_DATABASE, backupFilesByDay, execute, isDay, rcloneOf, wholeBackup } from './drive.mjs'
import { boardApi, paperclipApi, readInstance } from './instance.mjs'
import { entries, isFolder, processText, removeEndedRunHomes, under } from './run-homes.mjs'

const MB = 1024 ** 2, GB = 1024 ** 3, DAY = 24 * 60 * 60 * 1000
export const KEEP = { backups: 7, logDays: 30, serviceLogBytes: 50 * MB, freeBytes: 20 * GB, driveFreeBytes: 2 * GB }
export const ROUTINE = 'Daily upkeep', EMPLOYEE = 'Upkeep'
const OPEN = 'todo,in_progress,in_review,blocked'
const script = fileURLToPath(import.meta.url)

const size = (bytes) => bytes >= GB ? `${(bytes / GB).toFixed(1)} GB` : `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`
const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`

/** Removes the files last changed before a time and leaves the folders. */
async function removeOldFiles(dirs, before) {
  const result = { files: 0, bytes: 0 }
  for (const dir of dirs) {
    if (!(await isFolder(dir))) continue
    for await (const { file, details } of under(dir)) {
      if (details.isDirectory() || details.mtimeMs >= before) continue
      await fs.rm(file, { force: true })
      result.files += 1
      result.bytes += details.size
    }
  }
  return result
}

/** Cuts a log that the service manager only ever adds to, keeping its last part. */
async function trimLog(file, limit) {
  const bytes = (await fs.lstat(file).catch(() => null))?.size ?? 0
  if (bytes <= limit) return
  const handle = await fs.open(file, 'r+')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(Math.floor(limit / 10)), 0, Math.floor(limit / 10), bytes - Math.floor(limit / 10))
    await handle.truncate(0)
    await fs.appendFile(file, buffer.subarray(0, bytesRead))
  } finally {
    await handle.close()
  }
}

async function folderSize(dir) {
  let bytes = 0
  for await (const { details } of under(dir)) if (!details.isDirectory()) bytes += details.size
  return bytes
}

const backupsIn = (instance) => path.join(instance.folder, 'data', 'backups')
const databaseDay = (name) => name.replace(/^paperclip-(\d{4})(\d{2})(\d{2})-\d{6}\.sql\.gz$/, '$1-$2-$3')

/** The names of Paperclip's own database backups, oldest first. */
const databaseBackups = async (dir) => (await entries(dir)).filter((entry) => entry.isFile()).map((entry) => entry.name)
  .filter((name) => databaseDay(name) !== name && isDay(databaseDay(name))).sort()

/** Has Paperclip back its database up, and gives the new file. */
async function backUpDatabase(instance, exec) {
  const folder = backupsIn(instance)
  await fs.mkdir(folder, { recursive: true })
  const staging = await fs.mkdtemp(path.join(folder, '.upkeep-'))
  try {
    // Paperclip applies its own retention to the directory it writes in.
    await exec(path.join(instance.root, 'paperclip'), ['db:backup', '--dir', staging, '--filename-prefix', 'paperclip'])
    const made = (await databaseBackups(staging)).at(-1)
    if (!made || (await fs.stat(path.join(staging, made))).size === 0) throw new Error('Paperclip wrote no new database backup')
    const backup = path.join(folder, made)
    await fs.link(path.join(staging, made), backup)
    return backup
  } finally {
    await fs.rm(staging, { recursive: true, force: true })
  }
}

/** Packs what the company keeps in files: its agents' instructions, its skills and its ASM checkout. */
async function packFiles({ instance, company, asm, dir, now, exec, hasAttachments }) {
  const installed = await fs.readFile(path.join(instance.root, 'data/cli/current/node_modules/paperclipai/package.json'), 'utf8').then(JSON.parse, () => null)
  await fs.writeFile(path.join(dir, 'backup.json'), JSON.stringify({ format: 1, createdAt: now.toISOString(), paperclip: installed?.version ?? null,
    company, root: instance.root, instanceId: instance.instanceId, asm: asm ?? null, hasAttachments }, null, 2))
  const members = ['-C', dir, 'backup.json', '-C', instance.folder]
  for (const agent of await entries(path.join(instance.folder, 'companies', company, 'agents'))) {
    const instructions = path.join('companies', company, 'agents', agent.name, 'instructions')
    if (await isFolder(path.join(instance.folder, instructions))) members.push(instructions)
  }
  if (await isFolder(path.join(instance.folder, 'skills'))) members.push('skills')
  if (asm) members.push('-C', path.dirname(asm), path.basename(asm))
  const archive = path.join(dir, 'files.tar.gz')
  const pack = () => exec('tar', ['-czf', archive, '--exclude', 'node_modules', '--exclude', '.venv', '--exclude', '__pycache__', ...members], { env: { COPYFILE_DISABLE: '1' } })
  // tar fails when a file changes while it reads it, which an agent at work in the checkout can cause.
  await pack().catch(pack)
  return archive
}

const dayOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const oldestDay = (latest) => new Date(Date.parse(latest) - (KEEP.backups - 1) * DAY).toISOString().slice(0, 10)

async function uploadBackup({ rclone, drive, day, database, files }) {
  const folder = `${drive}/${day}`
  for (const [file, name] of [[files, FILES], [database, DATABASE]]) {
    const target = `${folder}/${name === DATABASE ? PENDING_DATABASE : name}`
    await rclone('copyto', file, target, '--checksum')
    const { Size: there } = JSON.parse(await rclone('lsjson', target, '--stat'))
    if (there !== (await fs.stat(file)).size) throw new Error(`${name} on Google Drive does not have the size of the file here`)
  }
  // Restore finds the database only after both uploads have been checked.
  await rclone('moveto', `${folder}/${PENDING_DATABASE}`, `${folder}/${DATABASE}`)
}

async function pruneDriveBackups(rclone, drive, days) {
  const saved = [...days].filter(([, files]) => wholeBackup(files)).map(([day]) => day).sort()
  const cutoff = oldestDay(saved.at(-1))
  for (const day of days.keys()) {
    if (day >= cutoff) continue
    const folder = `${drive}/${day}`
    await rclone('delete', folder, '--include', `/${BACKUP_FILES}`)
    if (!(await rclone('lsf', folder))) await rclone('rmdir', folder)
  }
  return saved.filter((day) => day >= cutoff)
}

/** The disks to watch. Inside WSL the system sees a virtual disk larger than the Windows disk that holds it. */
async function freeSpace(instance, release = os.release()) {
  const places = [['this disk', instance.root], ...(/microsoft/i.test(release) ? [['Windows disk C:', '/mnt/c']] : [])]
  const result = []
  for (const [name, dir] of places) {
    const disk = await fs.statfs(dir).catch(() => null)
    if (disk) result.push({ name, free: disk.bavail * disk.bsize })
  }
  return result
}

/** Does the day's work. Every part runs whether or not another failed, and the report says what went wrong. */
export async function upkeep({ root, drive, asm, company }, { exec = execute, now = new Date(), processes = processText, disks = freeSpace }) {
  const instance = await readInstance(root)
  const rclone = rcloneOf(instance, exec)
  const storage = path.join(instance.folder, 'data', 'storage', company)
  const report = { problems: [], done: [] }
  const attempt = async (name, work) => {
    try {
      report.done.push(await work())
      return true
    } catch (error) {
      report.problems.push(`${name}: ${error.message}`)
      return false
    }
  }

  await attempt('Removing what ended runs left', async () => {
    const homes = await removeEndedRunHomes({ folder: instance.folder, company, now: now.getTime(), processes })
    const before = now - KEEP.logDays * DAY
    const logs = await removeOldFiles(['run-logs', 'workspace-operation-logs'].map((name) => path.join(instance.folder, 'data', name)), before)
    const downloads = await removeOldFiles([path.join(root, 'home/.npm/_cacache/content-v2')], before)
    // Only macOS writes the service's output to files.
    for (const name of ['service.log', 'service.err.log']) await trimLog(path.join(instance.folder, 'logs', name), KEEP.serviceLogBytes)
    return `Removed ${count(homes.removed, 'folder')} of ended runs (${size(homes.bytes)}), ${count(logs.files, 'run log')} (${size(logs.bytes)}) and ${count(downloads.files, 'npm download')} (${size(downloads.bytes)}) older than ${KEEP.logDays} days.`
  })

  let database, uploaded = false
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'paper-kit-upkeep-'))
  try {
    await attempt('Backing up the database', async () => {
      database = await backUpDatabase(instance, exec)
      return `Backed up the database (${size((await fs.stat(database)).size)}).`
    })
    let hasAttachments = false
    const copied = !(await isFolder(storage)) || await attempt('Copying attachments to Google Drive', async () => {
      for await (const { details } of under(storage)) {
        if (!details.isFile()) continue
        hasAttachments = true
        break
      }
      await rclone('copy', storage, `${drive}/attachments/${company}`, '--fast-list')
      return 'Copied the company’s attachments to Google Drive.'
    })
    if (database && copied) {
      uploaded = await attempt('Copying the backup to Google Drive', async () => {
        const day = dayOf(now)
        const days = await backupFilesByDay(rclone, drive)
        const existing = days.get(day)
        if (!wholeBackup(existing)) {
          if (existing?.has(DATABASE)) throw new Error(`Google Drive has an incomplete backup with a database for ${day}. Keep that database and move the folder aside before retrying today.`)
          const files = await packFiles({ instance, company, asm, dir, now, exec, hasAttachments })
          await uploadBackup({ rclone, drive, day, database, files })
        }
        const saved = await backupFilesByDay(rclone, drive)
        if (!wholeBackup(saved.get(day))) throw new Error(`Google Drive has no complete backup for ${day}`)
        const kept = await pruneDriveBackups(rclone, drive, saved)
        return `Google Drive has ${count(kept.length, 'daily backup')}, the oldest from ${kept[0]}.`
      })
    }
    if (database) await attempt('Removing old database backups', async () => {
      const names = await databaseBackups(backupsIn(instance))
      const latest = new Map(names.map((name) => [databaseDay(name), name]))
      const cutoff = uploaded ? databaseDay(names.at(-1)) : oldestDay(databaseDay(names.at(-1)))
      const extra = names.filter((name) => databaseDay(name) < cutoff || latest.get(databaseDay(name)) !== name)
      for (const name of extra) await fs.rm(path.join(backupsIn(instance), name), { force: true })
      return `Removed ${count(extra.length, 'older database backup')} from this disk.`
    })
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }

  if (uploaded) {
    await attempt('Checking Google Drive', async () => {
      const { free } = JSON.parse(await rclone('about', drive.slice(0, drive.indexOf(':') + 1), '--json'))
      if (free < KEEP.driveFreeBytes) throw new Error(`only ${size(free)} is left on it. Make room before the next copies fail.`)
      return free === undefined ? 'Google Drive sets no limit.' : `Google Drive has ${size(free)} free.`
    })
  }
  await attempt('Checking the disk', async () => {
    const [attachments, logs, rows, backups] = await Promise.all([storage, path.join(instance.folder, 'data', 'run-logs'), path.join(instance.folder, 'db'), backupsIn(instance)].map(folderSize))
    report.done.push(`Size here: database ${size(rows)}, database backups ${size(backups)}, attachments ${size(attachments)}, run logs ${size(logs)}.`)
    const free = await disks(instance)
    const low = free.filter((disk) => disk.free < KEEP.freeBytes)
    if (low.length > 0) throw new Error(`only ${low.map((disk) => `${size(disk.free)} is free on ${disk.name}`).join(' and ')}. Free some space before Paperclip stops.`)
    return `Free: ${free.map((disk) => `${size(disk.free)} on ${disk.name}`).join(', ')}.`
  })
  return report
}

export function message({ problems, done }) {
  const list = (items) => items.map((item) => `- ${item}`).join('\n')
  return problems.length > 0
    ? `The daily upkeep needs you.\n\n${list(problems)}${done.length > 0 ? `\n\nThe rest of it:\n\n${list(done)}` : ''}\n\nAsk the agent on your computer to look after this with Paper Kit. Tomorrow's run closes this Task if it goes through.`
    : `The daily upkeep went through.\n\n${list(done)}`
}

/** What Paperclip runs every day: does the upkeep and reports on the Task of this run. */
export async function run(options, { env = process.env, fetchApi = paperclipApi, ...dependencies } = {}) {
  const company = env.PAPERCLIP_COMPANY_ID, employee = env.PAPERCLIP_AGENT_ID
  if (!env.PAPERCLIP_API_KEY || !company || !employee) throw new Error('Paperclip runs this. To run it now, press Run on the Daily upkeep routine.')
  const api = fetchApi(env.PAPERCLIP_API_URL, { key: env.PAPERCLIP_API_KEY, headers: { 'x-paperclip-run-id': env.PAPERCLIP_RUN_ID } })
  const assigned = await api('GET', `/companies/${company}/issues?assigneeAgentId=${employee}&status=${OPEN}`)
  const person = (task) => ({ assigneeAgentId: null, assigneeUserId: task.responsibleUserId ?? task.createdByUserId ?? 'local-board', status: 'todo' })
  for (const task of assigned.filter((item) => item.originKind !== 'routine_execution')) {
    await api('PATCH', `/issues/${task.id}`, { ...person(task), comment: `${EMPLOYEE} is a script that only does the daily upkeep. Give this Task to someone else.` })
  }
  const own = assigned.filter((item) => item.originKind === 'routine_execution')
  const task = own.find((item) => item.executionRunId === env.PAPERCLIP_RUN_ID) ?? own[0]
  if (!task) return null
  // Paperclip starts a script that fails again and again, so even an unexpected error is reported.
  const report = await upkeep({ ...options, company }, dependencies).catch((error) => ({ problems: [error.message], done: [] }))
  const failed = report.problems.length > 0
  // Only the newest Task of this routine stays open, and only while something is wrong.
  for (const older of await api('GET', `/companies/${company}/issues?originKind=routine_execution&originId=${task.originId}&status=${OPEN}`)) {
    if (older.id !== task.id) await api('PATCH', `/issues/${older.id}`, { status: 'done', comment: failed ? `The next run had a problem too. See ${task.identifier}.` : `The next run went through: ${task.identifier}.` })
  }
  await api('PATCH', `/issues/${task.id}`, { ...(failed ? person(task) : { status: 'done' }), comment: message(report) })
  return report
}

const DESCRIPTION = 'Removes what ended runs left on this computer and copies the company to Google Drive. '
  + 'A script does it, with no AI. Each run reports on its Task, and when something is wrong it gives the Task to you.\n\n'
  + 'What it removes, copies and keeps: https://github.com/kwonzweig/paper-kit/blob/main/docs-site/routines/daily-upkeep.md'

/** Makes or updates the employee, the routine and its daily schedule, then runs it once and waits for the result. */
export async function install({ root, company, drive, asm, time = '09:00', timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone },
  { api, exec = execute, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), log = (line) => process.stderr.write(`${line}\n`), ...day } = {}) {
  const instance = await readInstance(root)
  const [, hour, minute] = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time) ?? []
  if (hour === undefined) throw new Error('--time takes a time such as 09:00.')
  if (!/^[^:/\\]+:[^\\]+[^/\\]$/.test(drive ?? '')) throw new Error('--drive takes an rclone remote and a folder, such as "drive:Paperclip/My company".')
  if (!asm || !path.isAbsolute(asm) || !(await isFolder(asm))) throw new Error('--asm must be the absolute path of the company\'s ASM checkout.')
  await rcloneOf(instance, exec)('mkdir', drive)
  api ??= await boardApi(instance)
  const agents = await api('GET', `/companies/${company}/agents`)
  const manager = agents.find((agent) => agent.role === 'ceo')
  const employee = { name: EMPLOYEE, title: 'Daily cleanup and backup', capabilities: 'A script with no AI. It only does the daily upkeep; give it no other Task.',
    reportsTo: manager?.id ?? null, adapterType: 'process', adapterConfig: { command: instance.nodePath, cwd: path.dirname(path.dirname(script)),
      args: [script, 'run', '--root', root, '--drive', drive, '--asm', asm] } }
  const present = agents.find((agent) => agent.name === EMPLOYEE && agent.adapterType === 'process' && agent.status !== 'terminated')
  const agent = present ? await api('PATCH', `/agents/${present.id}`, employee) : await api('POST', `/companies/${company}/agents`, { ...employee, role: 'general' })
  if (present?.status === 'paused') await api('POST', `/agents/${agent.id}/resume`)

  const routines = await api('GET', `/companies/${company}/routines`)
  // Whoever installs it gets the Task of a day that goes wrong.
  const { userId: responsibleUserId } = await api('GET', '/cli-auth/me')
  const fields = { title: ROUTINE, description: DESCRIPTION, assigneeAgentId: agent.id, status: 'active' }
  const existing = routines.find((routine) => routine.title === ROUTINE && routine.status !== 'archived')
  const routine = existing ? await api('PATCH', `/routines/${existing.id}`, { ...fields, responsibleUserId }) : await api('POST', `/companies/${company}/routines`, fields)
  const schedule = { cronExpression: `${Number(minute)} ${Number(hour)} * * *`, timezone: timeZone, enabled: true }
  const trigger = (await api('GET', `/routines/${routine.id}`)).triggers.find((item) => item.kind === 'schedule')
  if (trigger) await api('PATCH', `/routine-triggers/${trigger.id}`, schedule)
  else await api('POST', `/routines/${routine.id}/triggers`, { kind: 'schedule', ...schedule })
  const nextRunAt = async () => (await api('GET', `/routines/${routine.id}`)).triggers.find((item) => item.kind === 'schedule').nextRunAt

  // Paperclip runs nothing in a company that is not active, so a run started now would leave its Task
  // waiting for a person. The upkeep is done here once instead; the routine runs once the company is active.
  const { status } = await api('GET', `/companies/${company}`)
  if (status !== 'active') {
    log(`The company is ${status}, so Paperclip runs nothing in it. Doing the upkeep here once; the routine starts when the company is active.`)
    const report = await upkeep({ root, company, drive, asm }, { exec, ...day })
    if (report.problems.length > 0) throw new Error(`The upkeep found a problem:\n${report.problems.map((problem) => `- ${problem}`).join('\n')}`)
    return { employee: agent.id, routine: routine.id, firstRun: null, doneHere: report.done, nextRunAt: await nextRunAt() }
  }

  log('Running it once. The first copy of a company with many attachments can take an hour or more.')
  const started = await api('POST', `/routines/${routine.id}/run`, {})
  const taskId = started.linkedIssueId ?? started.issueId
  for (let idle = 0; ; idle += 1) {
    const task = await api('GET', `/issues/${taskId}`)
    if (task.status === 'done') break
    if ((await api('GET', `/issues/${taskId}/live-runs`)).length > 0) idle = 0
    if (task.assigneeUserId || task.status === 'cancelled') {
      const comments = await api('GET', `/issues/${taskId}/comments`)
      throw new Error(`The first run needs you. See ${task.identifier}:\n${comments.map((comment) => comment.body).find((body) => body?.startsWith('The daily upkeep')) ?? ''}`)
    }
    if (idle > 60) throw new Error(`The first run stopped without a report. Read its log on the page of ${EMPLOYEE} in Paperclip.`)
    await wait(5000)
  }
  return { employee: agent.id, routine: routine.id, firstRun: taskId, nextRunAt: await nextRunAt() }
}

const usage = `Paper Kit daily upkeep

  node scripts/daily-upkeep.mjs install --root <root> --company <company id> --drive <remote:folder> --asm <checkout>
                                        [--time 09:00] [--time-zone Asia/Seoul]

install makes the Upkeep employee and the Daily upkeep routine in Paperclip, or updates them, and runs
the routine once. In a paused company, where Paperclip runs nothing, it does the upkeep itself instead.
--drive is the company's own folder on a Google Drive that rclone is signed in to.
Paperclip starts "run" itself.
`

async function main(argv) {
  const { values, positionals: [command] } = parseArgs({ args: argv, allowPositionals: true, options: { root: { type: 'string' }, company: { type: 'string' },
    drive: { type: 'string' }, asm: { type: 'string' }, time: { type: 'string' }, 'time-zone': { type: 'string' }, help: { type: 'boolean' } } })
  if (values.help || !['install', 'run'].includes(command)) return process.stdout.write(usage)
  if (command === 'install') return process.stdout.write(`${JSON.stringify(await install({ ...values, timeZone: values['time-zone'] }), null, 2)}\n`)
  const report = await run(values)
  process.stdout.write(`${report ? message(report) : 'There is no Daily upkeep Task to work on.'}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === script) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`)
    process.exitCode = 1
  })
}
