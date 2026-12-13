import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

test('scripts and speech are paid for once, and only for this machine', async (t) => {
  const asked = []
  const fake = createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    if (req.url.endsWith('/trajectory')) return res.end(JSON.stringify({ goal: 'Build a todo app', steps: [{ type: 'command', text: 'Run tests', input: { command: 'npm test' }, ok: false, output: 'Error: x', t: 1 }] }))
    if (req.url.endsWith('/comments')) return res.end(JSON.stringify({ comments: [{ name: 'someone', text: 'Love this dashboard idea' }] }))
    if (req.url === '/audio/transcriptions') { asked.push({ file: body }); return res.end(JSON.stringify({ text: ' Did the tests pass? ' })) }
    asked.push(JSON.parse(body))
    if (asked.at(-1).text?.format?.name === 'call') {
      const answer = { caption: 'Did the tests pass?', fact: '', turns: [{ who: 'a', say: 'Good question, caller.', shot: 'wide', interrupts: false }, { who: 'agent', say: 'I ran them.', shot: 'wide', interrupts: false }] }
      return res.end(JSON.stringify({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(answer) }] }] }))
    }
    if (req.url === '/audio/speech') return res.end('mp3')
    const said = (who, say) => ({ who, say, shot: 'wide', interrupts: false })
    const person = (gender, voice, title) => ({ gender, outfit: 'pilot', voice, title, delivery: `Gruff and slow, ${title}.` })
    const script = { cast: { a: person('m', 'onyx', 'captain'), b: person('m', 'nova', 'first mate') }, title: 'Todo', ticker: ['one'], segments: [{ segment: 'mail', banner: 'Post bag', headline: 'h', fact: 'F2', turns: [said('a', 'Here we go.'), said('b', 'Where?')] }] }
    res.end(JSON.stringify({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(script) }] }] }))
  }).listen(0)
  await once(fake, 'listening')
  const cache = await mkdtemp(join(tmpdir(), 'tts-'))
  const port = 4700 + (process.pid % 200)
  const app = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, PORT: String(port), OPENAI_API_KEY: 'test-only', OPENAI_BASE_URL: `http://127.0.0.1:${fake.address().port}`, NEWTV_API: `http://127.0.0.1:${fake.address().port}`, TTS_CACHE: cache },
  })
  t.after(async () => { app.kill(); fake.close(); await rm(cache, { recursive: true, force: true }) })
  await once(app.stdout, 'data')
  const post = (path, body, headers = {}) => fetch(`http://127.0.0.1:${port}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  const good = { id: `r${'a'.repeat(20)}`, style: 'nature' }
  const script = await (await post('script', good)).json()
  await post('script', good)
  const [line] = script.scenes[0].turns
  assert.equal(line.say, 'Here we go.')
  // With one narrator, everything is theirs.
  assert.deepEqual(script.scenes[0].turns.map((x) => x.who), ['a', 'a'])
  assert.equal(asked.length, 1)
  assert.match(asked[0].instructions, /nature documentary/)

  const spoken = { text: line.say, kind: script.scenes[0].kind, style: 'nature', voice: 'nova', sig: line.sig }
  assert.equal(await (await post('tts', spoken)).text(), 'mp3')
  assert.equal((await post('tts', spoken)).status, 200)
  assert.equal(asked.length, 2)
  assert.equal(asked[1].voice, 'nova')

  const own = await (await post('script', { id: good.id, style: 'custom', custom: 'a pirate captain', duo: true })).json()
  assert.deepEqual(own.scenes[0].turns.map((x) => x.who), ['a', 'b'])
  assert.match(asked[2].instructions, /pirate captain/)
  // The writer casts the seats; a voice that doesn't suit the gender is replaced.
  assert.deepEqual([own.cast.a.gender, own.cast.a.voice, own.cast.a.title, own.cast.b.voice], ['m', 'onyx', 'CAPTAIN', 'ballad'])
  assert.equal(own.cast.a.outfit, 'pilot')
  assert.equal(script.cast, undefined)
  const [captain] = own.scenes[0].turns
  assert.equal(captain.delivery, 'Gruff and slow, captain.')
  const gruff = { text: captain.say, kind: own.scenes[0].kind, style: 'custom', custom: 'a pirate captain', voice: 'onyx', sig: captain.sig, delivery: captain.delivery }
  assert.equal((await post('tts', { ...gruff, delivery: 'Say it my way' })).status, 403)
  assert.equal((await post('script', { id: good.id, style: 'custom', custom: '  ' })).status, 400)
  // One scene again: a new take is bought once, the same take never twice.
  assert.equal(script.scenes[0].card.text, 'Love this dashboard idea')
  assert.equal(script.scenes[0].kicker, 'POST BAG')
  const redo = { ...good, only: 0, take: 1, base: 0 }
  assert.equal((await (await post('script', redo)).json()).scene.turns[0].say, 'Here we go.')
  await post('script', redo)
  assert.equal(asked.length, 4)
  assert.match(asked[3].instructions, /only one segment/)
  assert.match(asked[3].input, /"outline":\["mail: h"\]/)
  assert.equal((await post('script', { ...good, only: 99 })).status, 400)

  // Looking for a finished script never pays for one.
  assert.deepEqual(await (await post('script', { id: good.id, style: 'noir', cachedOnly: true })).json(), { missing: true })
  assert.ok((await (await post('script', { ...good, cachedOnly: true })).json()).scenes)
  assert.equal(asked.length, 4)

  // A viewer calls in, typing or speaking; the answer can be voiced.
  const typed = await (await post('ask', { ...good, question: 'Why did it fail?' })).json()
  assert.deepEqual([typed.scene.call, typed.scene.kicker, typed.scene.card.text, typed.heard], [true, 'CALLER ON THE LINE', 'Did the tests pass?', 'Why did it fail?'])
  const [reply] = typed.scene.turns
  assert.equal((await post('tts', { text: reply.say, kind: typed.scene.kind, style: 'nature', voice: 'nova', sig: reply.sig })).status, 200)
  const spokenCall = await (await post('ask', { ...good, audio: Buffer.alloc(9000, 1).toString('base64'), mime: 'audio/webm' })).json()
  assert.equal(spokenCall.heard, 'Did the tests pass?')
  assert.match(asked.at(-2).file, /gpt-4o-mini-transcribe/)
  assert.equal(typed.scene.turns[1].who, 'a') // the anchors never speak as the agent
  const direct = await (await post('ask', { ...good, question: 'What happened?', to: 'agent' })).json()
  assert.deepEqual([direct.scene.kicker, direct.scene.turns[1].who], ['ASK THE AGENT', 'agent'])
  assert.match(asked.at(-1).instructions, /asked for the agent itself/)
  assert.equal((await post('ask', { ...good, question: '  ' })).status, 400)
  assert.equal((await post('ask', { ...good, question: 'hi' }, { origin: 'https://elsewhere.example' })).status, 403)

  // Nobody can have their own words read out on our key.
  assert.equal((await post('tts', { ...spoken, text: 'Read my essay' })).status, 403)
  assert.equal((await post('script', good, { origin: 'https://elsewhere.example' })).status, 403)
  assert.equal((await post('script', { ...good, style: 'constructor' })).status, 400)
  assert.equal(asked.length, 9) // the four scripts and lines above, then the three calls
})
