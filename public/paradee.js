// Paradee-8M (Apache-2.0, distilled from Kokoro) in a worker: 8.5 MB, no key.
// https://huggingface.co/sahilmahendrakar/Paradee-8M-v1.3
// Versions are pinned, so what runs is what was reviewed.
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.min.mjs'
import { phonemize } from 'https://cdn.jsdelivr.net/npm/phonemizer@1.2.1/+esm'
// The author's eSpeak-to-misaki table. Without it the model mumbles.
import { toMisaki } from 'https://cdn.jsdelivr.net/gh/sahilmahendrakar/paradee@2de547e45da92840a636c499eb0782e988be1e47/web/misaki.js'

// Served by this app (scripts/fetch-model.mjs puts it there).
const MODEL = new URL('models/paradee13/', self.location.href).href
const RATE = 24000
ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/'

let ready
let queue = Promise.resolve()

// The HTTP cache keeps these (see _headers), so no cache of our own is needed.
async function get(path) {
  const res = await fetch(MODEL + path).catch((err) => { throw new Error(`could not fetch ${path}: ${err.message}`) })
  if (!res.ok) throw new Error(`could not fetch ${path} (${res.status})`)
  return res
}

async function load() {
  const [config, weights] = await Promise.all([
    get('config.json').then((r) => r.json()),
    get('paradee_int8.onnx').then((r) => r.arrayBuffer()),
  ])
  return { config, session: await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] }) }
}

// eSpeak drops punctuation, which the model needs for its pauses: keep it aside.
const PUNCTUATION = /(\s*[;:,.!?—…"“”()]+\s*)/

async function phonemes(text, british) {
  const parts = await Promise.all(text.split(PUNCTUATION).map(async (part, i) =>
    i % 2 || !part ? part : (await phonemize(part, british ? 'en' : 'en-us')).join(' ')))
  return toMisaki(parts.join(''), british).trim()
}

function wav(chunks) {
  const length = chunks.reduce((n, c) => n + c.length, 0)
  const view = new DataView(new ArrayBuffer(44 + length * 2))
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF'); view.setUint32(4, 36 + length * 2, true); text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, length * 2, true)
  let at = 44
  for (const chunk of chunks) {
    for (const s of chunk) { view.setInt16(at, Math.max(-1, Math.min(1, s)) * 32767, true); at += 2 }
  }
  return new Blob([view], { type: 'audio/wav' })
}

async function speak(text, voice) {
  const { config, session } = await (ready ??= load())
  const chunks = []
  // One sentence at a time keeps well under the model's 510 sounds.
  for (const sentence of text.match(/[^.!?…]+[.!?…]*/g) ?? []) {
    const sounds = await phonemes(sentence.trim(), voice.startsWith('b'))
    const ids = [...sounds].map((c) => config.vocab[c]).filter((id) => id !== undefined).slice(0, 510)
    if (!ids.length) continue
    const input = BigInt64Array.from([0, ...ids, 0], (n) => BigInt(n))
    const out = await session.run({
      input_ids: new ort.Tensor('int64', input, [1, input.length]),
      speed: new ort.Tensor('float32', Float32Array.of(1), [1]),
      voice: new ort.Tensor('int64', BigInt64Array.of(BigInt(Math.max(0, config.voices.indexOf(voice)))), [1]),
    })
    chunks.push(Object.values(out)[0].data)
  }
  return wav(chunks)
}

self.onmessage = ({ data: { id, text, voice } }) => {
  queue = queue.then(async () => {
    try {
      self.postMessage({ id, audio: await speak(text, voice) })
    } catch (err) {
      ready = undefined
      self.postMessage({ id, error: String(err?.message ?? err) })
    }
  })
}
