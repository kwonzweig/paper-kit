// What the scripts share about an instance that host.mjs prepared: its folders and ports, read from
// the host receipt, and its API called as the Board.
import fs from 'node:fs/promises'
import path from 'node:path'

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function readInstance(root) {
  if (!root || !path.isAbsolute(root)) throw new Error('--root must be the absolute path of the instance directory.')
  let target
  try {
    ({ target } = JSON.parse(await fs.readFile(path.join(root, 'paper-kit-host.json'), 'utf8')))
  } catch (error) {
    throw new Error(`${root} is not an instance that host-prepare set up: ${error.message}`)
  }
  return { root, instanceId: target.instanceId, port: target.port, databasePort: target.databasePort, nodePath: target.nodePath,
    folder: path.join(root, 'data', 'instances', target.instanceId), origin: `http://127.0.0.1:${target.port}` }
}

/** The key that `<root>/paperclip auth login` stored. An instance without a login has none and needs none. */
async function boardKey({ root, port }) {
  const store = await fs.readFile(path.join(root, 'data', 'auth.json'), 'utf8').then(JSON.parse, () => null)
  return Object.values(store?.credentials ?? {}).find((item) => URL.parse(item.apiBase)?.port === String(port))?.token
}

/** How long Paperclip asks to wait when it answers 429, in milliseconds. */
function wantedPause(response, text) {
  let body
  try {
    body = JSON.parse(text)
  } catch {}
  const seconds = Number(response.headers.get('retry-after') ?? body?.retryAfterSeconds ?? body?.details?.retryAfterSeconds)
  return (Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 120) : 60) * 1000
}

/** Calls Paperclip's API with a key, or as the local Board without one. It waits when Paperclip limits the calls. */
export function paperclipApi(origin, { key, headers = {}, wait = pause, attempts = 12 } = {}) {
  return async (method, route, body) => {
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetch(`${origin}/api${route}`, { method, redirect: 'error', signal: AbortSignal.timeout(120_000),
        headers: { ...headers, ...(key && { authorization: `Bearer ${key}` }), ...(body && { 'content-type': 'application/json' }) },
        body: body && JSON.stringify(body) })
      const text = await response.text()
      if (response.ok) return text ? JSON.parse(text) : null
      if (response.status === 429 && attempt < attempts) {
        await wait(wantedPause(response, text))
        continue
      }
      const error = new Error(`${method} ${route} answered ${response.status}: ${text.slice(0, 500)}`)
      error.status = response.status
      throw error
    }
  }
}

export async function boardApi(instance, options = {}) {
  const api = paperclipApi(instance.origin, { key: await boardKey(instance), ...options })
  return (...request) => api(...request).catch((error) => {
    // The key of a sign-in ends after 30 days.
    if (error.status === 401 || error.status === 403) error.message += `\nIf the Board sign-in is missing or ended, make a new one: ${instance.root}/paperclip auth login --instance-admin`
    throw error
  })
}
