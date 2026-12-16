// Calls the API of a company's Paperclip as the Board, with the sign-in that the instance stored.
// INSTALL.md and the manual use it, so a call is the same with and without a Board login.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { boardApi, readInstance } from './instance.mjs'

const usage = `Paper Kit API call

  node scripts/api.mjs <root> <METHOD> <path> [<JSON> | @<file with JSON>]

  node scripts/api.mjs /home/moss/instance GET /api/companies
`

export async function call([root, method, route, body]) {
  if (!route?.startsWith('/')) throw new Error(usage)
  const api = await boardApi(await readInstance(root))
  const data = body?.startsWith('@') ? await fs.readFile(body.slice(1), 'utf8') : body
  return api(method.toUpperCase(), route.replace(/^\/api(?=\/)/, ''), data && JSON.parse(data))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  call(process.argv.slice(2)).then((answer) => process.stdout.write(`${JSON.stringify(answer, null, 2)}\n`), (error) => {
    process.stderr.write(`${error.message}\n`)
    process.exitCode = 1
  })
}
