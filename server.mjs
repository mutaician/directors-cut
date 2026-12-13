// Director's Cut, run locally: serves public/ and the API. No dependencies.
import { createServer } from 'node:http'
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { api } from './lib/api.mjs'

// Node gives each address 250 ms to connect, too little on a slow line.
setDefaultAutoSelectFamilyAttemptTimeout(3000)

const ROOT = fileURLToPath(new URL('./public/', import.meta.url))
const CACHE = process.env.TTS_CACHE || fileURLToPath(new URL('./.cache/', import.meta.url))
const PORT = Number(process.env.PORT ?? 4321)
const TYPES = { '.glb': 'model/gltf-binary', '.json': 'application/json', '.onnx': 'application/octet-stream', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }
const HEADERS = {
  'x-content-type-options': 'nosniff',
  // Lets the in-browser voice model use several CPU cores.
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'credentialless',
}

// On your own machine the cache is a folder and nothing is rationed.
const file = (key) => join(CACHE, key.replace(':', '-'))
const store = {
  get: (key) => readFile(file(key)).catch(() => null),
  put: async (key, data) => { await mkdir(CACHE, { recursive: true }); await writeFile(file(key), data) },
  take: async () => true,
}

const send = (res, status, headers, body) => {
  res.writeHead(status, { ...HEADERS, ...headers })
  res.end(body)
}

export const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname.startsWith('/api/')) {
      // Refuse other host names, so no website can reach the key by DNS tricks.
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return send(res, 403, {}, '')
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        // Only a spoken question is big.
        if ((size += chunk.length) > (url.pathname === '/api/ask' ? 710_000 : 8000)) return send(res, 413, {}, '')
        chunks.push(chunk)
      }
      const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: size ? Buffer.concat(chunks) : undefined })
      const answer = await api(request, process.env, store)
      return send(res, answer.status, Object.fromEntries(answer.headers), Buffer.from(await answer.arrayBuffer()))
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
    if (!/^([a-z]+\.(html|js|css)|models\/paradee13\/[a-z_0-9]+\.(json|onnx)|avatars\/[a-z]+\.glb)$/.test(name)) return send(res, 404, { 'content-type': 'text/plain' }, 'Not found')
    send(res, 200, { 'content-type': TYPES[extname(name)] }, await readFile(join(ROOT, name)))
  } catch (err) {
    console.error(err.message)
    if (!res.headersSent) send(res, err.code === 'ENOENT' ? 404 : 500, {}, '')
  }
})

server.listen(PORT, '127.0.0.1', () => console.log(`Director's Cut: http://localhost:${PORT}`))
