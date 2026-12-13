// Director's Cut on Cloudflare: static files from public/, the API here, and
// one Durable Object that caches paid results and rations new ones.
import { DurableObject } from 'cloudflare:workers'
import { api } from './lib/api.mjs'

export class Vault extends DurableObject {
  async get(key) {
    return (await this.ctx.storage.get(key)) ?? null
  }

  async put(key, data) {
    await this.ctx.storage.put(key, data)
  }

  // New (uncached) paid requests allowed per day, overall and per visitor.
  async take(bucket, who, [total, each]) {
    const day = new Date().toISOString().slice(0, 10)
    const keys = [`used:${day}:${bucket}`, `used:${day}:${bucket}:${who}`]
    const [all, mine] = await Promise.all(keys.map(async (k) => (await this.ctx.storage.get(k)) ?? 0))
    if (all >= total || mine >= each) return false
    await this.ctx.storage.put({ [keys[0]]: all + 1, [keys[1]]: mine + 1 })
    return true
  }
}

export default {
  async fetch(request, env) {
    const vault = env.VAULT.get(env.VAULT.idFromName('main'))
    const limits = {
      script: [Number(env.DAILY_SCRIPTS ?? 400), 80],
      speech: [Number(env.DAILY_LINES ?? 3000), 600],
    }
    const store = {
      get: (key) => vault.get(key),
      put: (key, data) => vault.put(key, data),
      take: (bucket, who) => vault.take(bucket, who, limits[bucket]),
    }
    return (await api(request, env, store)) ?? env.ASSETS.fetch(request)
  },
}
