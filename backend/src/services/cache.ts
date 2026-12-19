import { Redis } from 'ioredis'
import { env, log } from '../config/env.js'
import { rows } from '../repositories/db.js'
import { createHash } from 'node:crypto'
export const redis = env.REDIS_URL
  ? new Redis(env.REDIS_URL, {
      lazyConnect: true,
      connectTimeout: 2500,
      commandTimeout: 3000,
      maxRetriesPerRequest: 1,
      retryStrategy: (attempt) => (attempt === 1 ? 200 : null),
    })
  : undefined
redis?.on('error', () => log.warn('Redis unavailable'))
export function hash(data: string | Buffer) {
  return createHash('sha256').update(data).digest('hex')
}
const memory = new Map<string, { expires: number; data: string }>()
// Upstash can still answer PING after refusing data commands. Back off on
// command failures and let the next real cache operation test recovery.
let retryAfter = 0
async function remote<T>(operation: (client: Redis) => Promise<T>) {
  if (!redis || Date.now() < retryAfter) return
  try {
    if (redis.status === 'end') await redis.connect()
    return await operation(redis)
  } catch (err) {
    const quota = err instanceof Error && /max requests limit|quota/i.test(err.message)
    if (retryAfter <= Date.now()) log.warn({ quota }, 'Redis cache paused. Using memory cache.')
    retryAfter = Date.now() + (quota ? 900000 : 60000)
  }
}
export async function metric(org: string, kind: string, tokens?: number, success = true) {
  await rows('INSERT INTO api_usage_metrics(org_id,kind,tokens,success) VALUES($1,$2,$3,$4)', [
    org,
    kind,
    tokens ?? null,
    success,
  ])
}
export async function cacheDrop(key: string) {
  memory.delete(key)
  await remote((client) => client.del(key))
}
export async function cacheSet(key: string, value: unknown, seconds: number) {
  const data = JSON.stringify(value)
  if (await remote((client) => client.set(key, data, 'EX', seconds))) {
    memory.delete(key)
    return
  }
  if (memory.size >= 500) memory.delete(memory.keys().next().value!)
  memory.set(key, { expires: Date.now() + seconds * 1000, data })
}
export async function cacheRead<T>(org: string, key: string): Promise<T | undefined> {
  const m = memory.get(key)
  if (m && m.expires <= Date.now()) memory.delete(key)
  const v = memory.get(key)?.data ?? (await remote((client) => client.get(key)))
  await metric(org, v ? 'cache.hit' : 'cache.miss')
  return v ? JSON.parse(v) : undefined
}
export async function cached<T>(org: string, key: string, seconds: number, fn: () => Promise<T>) {
  const k = 'cp:' + org + ':' + key
  const v = await cacheRead<T>(org, k)
  if (v !== undefined) return v
  const result = await fn()
  await cacheSet(k, result, seconds)
  return result
}
