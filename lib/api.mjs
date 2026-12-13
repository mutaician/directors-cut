// The app's API, shared by the local server and the Cloudflare Worker.
//   GET  /api/nt      NewTv.Dev's public, read-only data
//   GET  /api/voices  is AI commentary available?
//   POST /api/script  write the commentary for one session
//                     (with `after`, only what happened since that step)
//   POST /api/tts     speak one line of a script this server wrote
//   POST /api/ask     answer a viewer who calls in, typed or spoken
import { makeTitle, speakable } from '../public/story.js'
import { resolveStyle, OPENAI_VOICES, CUSTOM_MAX } from '../public/styles.js'
import { extractFacts, episodeRequest, readEpisode, compileEpisode, callRequest, compileCall } from './episode.mjs'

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

// What a line's signature covers.
const signed = (style, wish, kind, text, delivery) => [style, wish, kind, text, ...(delivery ? [delivery] : [])]

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status }
}

async function askOpenAI(env, path, request) {
  const form = request instanceof FormData // a recording, sent as a file
  const res = await fetch(`${env.OPENAI_BASE_URL || 'https://api.openai.com/v1'}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, ...(form ? {} : { 'content-type': 'application/json' }) },
    body: form ? request : JSON.stringify(request),
    signal: AbortSignal.timeout(60_000),
  })
  if (res.ok) return res
  // A 400 explains a bad request. Other messages can quote part of the key.
  const why = res.status === 400 ? (await res.json().catch(() => ({}))).error?.message : ''
  console.error(`OpenAI ${path} failed: ${res.status} ${why ?? ''}`)
  throw new Refused(502, `OpenAI answered ${res.status}`)
}

const newtv = (env, path) => fetch(`${env.NEWTV_API || 'https://api.newtv.dev/v1'}${path}`, { headers: { 'user-agent': 'directors-cut' }, signal: AbortSignal.timeout(15_000) })

async function paidBody(env, request, most = 4000) {
  if (request.headers.get('content-type') !== 'application/json') throw new Refused(415, 'send JSON')
  // Other websites may not spend the key from a visitor's browser.
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) throw new Refused(403, 'wrong origin')
  if (!env.OPENAI_API_KEY) throw new Refused(501, 'no OpenAI key set')
  const body = await request.text()
  if (body.length > most) throw new Refused(413, 'too long')
  try { return JSON.parse(body) } catch { throw new Refused(400, 'not JSON') }
}

// The session and what viewers have said under it, read by the server itself.
async function session(env, id) {
  const upstream = await newtv(env, `/runs/${id}/trajectory`)
  if (!upstream.ok) throw new Refused(502, 'could not read that session')
  const run = await upstream.json()
  // Viewers' comments are part of the programme. Missing ones are no problem.
  const comments = await newtv(env, `/runs/${id}/comments`).then((r) => (r.ok ? r.json() : {})).then((c) => c.comments ?? (Array.isArray(c) ? c : [])).catch(() => [])
  return { run, comments }
}

// A custom style's manner of speaking travels with the line, signed with it.
async function signTurns(env, scenes, style, wish, cast) {
  for (const scene of scenes) {
    for (const turn of scene.turns) {
      if (style === 'custom' && cast?.[turn.who]?.delivery) turn.delivery = cast[turn.who].delivery
      turn.sig = await sign(env.OPENAI_API_KEY, signed(style, wish, scene.kind, speakable(turn.say), turn.delivery))
    }
  }
}

async function spend(store, request, bucket) {
  if (!(await store.take(bucket, request.headers.get('cf-connecting-ip') ?? 'local'))) throw new Refused(429, "today's limit is used up")
}

// The server reads the session itself, so a page can't feed the model anything.
async function script(env, store, request) {
  // `only` redoes one segment of the episode made with `base`; `take` asks for a
  // different version; `after` and `upto` bound the part of a live session.
  const { id, style, custom = '', duo = false, after = 0, upto: seen, only = null, take = 0, base = 0, cachedOnly = false } = await paidBody(env, request)
  const voice = resolveStyle(style, custom)
  if (!/^r[0-9a-f]{20}$/.test(id ?? '') || !voice || !Number.isInteger(after) || after < 0) throw new Refused(400, 'unknown session or style')
  const { run: full, comments } = await session(env, id)
  const upto = Number.isInteger(seen) && seen > 0 ? Math.min(seen, full.steps?.length ?? 0) : full.steps?.length ?? 0
  const run = { ...full, steps: (full.steps ?? []).slice(0, upto) }
  const live = !!full.live
  if (after >= upto) return json(200, { scenes: [], upto, live })

  const facts = extractFacts(after ? { ...run, steps: run.steps.slice(after) } : run, comments)
  const model = env.OPENAI_SCRIPT_MODEL || 'gpt-6-luna'
  const wish = style === 'custom' ? String(custom).slice(0, CUSTOM_MAX) : ''
  // Keyed by the moments, so a live session isn't rewritten for every step.
  const moments = facts.filter((f) => !['stats', 'latest'].includes(f.type)).map((f) => [f.type, f.at, f.what])
  const keyFor = async (version) => `episode:${await hash(['cast', model, id, style, wish, !!duo, after, moments, live, version])}`
  const read = async (key) => {
    const saved = await store.get(key)
    return saved ? JSON.parse(new TextDecoder().decode(saved)) : null
  }

  // Redone scenes and live updates keep the people already in the seats.
  const castKey = `cast:${await hash([model, id, style, wish, !!duo])}`
  let redo
  if (only !== null) {
    const whole = await read(await keyFor(Number(base) || 0))
    const segment = whole?.segments[only]
    if (!Number.isInteger(only) || only < 0 || only > 11) throw new Refused(400, 'no such scene')
    redo = { segment: segment ? { segment: segment.segment, headline: segment.headline, fact: segment.fact } : { position: only + 1 }, outline: whole?.segments.map((s) => `${s.segment}: ${s.headline}`) ?? [] }
  }
  const key = only === null ? await keyFor(Number(take) || 0) : `${await keyFor(Number(base) || 0)}:${only}:${Number(take) || 0}`
  let written = await read(key)
  // A visitor or a shared link may look for a finished script without paying for one.
  if (!written && cachedOnly) return json(200, { missing: true })
  if (!written) {
    await spend(store, request, 'script')
    // Each new take gets a different way into the story.
    const angle = parseInt((await hash([id])).slice(0, 4), 16) + (Number(take) || 0)
    const seated = after > 0 || redo ? await read(castKey) : null
    const manner = seated ? `${voice.write}\nThe people already in the seats, keep them: ${JSON.stringify(seated)}` : voice.write
    const ask = episodeRequest(model, manner, { run: full, title: makeTitle(run), facts, duo: !!duo, update: after > 0, redo, angle })
    written = readEpisode(await (await askOpenAI(env, '/responses', ask)).json())
    await store.put(key, utf8(JSON.stringify(written)))
  }
  const whole = only === null && after === 0
  if (whole) await store.put(castKey, utf8(JSON.stringify(written.cast)))
  const cast = (whole ? null : await read(castKey)) ?? written.cast
  const scenes = compileEpisode(only === null ? written.segments : written.segments.slice(0, 1), facts, { duo: !!duo })
  if (!scenes.length) throw new Refused(502, 'the model wrote an empty episode')
  for (const [i, scene] of scenes.entries()) {
    if (scene.at >= 0) scene.at += after
    scene.batch = { after, upto, i: only ?? i }
  }
  await signTurns(env, scenes, style, wish, cast)
  if (only !== null) return json(200, { scene: scenes[0] })
  return json(200, { title: written.title, ticker: written.ticker, cast: style === 'custom' ? cast : undefined, scenes, upto, live })
}

// What the caller said, in words.
async function transcribe(env, audio, mime) {
  const type = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/mpeg'].includes(mime) ? mime : 'audio/webm'
  const form = new FormData()
  form.append('file', new Blob([Uint8Array.from(atob(audio), (c) => c.charCodeAt(0))], { type }), `question.${type.split('/')[1]}`)
  form.append('model', env.OPENAI_STT_MODEL || 'gpt-4o-mini-transcribe')
  return (await (await askOpenAI(env, '/audio/transcriptions', form)).json()).text ?? ''
}

async function ask(env, store, request) {
  const { id, style, custom = '', duo = false, question = '', audio = '', mime = '', to = '' } = await paidBody(env, request, 700_000)
  const voice = resolveStyle(style, custom)
  if (!/^r[0-9a-f]{20}$/.test(id ?? '') || !voice) throw new Refused(400, 'unknown session or style')
  if (typeof question !== 'string' || typeof audio !== 'string' || !(question.trim() || audio)) throw new Refused(400, 'ask something')
  const { run, comments } = await session(env, id)
  await spend(store, request, 'script')
  const heard = question.trim() || (await transcribe(env, audio, mime))
  const asked = heard.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!asked) throw new Refused(422, 'we didn’t catch that')

  const wish = style === 'custom' ? String(custom).slice(0, CUSTOM_MAX) : ''
  const saved = style === 'custom' ? await store.get(`cast:${await hash([env.OPENAI_SCRIPT_MODEL || 'gpt-6-luna', id, style, wish, !!duo])}`) : null
  const cast = saved ? JSON.parse(new TextDecoder().decode(saved)) : null
  const facts = extractFacts(run, comments)
  const manner = cast ? `${voice.write}\nThe people in the seats: ${JSON.stringify(cast)}` : voice.write
  const call = callRequest(env.OPENAI_SCRIPT_MODEL || 'gpt-6-luna', manner, { run, title: makeTitle(run), facts, duo: !!duo, question: asked, agent: to === 'agent' })
  const scene = compileCall(await (await askOpenAI(env, '/responses', call)).json(), facts, { duo: !!duo, agent: to === 'agent' })
  if (!scene) throw new Refused(502, 'the model gave no answer')
  await signTurns(env, [scene], style, wish, cast)
  return json(200, { scene, heard: asked })
}

async function tts(env, store, request) {
  const { text, kind, style, custom = '', voice, sig, delivery } = await paidBody(env, request)
  const chosen = resolveStyle(style, custom)
  const wish = style === 'custom' ? String(custom).slice(0, CUSTOM_MAX) : ''
  if (!chosen || sig !== (await sign(env.OPENAI_API_KEY, signed(style, wish, kind, text, delivery)))) throw new Refused(403, 'not a line from our script')
  const speech = {
    model: env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
    voice: OPENAI_VOICES.includes(voice) ? voice : chosen.openai.f[0],
    input: String(text).slice(0, 600),
    instructions: `${delivery || chosen.deliver} Conversational, with natural pauses, never robotic. ${TONE[kind] ?? ''}`.trim(),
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
    if (url.pathname === '/api/ask' && request.method === 'POST') return await ask(env, store, request)
    return url.pathname.startsWith('/api/') ? json(404, { error: 'no such endpoint' }) : null
  } catch (err) {
    if (err instanceof Refused) return json(err.status, { error: err.message })
    console.error(err.message)
    return json(502, { error: 'request failed' })
  }
}
