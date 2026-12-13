// Narration: makes speech for a scene (OpenAI, or Paradee in the browser),
// plays it, and reports how loud it is so the director's mouth can follow.
import { resolveStyle, DEFAULT_STYLE } from './styles.js'
import { speakable } from './story.js'

const made = new Map() // everything that changes the sound -> Promise<Blob>

let context
let analyser
let lag // speech is heard a moment after the mouth starts to form it
let samples
const sources = new Set() // more than one while someone cuts in
let taps = {} // extra listeners per speaker, for lip-sync
export const setTaps = (byWho) => { taps = byWho ?? {} }
export const audioContext = () => context
let tape // the same sound, as a stream a recorder can take
let finish
let worker
const waiting = new Map()
let nextId = 0

function paradee(line) {
  if (!worker) {
    worker = new Worker('paradee.js', { type: 'module' })
    const fail = (why) => {
      for (const job of waiting.values()) job.reject(why)
      waiting.clear()
      // A runtime that failed to load stays broken: start fresh next time.
      worker?.terminate()
      worker = undefined
    }
    worker.onmessage = ({ data }) => {
      if (data.error) return fail(new Error(data.error.slice(0, 120))) // say what really broke
      waiting.get(data.id)?.resolve(data.audio)
      waiting.delete(data.id)
    }
    worker.onerror = () => fail(new Error('the voice model could not start'))
  }
  return new Promise((resolve, reject) => {
    const id = ++nextId
    waiting.set(id, { resolve, reject })
    worker.postMessage({ id, text: speakable(line.say), voice: line.voice })
  })
}

// The server only speaks lines it signed when it wrote the script.
async function openai({ say, kind, style, custom, voice, sig, delivery }) {
  const res = await fetch('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: speakable(say), kind, style, custom, voice, sig, delivery }) })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `voice failed (${res.status})`)
  return res.blob()
}

// Which voice speaks this turn: the viewer's pick, or the style's own for a
// face of that gender.
export function voiceFor(engine, who, picked, style, custom, gender = 'f') {
  const own = (resolveStyle(style, custom) ?? resolveStyle(DEFAULT_STYLE))[engine]
  if (who === 'agent') return engine === 'openai' ? 'echo' : 'am_puck' // the guest has its own voice
  return picked || own[gender][who === 'b' ? 1 : 0]
}

export function prepare(engine, line) {
  const key = JSON.stringify([engine, line.voice, line.style, line.custom, line.kind, line.say, line.delivery])
  if (!made.has(key)) {
    const job = (engine === 'openai' ? openai : paradee)(line)
    job.catch(() => made.delete(key))
    made.set(key, job)
  }
  return made.get(key)
}

// Call from a click: browsers only allow sound after one.
export function unlock() {
  if (!context) {
    context = new AudioContext()
    analyser = context.createAnalyser()
    analyser.fftSize = 256
    samples = new Uint8Array(analyser.fftSize)
    tape = context.createMediaStreamDestination()
    analyser.connect(context.destination)
    analyser.connect(tape)
    lag = context.createDelay()
    lag.delayTime.value = 0.09
    lag.connect(analyser)
  }
  context.resume()
}

export const recording = () => tape.stream

export function stop() {
  for (const source of sources) { source.onended = null; source.stop() }
  sources.clear()
  finish?.()
}

// Freezes the sound where it is; `resume` carries on from the same word.
export const pause = () => context?.suspend()
export const resume = () => context?.resume()

// Resolves when the line has been said, or `early` seconds before, so the
// next speaker can cut in; also when it is stopped.
export async function play(blob, stillWanted, early = 0, who) {
  const buffer = await context.decodeAudioData(await blob.arrayBuffer())
  if (!stillWanted()) return
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(lag)
  if (taps[who]) source.connect(taps[who])
  sources.add(source)
  let watch
  await new Promise((resolve) => {
    finish = resolve
    source.onended = () => { sources.delete(source); resolve() }
    // Timed by the audio's own clock, which stands still while paused.
    const cutIn = context.currentTime + buffer.duration - early
    source.start()
    if (early && buffer.duration > 1) watch = setInterval(() => context.currentTime >= cutIn && resolve(), 30)
  })
  clearInterval(watch)
}

// 0 (silent) to 1 (loud).
export function level() {
  if (!sources.size) return 0
  analyser.getByteTimeDomainData(samples)
  let sum = 0
  for (const s of samples) sum += (s - 128) ** 2
  return Math.min(1, Math.sqrt(sum / samples.length) / 38)
}
