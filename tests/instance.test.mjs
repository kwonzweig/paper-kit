// scripts/instance.mjs and scripts/drive.mjs: what the scripts read about an instance, how they call
// its API, and how the instance signs in to Google Drive.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { call } from '../scripts/api.mjs'
import { execute, signIn } from '../scripts/drive.mjs'
import { boardApi, paperclipApi, readInstance } from '../scripts/instance.mjs'
import { host, write } from './helpers/upkeep-host.mjs'

/** A server that gives the answers in turn and records the requests. */
async function server(t, answers) {
  const requests = []
  const listener = http.createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    requests.push({ method: request.method, url: request.url, key: request.headers.authorization, body })
    const [status, content, headers = {}] = answers.length > 1 ? answers.shift() : answers[0]
    response.writeHead(status, headers).end(content)
  })
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  t.after(() => listener.close())
  return { requests, port: listener.address().port, origin: `http://127.0.0.1:${listener.address().port}` }
}

test('reads the folders and ports that host-prepare recorded, and refuses a folder without them', async (t) => {
  const h = await host(t)
  const instance = await readInstance(h.root)
  assert.deepEqual([instance.folder, instance.origin, instance.databasePort], [h.folder, 'http://127.0.0.1:3100', 54329])
  await assert.rejects(readInstance('instance'), /absolute path/)
  await assert.rejects(readInstance(h.base), /not an instance that host-prepare set up/)
})

test('waits as long as Paperclip asks when it limits the calls', async (t) => {
  for (const [answer, expected] of [
    [[429, '{}', { 'retry-after': '7' }], 7000],
    [[429, '{"error":"busy","details":{"retryAfterSeconds":60}}'], 60_000],
    [[429, 'busy'], 60_000],
  ]) {
    const paused = []
    const { origin, requests } = await server(t, [answer, [200, '{"ok":true}']])
    const api = paperclipApi(origin, { wait: async (ms) => { paused.push(ms) } })
    assert.deepEqual(await api('POST', '/companies', { name: 'Moss' }), { ok: true })
    assert.deepEqual(paused, [expected])
    assert.deepEqual(requests.map(({ method, url, body }) => [method, url, body]), Array(2).fill(['POST', '/api/companies', '{"name":"Moss"}']))
  }
})

test('gives up after a while, and says at once what else went wrong', async (t) => {
  const limited = await server(t, [[429, 'busy']])
  await assert.rejects(paperclipApi(limited.origin, { wait: async () => {}, attempts: 3 })('GET', '/companies'), { status: 429 })
  assert.equal(limited.requests.length, 3)
  const refused = await server(t, [[403, '{"error":"Board access required"}']])
  await assert.rejects(paperclipApi(refused.origin)('GET', '/companies'), { status: 403, message: /GET \/companies answered 403: .*Board access required/ })
  assert.equal(refused.requests.length, 1)
})

test('uses the Board sign-in that the instance stored for its own port', async (t) => {
  const h = await host(t)
  const { origin, port, requests } = await server(t, [[200, '[]']])
  const instance = { ...await readInstance(h.root), origin, port }
  await (await boardApi(instance))('GET', '/companies')
  await write(path.join(h.root, 'data', 'auth.json'), JSON.stringify({ version: 1, credentials: {
    'http://localhost:1': { apiBase: 'http://localhost:1', token: 'another' }, [origin]: { apiBase: `http://localhost:${port}`, token: 'board' } } }))
  await (await boardApi(instance))('GET', '/companies')
  assert.deepEqual(requests.map((request) => request.key), [undefined, 'Bearer board'])
})

test('calls the API from the command line, and says how to sign in again when the sign-in ended', async (t) => {
  const h = await host(t)
  const { port, requests } = await server(t, [[200, '{"id":"moss"}'], [200, '[]'], [401, '{"error":"Unauthorized"}']])
  const file = path.join(h.root, 'paper-kit-host.json')
  const receipt = JSON.parse(await fs.readFile(file, 'utf8'))
  await write(file, JSON.stringify({ ...receipt, target: { ...receipt.target, port } }))
  const body = await write(path.join(h.base, 'company.json'), '{"name":"Moss"}')
  assert.deepEqual(await call([h.root, 'post', '/api/companies', `@${body}`]), { id: 'moss' })
  assert.deepEqual(await call([h.root, 'GET', '/companies']), [])
  assert.deepEqual(requests.map(({ method, url, body }) => [method, url, body]), [['POST', '/api/companies', '{"name":"Moss"}'], ['GET', '/api/companies', '']])
  await assert.rejects(call([h.root, 'GET', '/companies']), { status: 401, message: /401: .*Unauthorized.*\n.*paperclip auth login --instance-admin/ })
})

test('signs in to Google Drive with the client the person made, and keeps it to the instance', async (t) => {
  const h = await host(t)
  const client = await write(path.join(h.base, 'client.json'), JSON.stringify({ installed: { client_id: 'the-id', client_secret: 'the-secret' } }))
  await assert.rejects(signIn({ root: h.root }, { exec: h.exec }), /--client/)
  assert.deepEqual(await signIn({ root: h.root, client }, { exec: h.exec }), { signedIn: true, freeBytes: 10 * 1024 ** 3 })
  const file = path.join(h.root, 'home/.config/rclone/rclone.conf')
  assert.equal(await fs.readFile(file, 'utf8'), '[drive]\ntype = drive\nscope = drive.file\nclient_id = the-id\nclient_secret = the-secret\n')
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600)
  assert.deepEqual(h.calls[0], ['rclone', 'config', 'reconnect', 'drive:'])
  // A sign-in that Google ended is renewed without the client file.
  await signIn({ root: h.root }, { exec: h.exec })
  await assert.rejects(signIn({ root: h.root, client: await write(path.join(h.base, 'web.json'), '{"web":{}}') }, { exec: h.exec }), /Desktop app/)
  await assert.rejects(signIn({ root: h.root, client: await write(path.join(h.base, 'secret'), 'GOCSPX-secret') }, { exec: h.exec }), (error) => /Desktop app/.test(error.message) && !error.message.includes('GOCSPX'))
})

test('says what a command had to say when it failed, without the notes around it', async () => {
  const script = (text) => [process.execPath, ['-e', `process.stderr.write(${JSON.stringify(text)}); process.exit(1)`]]
  await assert.rejects(execute(...script('2026/12/16 19:58:42 NOTICE: no config\n2026/12/16 19:58:42 CRITICAL: Failed to copy: no network\n')), { message: 'Failed to copy: no network' })
  await assert.rejects(execute(...script('')), /ended with 1/)
  await assert.rejects(execute('no-such-command', []), { message: 'no-such-command is not installed or not on PATH' })
})
