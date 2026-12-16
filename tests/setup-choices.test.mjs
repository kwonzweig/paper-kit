import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSetupChoices } from '../scripts/setup-config.mjs'

const choices = {
  companyName: 'River Studio', purpose: 'Release a game', accounts: [{ name: 'Studio account' }]
}

test('the installation carries optional multiline requests', () => {
  const comments = 'Use the team I mentioned.\nKeep the first build small.'
  const saved = normalizeSetupChoices({ ...choices, comments: '  ' + comments + '  ' }, [])
  assert.equal(saved.comments, comments)
  assert.deepEqual(normalizeSetupChoices(saved, []), saved)
  assert.deepEqual(normalizeSetupChoices({ ...choices, comments: ' ' }, []), normalizeSetupChoices(choices, []))
})

test('install requests must be plain text', () => {
  for (const comments of [17, null, {}, 'x'.repeat(2001), 'a\u0000b']) {
    assert.throws(() => normalizeSetupChoices({ ...choices, comments }, []), error => error.field === 'comments')
  }
})
