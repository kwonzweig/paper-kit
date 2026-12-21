// Finishes a confirmed installation: checks the company against the setup choices, installs the daily
// upkeep, proves that its first backup can be restored, turns the weekly cleanup on and writes the
// result that the setup page shows. It can be run again.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { install } from './daily-upkeep.mjs'
import { driveFolder, execute } from './drive.mjs'
import { PRESETS, checkAsaHiring, checkHeartbeat, findPresetAgent, presetHeartbeat } from './import.mjs'
import { boardApi, readInstance } from './instance.mjs'
import { checkBackup } from './restore.mjs'
import { normalizeConfig } from './setup-form.mjs'

function required(condition, message) {
  if (!condition) throw new Error(message)
}

const samePlace = async (folder, place) => typeof folder === 'string' && path.isAbsolute(folder)
  && await fs.realpath(folder).catch(() => null) === place

/** The company keeps its ASM changes on a branch of its own, and a push cannot reach the repo it cloned. */
async function checkAsm(checkout, exec) {
  const git = async (...args) => (await exec('git', ['-C', checkout, ...args])).trim()
  const branch = await git('branch', '--show-current')
  required(branch && branch !== 'main', `The ASM checkout is on ${branch || 'no branch'}. Switch it to the company's own: git -C "${checkout}" switch -c company`)
  required(await git('remote', 'get-url', '--push', '--all', 'origin') === 'no-push',
    `ASM must have only the no-push destination. Remove extra push URLs, then run: git -C "${checkout}" remote set-url --push origin no-push`)
}

/** Turns the weekly Disk cleanup on, in the folder where this company's runs work. */
async function turnOnCleanup({ api, company, folder }) {
  const routine = (await api('GET', `/companies/${company}/routines`)).find((item) => item.title === 'Disk cleanup' && item.status !== 'archived')
  required(routine, 'Import the routines first: node scripts/import.mjs routines')
  const recorded = /^Cleanup folders: ./m.test(routine.description)
  await api('PATCH', `/routines/${routine.id}`, { status: 'active', ...(!recorded && { description: `${routine.description}\n\nCleanup folders: ${folder}` }) })
  const { triggers } = await api('GET', `/routines/${routine.id}`)
  const schedule = triggers.find((item) => item.kind === 'schedule')
  if (schedule) {
    if (!schedule.enabled) await api('PATCH', `/routine-triggers/${schedule.id}`, { enabled: true })
    return
  }
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  await api('POST', `/routines/${routine.id}/triggers`, { kind: 'schedule', cronExpression: '0 10 * * 0', timezone, enabled: true })
}

export async function finishSetup({ config, root, company, project, asm, result, heartbeat = [], expectAsaHiring }, { api, exec = execute, installUpkeep = install, check = checkBackup } = {}) {
  required(path.isAbsolute(asm), 'Use an absolute path for the company ASM checkout.')
  const output = path.resolve(result ?? path.join(path.dirname(config), 'setup-result.json'))
  required(output !== path.resolve(config), 'The result and setup config must be different files.')
  const choices = normalizeConfig(JSON.parse(await fs.readFile(config, 'utf8')))
  const instance = await readInstance(root)
  api ??= await boardApi(instance)
  const checkout = await fs.realpath(asm)
  const [org, agents, asmProject, workspaces] = await Promise.all([api('GET', `/companies/${company}`),
    api('GET', `/companies/${company}/agents`), api('GET', `/projects/${project}`), api('GET', `/projects/${project}/workspaces`)])
  required(org.name === choices.companyName && org.description?.includes(choices.purpose) && org.status === 'active',
    'Check that the company is active and has the confirmed name and purpose.')
  required(asmProject.companyId === company && await samePlace(workspaces.find((item) => item.isPrimary)?.cwd, checkout),
    'Check that the company ASM project uses this checkout as its primary workspace.')
  const team = PRESETS.map((id) => findPresetAgent(agents, id))
  const [cao, ar, asa] = team
  required(cao?.role === 'ceo' && ar?.reportsTo === cao.id && asa?.reportsTo === cao.id && team.every((agent) => ['idle', 'active', 'running'].includes(agent.status)),
    'CAO, AI Resources and AI Slop Auditor must be enabled. AI Resources and AI Slop Auditor must report to CAO.')
  checkAsaHiring(asa, expectAsaHiring)
  const overrides = new Map()
  for (const choice of heartbeat) {
    const [id, value, ...extra] = choice.split('=')
    required(PRESETS.includes(id) && value && !extra.length && !overrides.has(id), 'Use --heartbeat <preset>=<seconds|off> once per override.')
    overrides.set(id, value)
  }
  PRESETS.forEach((id, index) => checkHeartbeat(team[index], presetHeartbeat(id, overrides.get(id))))
  required(await samePlace(ar.adapterConfig?.cwd, checkout), 'Check that AI Resources uses the company ASM checkout as its working folder.')
  await checkAsm(checkout, exec)

  const drive = driveFolder(org.name)
  const { nextRunAt } = await installUpkeep({ root, company, drive, asm: checkout }, { api, exec })
  const { day } = await check({ root, drive }, { exec })
  await turnOnCleanup({ api, company, folder: path.join(root, 'home') })
  const companyUrl = `${instance.origin}/${encodeURIComponent(org.issuePrefix)}`
  const ready = { status: 'ready', companyName: org.name, companyUrl, caoUrl: `${companyUrl}/agents/${encodeURIComponent(cao.urlKey || cao.id)}`,
    asmWorkspace: checkout, presets: team.map((agent) => agent.name),
    backup: { folder: drive.slice(drive.indexOf(':') + 1), restoredDay: day, verifiedAt: new Date().toISOString(), nextRunAt } }
  const temporary = `${output}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(temporary, `${JSON.stringify(ready, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    await fs.rename(temporary, output)
  } finally {
    await fs.rm(temporary, { force: true })
  }
  return ready
}

const usage = `Paper Kit finish setup

  node scripts/finish-setup.mjs --config <setup.json> --root <root> --company <company id>
                                --project <ASM project id> --asm <checkout> [--result <setup-result.json>]
                                [--heartbeat <preset>=<seconds|off> ...] [--expect-asa-hiring]
`

async function main(argv) {
  const needed = ['config', 'root', 'company', 'project', 'asm']
  const { values } = parseArgs({ args: argv, options: { ...Object.fromEntries([...needed, 'result'].map((name) => [name, { type: 'string' }])),
    heartbeat: { type: 'string', multiple: true }, 'expect-asa-hiring': { type: 'boolean' }, help: { type: 'boolean' } } })
  if (values.help) return process.stdout.write(usage)
  for (const name of needed) required(values[name], `Missing --${name}.\n\n${usage}`)
  const { companyUrl, backup } = await finishSetup({ ...values, expectAsaHiring: values['expect-asa-hiring'] })
  process.stdout.write(`Company ready at ${companyUrl}. Its first backup was restored. Next one ${backup.nextRunAt}.\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`)
    process.exitCode = 1
  })
}
