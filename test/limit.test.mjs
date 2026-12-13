import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../lib/api.mjs'

test('once the daily limit is used up, nothing is bought', async (t) => {
  const real = globalThis.fetch
  t.after(() => { globalThis.fetch = real })
  globalThis.fetch = async (url) => {
    assert.ok(!String(url).includes('openai'), 'OpenAI must not be called')
    return new Response(JSON.stringify({ steps: [{ type: 'command', text: 'x', ok: true }] }))
  }
  const store = { get: async () => null, put: async () => {}, take: async () => false }
  const request = new Request('https://app.example/api/script', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: `r${'b'.repeat(20)}`, style: 'noir' }) })
  assert.equal((await api(request, { OPENAI_API_KEY: 'x' }, store)).status, 429)
})
