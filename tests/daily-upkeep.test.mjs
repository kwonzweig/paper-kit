// scripts/daily-upkeep.mjs: what a day's run removes, copies and keeps, what it reports when a part
// fails, and what install sets up in Paperclip.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { KEEP, install, run, upkeep } from '../scripts/daily-upkeep.mjs'
import { COMPANY, DAY, DRIVE, exists, filesIn, host, write } from './helpers/upkeep-host.mjs'

const NOW = new Date(2026, 11, 16, 9, 0, 0)
const ago = (days) => NOW.getTime() - days * DAY
const plenty = async () => [{ name: 'this disk', free: 400 * 1024 ** 3 }]
const big = Buffer.alloc(1024 ** 2)

/** Runs a day on the host and gives the report. */
const day = (h, options = {}) => upkeep({ root: h.root, drive: DRIVE, asm: h.asm, company: COMPANY },
  { api: async () => null, exec: h.exec, now: NOW, processes: async () => '', disks: plenty, ...options })

test('a good day removes what is old, backs up and leaves one database backup here', async (t) => {
  const h = await host(t)
  const oldLog = await write(path.join(h.folder, 'data/run-logs', COMPANY, 'agent', 'old.ndjson'), 'x', ago(31))
  const newLog = await write(path.join(h.folder, 'data/run-logs', COMPANY, 'agent', 'new.ndjson'), 'x', ago(29))
  const oldDownload = await write(path.join(h.root, 'home/.npm/_cacache/content-v2/sha512/aa/bb/old'), 'x', ago(31))
  const otherHome = await write(path.join(h.root, 'home/.config/settings.json'), 'x', ago(300))
  for (const name of ['paperclip-20261214-090000.sql.gz', 'paperclip-20261215-090000.sql.gz']) await write(path.join(h.folder, 'data/backups', name))
  const mine = await write(path.join(h.folder, 'data/backups', 'before-the-move.sql.gz'))

  const report = await day(h)
  assert.deepEqual(report.problems, [])
  for (const file of [oldLog, oldDownload]) assert.equal(await exists(file), false, file)
  for (const file of [newLog, otherHome, mine]) assert.ok(await exists(file), file)
  assert.deepEqual(await filesIn(path.join(h.folder, 'data/backups')), ['before-the-move.sql.gz', 'paperclip-20261216-090001.sql.gz'])
  assert.deepEqual(await filesIn(h.drive), ['2026-12-16/database.sql.gz', '2026-12-16/files.tar.gz'])
})

test('the files in a backup hold the instructions, the skills and the ASM checkout, and no sign-in, key or package folder', async (t) => {
  const h = await host(t)
  await day(h)
  const out = path.join(h.base, 'out')
  await fs.mkdir(out)
  await h.exec('tar', ['-xzf', path.join(h.drive, '2026-12-16/files.tar.gz'), '-C', out])
  assert.deepEqual(await filesIn(out), ['asm/.git/HEAD', 'backup.json', `companies/${COMPANY}/agents/cao/instructions/AGENTS.md`, `skills/${COMPANY}/notes/SKILL.md`])
  const about = JSON.parse(await fs.readFile(path.join(out, 'backup.json'), 'utf8'))
  assert.deepEqual([about.paperclip, about.root, about.instanceId, about.asm], ['2026.1214.0', h.root, 'moss', h.asm])
})

test('Google Drive keeps seven calendar days from the latest complete backup', async (t) => {
  const h = await host(t)
  for (const day of ['06', '09', '10', '13']) {
    for (const name of ['database.sql.gz', 'files.tar.gz']) await write(path.join(h.drive, `2026-12-${day}`, name))
  }
  await write(path.join(h.drive, '2026-12-07', 'files.tar.gz'))
  await write(path.join(h.drive, '2026-12-18', 'database.sql.gz'))
  await write(path.join(h.drive, '2026-12-09', 'report.txt'))
  await write(path.join(h.drive, 'my notes', 'plan.txt'))
  const report = await day(h)
  assert.deepEqual(report.problems, [])
  assert.deepEqual((await fs.readdir(h.drive)).sort(), ['2026-12-09', '2026-12-10', '2026-12-13', '2026-12-16', '2026-12-18', 'my notes'])
  assert.deepEqual(await fs.readdir(path.join(h.drive, '2026-12-09')), ['report.txt'])
  assert.ok(report.done.some((line) => line.includes('3 daily backups')))
})

test('a second run on the same day preserves the first complete Drive backup', async (t) => {
  const h = await host(t)
  await day(h)
  const folder = path.join(h.drive, '2026-12-16')
  const first = await fs.readFile(path.join(folder, 'files.tar.gz'))
  await write(path.join(h.asm, 'another-file'))
  await day(h)
  assert.deepEqual(await fs.readdir(h.drive), ['2026-12-16'])
  assert.equal(await fs.readFile(path.join(folder, 'database.sql.gz'), 'utf8'), 'dump 1')
  assert.deepEqual(await fs.readFile(path.join(folder, 'files.tar.gz')), first)
  assert.deepEqual(await filesIn(path.join(h.folder, 'data/backups')), ['paperclip-20261216-090002.sql.gz'])
})

test('copies only this company’s files and keeps old Task attachments readable', async (t) => {
  const h = await host(t)
  const attachment = 'issues/closed/2026/10/01/build.zip'
  const archived = 'issues/old/archived.zip'
  await write(path.join(h.storage, COMPANY, attachment), big, ago(60))
  await write(path.join(h.storage, 'another-company', 'issues/old/build.zip'), big, ago(60))
  await write(path.join(h.drive, 'attachments', COMPANY, archived), 'the only copy')
  const report = await day(h, { api: async () => ({ status: 'done', completedAt: new Date(ago(31)).toISOString() }) })
  assert.deepEqual(report.problems, [])
  assert.ok(await exists(path.join(h.storage, COMPANY, attachment)))
  assert.deepEqual(await filesIn(path.join(h.drive, 'attachments')), [`${COMPANY}/${attachment}`, `${COMPANY}/${archived}`])
})

test('while Google Drive is unreachable it still cleans and keeps the last seven calendar days here', async (t) => {
  const h = await host(t)
  h.exec.offline = true
  const oldLog = await write(path.join(h.folder, 'data/run-logs', COMPANY, 'agent', 'old.ndjson'), 'x', ago(31))
  for (let n = 1; n <= 9; n += 1) await write(path.join(h.folder, 'data/backups', `paperclip-2026120${n}-090000.sql.gz`))
  for (const name of ['paperclip-20261210-080000.sql.gz', 'paperclip-20261210-090000.sql.gz', 'paperclip-20261215-090000.sql.gz']) {
    await write(path.join(h.folder, 'data/backups', name))
  }
  const attachment = await write(path.join(h.storage, COMPANY, 'issues/closed/2026/10/01/build.zip'), big, ago(60))
  const report = await day(h, { api: async () => ({ status: 'done', completedAt: new Date(ago(50)).toISOString() }) })
  assert.deepEqual(report.problems, ["Copying attachments to Google Drive: couldn't fetch token: invalid_grant"])
  assert.equal(await exists(oldLog), false)
  assert.ok(await exists(attachment))
  const kept = await filesIn(path.join(h.folder, 'data/backups'))
  assert.deepEqual(kept, ['paperclip-20261210-090000.sql.gz', 'paperclip-20261215-090000.sql.gz', 'paperclip-20261216-090001.sql.gz'])
})

test('a failed attachment copy does not publish the day or rotate an earlier Drive backup', async (t) => {
  const h = await host(t)
  await write(path.join(h.storage, COMPANY, 'issues/task/build.zip'), big)
  for (const name of ['database.sql.gz', 'files.tar.gz']) await write(path.join(h.drive, '2026-12-02', name))
  const exec = async (command, args, options) => {
    if (command === 'rclone' && args.includes('copy') && args.some((arg) => arg.startsWith(`${DRIVE}/attachments`))) throw new Error('copy interrupted')
    return h.exec(command, args, options)
  }
  const report = await day(h, { exec })
  assert.deepEqual(report.problems, ['Copying attachments to Google Drive: copy interrupted'])
  assert.deepEqual(await filesIn(h.drive), ['2026-12-02/database.sql.gz', '2026-12-02/files.tar.gz'])
  assert.deepEqual(await filesIn(path.join(h.folder, 'data/backups')), ['paperclip-20261216-090001.sql.gz'])
})

test('a failed database upload leaves an unfinished backup and keeps the previous successful day', async (t) => {
  const h = await host(t)
  for (const name of ['database.sql.gz', 'files.tar.gz']) await write(path.join(h.drive, '2026-12-02', name))
  const exec = async (command, args, options) => {
    if (command === 'rclone' && args.includes('lsjson') && args.some((arg) => arg.startsWith(`${DRIVE}/2026-12-16/database`))) {
      return JSON.stringify({ Size: 1 })
    }
    return h.exec(command, args, options)
  }
  const report = await day(h, { exec })
  assert.match(report.problems.join('\n'), /database.sql.gz .*size/)
  assert.ok(await exists(path.join(h.drive, '2026-12-02', 'database.sql.gz')))
  assert.equal(await exists(path.join(h.drive, '2026-12-16', 'database.sql.gz')), false)
  assert.deepEqual((await day(h)).problems, [])
  assert.equal(await exists(path.join(h.drive, '2026-12-02')), false)
  assert.equal(await fs.readFile(path.join(h.drive, '2026-12-16', 'database.sql.gz'), 'utf8'), 'dump 2')
})

test('a failed database dump cannot displace the local fallback', async (t) => {
  const h = await host(t)
  const backups = path.join(h.folder, 'data/backups')
  await write(path.join(backups, 'paperclip-20261101-090000.sql.gz'), 'fallback')
  const exec = async (command, args, options) => {
    if (args.includes('db:backup')) {
      await write(path.join(args[args.indexOf('--dir') + 1], 'paperclip-20261216-090000.sql.gz'), 'partial')
      throw new Error('dump interrupted')
    }
    return h.exec(command, args, options)
  }
  const report = await day(h, { exec })
  assert.deepEqual(report.problems, ['Backing up the database: dump interrupted'])
  assert.deepEqual(await filesIn(backups), ['paperclip-20261101-090000.sql.gz'])
})

test('a disk that is nearly full is a problem, with how much is left', async (t) => {
  const h = await host(t)
  const report = await day(h, { disks: async () => [{ name: 'this disk', free: 800 * 1024 ** 3 }, { name: 'Windows disk C:', free: 12 * 1024 ** 3 }] })
  assert.deepEqual(report.problems, ['Checking the disk: only 12.0 GB is free on Windows disk C:. Free some space before Paperclip stops.'])
  assert.ok(report.done.some((line) => line.startsWith('Size here: database')))
})

test('a Google Drive that is nearly full is a problem while the backup still counts', async (t) => {
  const h = await host(t)
  await write(path.join(h.folder, 'data/backups', 'paperclip-20261215-090000.sql.gz'))
  h.exec.driveFree = 0.5 * 1024 ** 3
  const report = await day(h)
  assert.deepEqual(report.problems, ['Checking Google Drive: only 512 MB is left on it. Make room before the next copies fail.'])
  assert.deepEqual(await filesIn(path.join(h.folder, 'data/backups')), ['paperclip-20261216-090001.sql.gz'])
})

test('cuts the log that macOS keeps adding to, and keeps its end', async (t) => {
  const h = await host(t)
  const log = path.join(h.folder, 'logs', 'service.log')
  await write(log, Buffer.concat([Buffer.alloc(KEEP.serviceLogBytes, 'a'), Buffer.from('the last line\n')]))
  const other = await write(path.join(h.folder, 'logs', 'service.err.log'), 'short')
  await day(h)
  const text = await fs.readFile(log, 'utf8')
  assert.equal(text.length, KEEP.serviceLogBytes / 10)
  assert.ok(text.endsWith('the last line\n'))
  assert.equal(await fs.readFile(other, 'utf8'), 'short')
})

const ENV = { PAPERCLIP_COMPANY_ID: COMPANY, PAPERCLIP_AGENT_ID: 'upkeep', PAPERCLIP_API_KEY: 'key', PAPERCLIP_RUN_ID: 'run-2', PAPERCLIP_API_URL: 'http://127.0.0.1:3100' }

/** A Paperclip that holds Tasks and takes changes to them. */
function tasksApi(tasks) {
  const changes = []
  const api = async (method, route, body) => {
    const url = new URL(route, 'http://paperclip')
    if (method === 'GET' && url.pathname === `/companies/${COMPANY}/issues`) {
      const open = url.searchParams.get('status').split(',')
      return tasks.filter((task) => open.includes(task.status) && ['assigneeAgentId', 'originKind', 'originId']
        .every((field) => !url.searchParams.has(field) || task[field] === url.searchParams.get(field)))
    }
    const task = tasks.find((item) => route === `/issues/${item.id}`)
    if (method === 'PATCH' && task) {
      changes.push([task.identifier, body])
      return Object.assign(task, body)
    }
    throw new Error(`${method} ${route}`)
  }
  return { api, changes }
}
const routineTask = (id, fields = {}) => ({ id, identifier: id.toUpperCase(), status: 'in_progress', originKind: 'routine_execution', originId: 'routine',
  assigneeAgentId: 'upkeep', assigneeUserId: null, responsibleUserId: 'person', ...fields })
const runDay = (h, { api }, options = {}) => run({ root: h.root, drive: DRIVE, asm: h.asm },
  { env: ENV, fetchApi: () => api, exec: h.exec, now: NOW, processes: async () => '', disks: plenty, ...options })

test('a run that goes through closes its Task and the open one of an earlier day', async (t) => {
  const h = await host(t)
  const paperclip = tasksApi([routineTask('t-1', { status: 'todo', assigneeAgentId: null, assigneeUserId: 'person' }), routineTask('t-2', { executionRunId: 'run-2' })])
  await runDay(h, paperclip)
  assert.deepEqual(paperclip.changes.map(([task, { status }]) => [task, status]), [['T-1', 'done'], ['T-2', 'done']])
  assert.match(paperclip.changes[1][1].comment, /^The daily upkeep went through\./)
})

test('a run with a problem gives its Task to the person, says why, and leaves one Task open', async (t) => {
  const h = await host(t)
  h.exec.offline = true
  const paperclip = tasksApi([routineTask('t-1', { status: 'todo', assigneeAgentId: null, assigneeUserId: 'person' }), routineTask('t-2', { executionRunId: 'run-2' })])
  await runDay(h, paperclip)
  const [[, earlier], [, today]] = paperclip.changes
  assert.equal(earlier.status, 'done')
  assert.deepEqual([today.status, today.assigneeAgentId, today.assigneeUserId], ['todo', null, 'person'])
  assert.match(today.comment, /^The daily upkeep needs you\.\n\n- Copying the backup to Google Drive: couldn't fetch token/)
})

test('an error nobody expected reaches the person too', async (t) => {
  const h = await host(t)
  await fs.rm(path.join(h.root, 'paper-kit-host.json'))
  const paperclip = tasksApi([routineTask('t-2', { executionRunId: 'run-2' })])
  await runDay(h, paperclip)
  assert.equal(paperclip.changes[0][1].assigneeUserId, 'person')
  assert.match(paperclip.changes[0][1].comment, /needs you\.\n\n- .* is not an instance that host-prepare set up/)
})

test('a Task that someone else gave the employee goes back untouched, and no upkeep runs for it', async (t) => {
  const h = await host(t)
  const paperclip = tasksApi([{ id: 'x', identifier: 'X', status: 'todo', originKind: 'manual', assigneeAgentId: 'upkeep', createdByUserId: 'boss' }])
  assert.equal(await runDay(h, paperclip), null)
  assert.deepEqual(paperclip.changes.map(([, change]) => [change.assigneeAgentId, change.assigneeUserId, change.status]), [[null, 'boss', 'todo']])
  assert.deepEqual(h.calls, [])
})

test('run works only as a Paperclip run', async () => {
  await assert.rejects(run({}, { env: {} }), /press Run on the Daily upkeep routine/)
})

/** A Paperclip that install can set up. `outcome` is what the first run makes of its Task. */
function setupApi(outcome = { status: 'done' }) {
  const state = { agents: [{ id: 'cao', name: 'CAO', role: 'ceo', status: 'idle', adapterType: 'codex_local' }], routines: [], calls: [], board: 'local-board', company: 'active' }
  const api = async (method, route, body) => {
    state.calls.push(`${method} ${route}`)
    const [, kind, id, part] = route.split('/')
    if (route === '/cli-auth/me') return { userId: state.board }
    if (route === `/companies/${COMPANY}`) return { id: COMPANY, status: state.company }
    if (route === `/companies/${COMPANY}/agents`) {
      if (method === 'GET') return state.agents
      // Paperclip pauses a new employee for a moment, checks it and wakes it itself.
      const agent = { id: 'upkeep', status: 'paused', lifecycleState: 'verifying', ...body }
      state.agents.push(agent)
      return agent
    }
    if (kind === 'agents' && method === 'PATCH') return Object.assign(state.agents.find((item) => item.id === id), body)
    if (kind === 'agents' && part === 'resume') return Object.assign(state.agents.find((item) => item.id === id), { status: 'idle' })
    if (route === `/companies/${COMPANY}/routines`) {
      if (method === 'GET') return state.routines
      const routine = { id: 'routine', triggers: [], ...body }
      state.routines.push(routine)
      return routine
    }
    if (kind === 'routines' && part === 'triggers') return state.routines[0].triggers.push({ id: 'trigger', nextRunAt: '2026-12-17T00:00:00.000Z', ...body })
    if (kind === 'routines' && part === 'run') return { linkedIssueId: 'task' }
    if (kind === 'routines') return method === 'PATCH' ? Object.assign(state.routines[0], body) : state.routines[0]
    if (kind === 'routine-triggers') return Object.assign(state.routines[0].triggers[0], body)
    if (route === '/issues/task/live-runs') return []
    if (route === '/issues/task') return { identifier: 'MOS-1', ...outcome }
    if (route === '/issues/task/comments') return [{ body: 'The daily upkeep needs you.\n\n- Copying: no' }]
    throw new Error(`${method} ${route}`)
  }
  return { state, api }
}
const setUp = (h, paperclip, options = {}) => install({ root: h.root, company: COMPANY, drive: DRIVE, asm: h.asm, time: '09:30', timeZone: 'Asia/Seoul', ...options },
  { api: paperclip.api, exec: h.exec, wait: async () => {}, log: () => {} })

test('install makes a script employee under the CAO, a daily schedule and a first run, and a second time changes them in place', async (t) => {
  const h = await host(t)
  const paperclip = setupApi()
  const result = await setUp(h, paperclip)
  const [, employee] = paperclip.state.agents, [routine] = paperclip.state.routines
  assert.deepEqual([employee.adapterType, employee.reportsTo], ['process', 'cao'])
  assert.equal(employee.adapterConfig.command, '/opt/node/bin/node')
  assert.deepEqual(employee.adapterConfig.args.slice(1), ['run', '--root', h.root, '--drive', DRIVE, '--asm', h.asm])
  assert.deepEqual([routine.assigneeAgentId, routine.status], ['upkeep', 'active'])
  assert.deepEqual(routine.triggers.map((item) => [item.cronExpression, item.timezone, item.enabled]), [['30 9 * * *', 'Asia/Seoul', true]])
  assert.equal(result.nextRunAt, '2026-12-17T00:00:00.000Z')
  assert.ok(!paperclip.state.calls.some((call) => call.endsWith('/resume')))

  // The instance got a sign-in since: what goes wrong has to reach the person who signs in now.
  paperclip.state.board = 'person'
  await setUp(h, paperclip, { time: '22:05' })
  assert.equal(routine.responsibleUserId, 'person')
  assert.deepEqual([paperclip.state.agents.length, paperclip.state.routines.length, routine.triggers.length], [2, 1, 1])
  assert.equal(routine.triggers[0].cronExpression, '5 22 * * *')
  // An employee that was there and paused has to work again.
  assert.equal(employee.status, 'idle')
})

test('install in a paused company does the upkeep itself, since a run there would leave its Task waiting for a person', async (t) => {
  const h = await host(t)
  const paperclip = setupApi()
  paperclip.state.company = 'paused'
  const result = await install({ root: h.root, company: COMPANY, drive: DRIVE, asm: h.asm },
    { api: paperclip.api, exec: h.exec, wait: async () => {}, log: () => {}, now: NOW, processes: async () => '', disks: plenty })
  assert.ok(!paperclip.state.calls.some((call) => call.endsWith('/run')))
  assert.deepEqual([result.firstRun, result.nextRunAt], [null, '2026-12-17T00:00:00.000Z'])
  assert.deepEqual(await filesIn(h.drive), ['2026-12-16/database.sql.gz', '2026-12-16/files.tar.gz'])
  // The routine is on, so it runs as soon as the company is active again.
  assert.equal(paperclip.state.routines[0].status, 'active')
})

test('install stops when the first run needs the person, and refuses wrong arguments before it changes anything', async (t) => {
  const h = await host(t)
  await assert.rejects(setUp(h, setupApi({ status: 'todo', assigneeUserId: 'person' })), /MOS-1:\nThe daily upkeep needs you/)
  for (const [options, reason] of [[{ time: '25:00' }, /--time/], [{ drive: 'Paperclip' }, /--drive/], [{ drive: 'drive:' }, /--drive/], [{ asm: path.join(h.root, 'nowhere') }, /--asm/]]) {
    const paperclip = setupApi()
    await assert.rejects(setUp(h, paperclip, options), reason)
    assert.deepEqual(paperclip.state.calls, [])
  }
})
