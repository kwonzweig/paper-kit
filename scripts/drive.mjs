// The Google Drive that a company's daily upkeep copies to. rclone does the copying, with a sign-in
// that the instance keeps in its own home. `sign-in` makes or renews it.
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { readInstance } from './instance.mjs'

/** Runs a command and gives its output. Its messages show as they come; the last ones say what failed. */
export function execute(command, args, { env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = '', messages = ''
    child.stdout.setEncoding('utf8').on('data', (text) => { output += text })
    child.stderr.setEncoding('utf8').on('data', (text) => {
      messages = (messages + text).slice(-4000)
      process.stderr.write(text)
    })
    child.on('error', (error) => reject(error.code === 'ENOENT' ? new Error(`${command} is not installed or not on PATH`) : error))
    child.on('close', (code) => {
      if (code === 0) return resolve(output)
      // rclone puts the time and a level before what it has to say.
      const why = (messages.trim() || output.trim()).split('\n').filter((line) => !/^\S+ \S+ NOTICE:/.test(line))
        .map((line) => line.replace(/^\S+ \S+ (ERROR|CRITICAL)\s*: /, '')).slice(-3).join(' ').slice(-600)
      reject(new Error(why || `${path.basename(command)} ended with ${code}`))
    })
  })
}

const signInFile = (instance) => path.join(instance.root, 'home', '.config', 'rclone', 'rclone.conf')

/** rclone for this instance. It writes a line every five minutes, so a long copy is not taken for a stuck run. */
export const rcloneOf = (instance, exec = execute) => (...args) => exec('rclone', ['--config', signInFile(instance),
  '--stats', '5m', '--stats-one-line', '--stats-log-level', 'NOTICE', '--drive-use-trash=false', ...args])

/** The company's own folder on the Drive. */
export const driveFolder = (companyName) => `drive:Paperclip/${companyName.replace(/[/\\:]/g, '-')}`

export const isDay = (name) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(name)) return false
  const date = new Date(name)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === name
}

export const DATABASE = 'database.sql.gz', FILES = 'files.tar.gz', PENDING_DATABASE = 'database.pending.sql.gz'
export const BACKUP_FILES = `{${DATABASE},${FILES},${PENDING_DATABASE}}`

export async function backupFilesByDay(rclone, drive) {
  const listing = JSON.parse(await rclone('lsjson', drive, '-R', '--files-only', '--max-depth', '2', '--include', `/*/${BACKUP_FILES}`))
  const days = new Map()
  for (const { Path, Size } of listing) {
    const [day, file, extra] = Path.split('/')
    if (extra !== undefined || !isDay(day) || ![DATABASE, FILES, PENDING_DATABASE].includes(file)) continue
    if (!days.has(day)) days.set(day, new Map())
    const files = days.get(day)
    files.set(file, files.has(file) ? 0 : Size)
  }
  return days
}

export const wholeBackup = (files) => files?.get(DATABASE) > 0 && files?.get(FILES) > 0

/** The days that hold both files of a whole backup, oldest first. */
export async function savedDays(rclone, drive) {
  return [...await backupFilesByDay(rclone, drive)].filter(([, files]) => wholeBackup(files)).map(([day]) => day).sort()
}

/** Signs the instance in to Google Drive in the browser. `client` is the file that Google gives for a Desktop client. */
export async function signIn({ root, client }, { exec = execute } = {}) {
  const instance = await readInstance(root)
  const file = signInFile(instance)
  if (client) {
    const text = await fs.readFile(client, 'utf8')
    let installed
    try {
      ({ installed } = JSON.parse(text))
    } catch {} // The parser's own message would show the start of the file, which can be a secret.
    if (!installed?.client_id || !installed.client_secret) throw new Error('--client must be the JSON file of a Google client of the type Desktop app.')
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    // drive.file lets the instance see only the files it made itself.
    await fs.writeFile(file, `[drive]\ntype = drive\nscope = drive.file\nclient_id = ${installed.client_id}\nclient_secret = ${installed.client_secret}\n`, { mode: 0o600 })
  } else if (!(await fs.stat(file).catch(() => null))) {
    throw new Error('This instance has no Google client yet. Give its JSON file with --client.')
  }
  const rclone = rcloneOf(instance, exec)
  await rclone('config', 'reconnect', 'drive:', '--auto-confirm')
  const { free = null } = JSON.parse(await rclone('about', 'drive:', '--json'))
  return { signedIn: true, freeBytes: free }
}

const usage = `Paper Kit Google Drive sign-in

  node scripts/drive.mjs sign-in --root <root> [--client <client JSON file>]

Prints a link to open in the browser of the person whose Google Drive the company uses, and waits until
they allow it. --client is needed the first time.
`

async function main(argv) {
  const { values, positionals: [command] } = parseArgs({ args: argv, allowPositionals: true,
    options: { root: { type: 'string' }, client: { type: 'string' }, help: { type: 'boolean' } } })
  if (values.help || command !== 'sign-in') return process.stdout.write(usage)
  process.stdout.write(`${JSON.stringify(await signIn(values), null, 2)}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`)
    process.exitCode = 1
  })
}
