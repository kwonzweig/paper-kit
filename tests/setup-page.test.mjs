import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('the setup form submits choices to the paired installer', async () => {
  const script = await readFile(new URL('../setup/setup.js', import.meta.url), 'utf8')
  assert.match(script, /X-Paper-Kit-Install/)
  assert.match(script, /\['Install', '설치'\]/)
  assert.match(script, /\['Confirm settings', '설정 확정'\]/)
  assert.match(script, /field\('additionalRequests', 'comments', \{multiline: true/)
  assert.doesNotMatch(script, /teamPackage|serializePortableSetup|downloadSetup/)
  assert.match(script, /backed up to your Google Drive every day/)
})

test('only an unstarted paired installation offers to resend confirmed settings', async () => {
  const script = await readFile(new URL('../setup/setup.js', import.meta.url), 'utf8')
  assert.ok(script.includes("portable && result.status === 'needs-attention' && result.message === 'runner-not-started'"))
  assert.ok(script.includes("await api('POST', state.config)"))
})
