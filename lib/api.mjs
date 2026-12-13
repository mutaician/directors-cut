// The app's API, shared by the local server and the Cloudflare Worker.
//   GET  /api/nt      NewTv.Dev's public, read-only data
//   GET  /api/voices  is AI commentary available?
//   POST /api/script  write the commentary for one session
//                     (with `after`, only what happened since that step)
//   POST /api/tts     speak one line of a script this server wrote
import { buildShow, buildUpdate, applyScript, makeTitle, speakable } from '../public/story.js'
import { resolveStyle, OPENAI_VOICES, CUSTOM_MAX } from '../public/styles.js'
import { material, scriptRequest, readScript } from './writer.mjs'

// Only these public, read-only paths are ever requested upstream.
const ALLOWED = /^\/(live|runs|runs\/r[0-9a-f]{20}\/trajectory)$/

// How each kind of moment should sound.
const TONE = {
  open: 'Set the scene with anticipation, like a "previously on" recap.',
  ask: 'Curious: the human has just stepped in.',
  fail: 'Tense: a near miss.',
  win: 'Genuinely delighted. Lift your energy; this is the comeback.',
  build: 'Impressed and brisk, calling a big play.',
  finale: 'Warm and satisfied, a sign-off.',
}

const json = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')
const utf8 = (s) => new TextEncoder().encode(s)
const hash = async (value) => hex(await crypto.subtle.digest('SHA-256', utf8(JSON.stringify(value))))

// A signature shows a line came from our own script writer.
async function sign(secret, value) {
  const key = await crypto.subtle.importKey('raw', utf8(`tts:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, utf8(JSON.stringify(value))))
}

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status }
}

async function askOpenAI(env, path, request) {
  const res = await fetch(`${env.OPENAI_BASE_URL || 'https://api.openai.com/v1'}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(60_000),
  })
  if (res.ok) return res
  // A 400 explains a bad request. Other messages can quote part of the key.
  const why = res.status === 400 ? (await res.json().catch(() => ({}))).error?.message : ''
  console.error(`OpenAI ${path} failed: ${res.status} ${why ?? ''}`)
  throw new Refused(502, `OpenAI answered ${res.status}`)
}

const newtv = (env, path) => fetch(`${env.NEWTV_API || 'https://api.newtv.dev/v1'}${path}`, { headers: { 'user-agent': 'directors-cut' }, signal: AbortSignal.timeout(15_000) })

async function paidBody(env, request) {
  if (request.headers.get('content-type') !== 'application/json') throw new Refused(415, 'send JSON')
  // Other websites may not spend the key from a visitor's browser.
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) throw new Refused(403, 'wrong origin')
  if (!env.OPENAI_API_KEY) throw new Refused(501, 'no OpenAI key set')
  const body = await request.text()
  if (body.length > 4000) throw new Refused(413, 'too long')
  try { return JSON.parse(body) } catch { throw new Refused(400, 'not JSON') }
}

async function spend(store, request, bucket) {
  if (!(await store.take(bucket, request.headers.get('cf-connecting-ip') ?? 'local'))) throw new Refused(429, "today's limit is used up")
}

// The server reads the session itself, so a page can't feed the model anything.
async function script(env, store, request) {
  // `only` redoes one scene; `take` asks for a different version; `upto` is how
  // much of a live session the page's scenes were cut from.
  const { id, style, custom = '', duo = false, after = 0, upto: seen, only = null, take = 0 } = await paidBody(env, request)
  const voice = resolveStyle(style, custom)
  if (!/^r[0-9a-f]{20}$/.test(id ?? '') || !voice || !Number.isInteger(after) || after < 0) throw new Refused(400, 'unknown session or style')
  const upstream = await newtv(env, `/runs/${id}/trajectory`)
  if (!upstream.ok) throw new Refused(502, 'could not read that session')
  const full = await upstream.json()
  const upto = Number.isInteger(seen) && seen > 0 ? Math.min(seen, full.steps?.length ?? 0) : full.steps?.length ?? 0
  const run = { ...full, steps: (full.steps ?? []).slice(0, upto) }
  const show = after ? { title: makeTitle(run), live: !!run.live, stats: {}, scenes: buildUpdate(run, after) } : buildShow(run)
  if (!show.scenes.length) return json(200, { scenes: [], upto, live: !!run.live })
  if (only !== null && !show.scenes[only]) throw new Refused(400, 'no such scene')
  show.scenes.forEach((scene, i) => { scene.batch = { after, upto, i } })

  const model = env.OPENAI_SCRIPT_MODEL || 'gpt-6-luna'
  const wish = style === 'custom' ? String(custom).slice(0, CUSTOM_MAX) : ''
  // A live session grows every few seconds. Write a new script only when its
  // moments change, not for every step in between.
  const moments = (after ? show.scenes : show.scenes.slice(0, -1)).map((s) => [s.kind, s.at, s.headline])
  const key = `script:${await hash([model, id, style, wish, !!duo, after, moments, !!run.live, only, Number(take) || 0])}`
  let written = await store.get(key)
  if (written) written = JSON.parse(new TextDecoder().decode(written))
  else {
    await spend(store, request, 'script')
    const ask = scriptRequest(model, voice.write, material(run, show, only), { duo: !!duo, update: after > 0, redo: only !== null })
    written = readScript(await (await askOpenAI(env, '/responses', ask)).json())
    await store.put(key, utf8(JSON.stringify(written)))
  }
  if (only !== null) written.lines = written.lines.filter((l) => l.i === only)
  applyScript(show, written)
  for (const scene of show.scenes) {
    for (const turn of scene.turns ?? []) {
      if (!duo) turn.who = 'a'
      turn.sig = await sign(env.OPENAI_API_KEY, [style, wish, scene.kind, speakable(turn.say)])
    }
  }
  if (only !== null) {
    if (!show.scenes[only].turns) throw new Refused(502, 'the model did not rewrite that scene')
    return json(200, { scene: show.scenes[only] })
  }
  return json(200, { title: show.title, scenes: show.scenes, upto, live: !!run.live })
}

async function tts(env, store, request) {
  const { text, kind, style, custom = '', voice, sig } = await paidBody(env, request)
  const chosen = resolveStyle(style, custom)
  const wish = style === 'custom' ? String(custom).slice(0, CUSTOM_MAX) : ''
  if (!chosen || sig !== (await sign(env.OPENAI_API_KEY, [style, wish, kind, text]))) throw new Refused(403, 'not a line from our script')
  const speech = {
    model: env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
    voice: OPENAI_VOICES.includes(voice) ? voice : chosen.openai[0],
    input: String(text).slice(0, 600),
    instructions: `${chosen.deliver} Conversational, with natural pauses, never robotic. ${TONE[kind] ?? ''}`.trim(),
    response_format: 'mp3',
  }
  // The same line is only ever paid for once.
  const key = `speech:${await hash(speech)}`
  let audio = await store.get(key)
  if (!audio) {
    await spend(store, request, 'speech')
    audio = new Uint8Array(await (await askOpenAI(env, '/audio/speech', speech)).arrayBuffer())
    await store.put(key, audio)
  }
  return new Response(audio, { headers: { 'content-type': 'audio/mpeg' } })
}

// Returns null for anything that isn't an API call.
export async function api(request, env, store) {
  const url = new URL(request.url)
  try {
    if (url.pathname === '/api/nt' && request.method === 'GET') {
      const path = url.searchParams.get('path') ?? ''
      if (!ALLOWED.test(path)) throw new Refused(400, 'path not allowed')
      const upstream = await newtv(env, path)
      return json(upstream.status, await upstream.text())
    }
    if (url.pathname === '/api/voices') return json(200, { openai: !!env.OPENAI_API_KEY })
    if (url.pathname === '/api/script' && request.method === 'POST') return await script(env, store, request)
    if (url.pathname === '/api/tts' && request.method === 'POST') return await tts(env, store, request)
    return url.pathname.startsWith('/api/') ? json(404, { error: 'no such endpoint' }) : null
  } catch (err) {
    if (err instanceof Refused) return json(err.status, { error: err.message })
    console.error(err.message)
    return json(502, { error: 'request failed' })
  }
}
