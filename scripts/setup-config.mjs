const repoName = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i
const controls = /[\p{Cc}\p{Cf}]/u
export const maxSetupBytes = 32 * 1024
const lineBreaks = /[\t\r\n]/g

export class RequestError extends Error {
  constructor(status, code, field) {
    super(code)
    this.status = status
    this.field = field
  }
}

export function invalid(field) {
  throw new RequestError(400, 'invalid-field', field)
}

export function record(value, field, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(field)
  if (keys && Object.keys(value).some(key => !keys.includes(key))) invalid(field)
  return value
}

export function text(value, field, maxLength, multiline = false) {
  const cleaned = typeof value === 'string' ? value.trim() : ''
  const checked = multiline ? cleaned.replace(lineBreaks, '') : cleaned
  if (!cleaned || cleaned.length > maxLength || controls.test(checked)) invalid(field)
  return cleaned
}

export function httpUrl(value, field) {
  const raw = text(value, field, 2048)
  if (!/^https?:\/\//.test(raw) || /[\\\s]/u.test(raw)) invalid(field)
  let url
  try {
    url = new URL(raw)
  } catch {
    invalid(field)
  }
  if (url.username || url.password) invalid(field)
  return url
}

function teamFolder(value) {
  if (value === null || value === undefined || value === '') return null
  const field = 'teamPackage'
  const url = httpUrl(value, field)
  if (url.origin !== 'https://github.com' || url.search || url.hash) invalid(field)
  const segments = url.pathname.replace(/\/$/, '').split('/').slice(1)
  const [owner, repository, page] = segments
  if (segments.length < 5 || !repoName.test(`${owner}/${repository}`) || page !== 'tree') invalid(field)
  for (const segment of segments.slice(3)) {
    let decoded
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      invalid(field)
    }
    if (!decoded || decoded === '.' || decoded === '..' || /[\\/]/u.test(decoded) || controls.test(decoded)) invalid(field)
  }
  return url.href.replace(/\/$/, '')
}

function accountChoices(value, accountIds) {
  if (!Array.isArray(value) || value.length === 0) invalid('accounts')
  const guides = new Set()
  const custom = new Map()
  for (const choice of value) {
    if (typeof choice === 'string') {
      if (!accountIds.includes(choice) || guides.has(choice)) invalid('accounts')
      guides.add(choice)
    } else {
      const { name } = record(choice, 'accounts', ['name'])
      const label = text(name, 'accounts', 120)
      const key = label.toLowerCase().normalize('NFC')
      if (custom.has(key)) invalid('accounts')
      custom.set(key, { name: label })
    }
  }
  return [...accountIds.filter(id => guides.has(id)), ...custom.values()]
}

export function normalizeSetupChoices(value, accountIds) {
  const input = record(value, 'config', ['companyName', 'purpose', 'accounts', 'teamPackage', 'comments'])
  const companyName = text(input.companyName, 'companyName', 120)
  const purpose = text(input.purpose, 'purpose', 2000, true)
  const comments = input.comments === undefined || (typeof input.comments === 'string' && !input.comments.trim())
    ? '' : text(input.comments, 'comments', 2000, true)
  return {
    companyName,
    purpose,
    accounts: accountChoices(input.accounts, accountIds),
    teamPackage: teamFolder(input.teamPackage),
    ...(comments && { comments })
  }
}

export function setupFileJson(value) {
  const json = JSON.stringify(value, null, 2) + '\n'
  if (new TextEncoder().encode(json).length > maxSetupBytes) throw new RequestError(413, 'setup-file-too-large')
  return json
}
