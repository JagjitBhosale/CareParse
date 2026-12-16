import { Redis } from 'ioredis'
import { env, log } from '../config/env.js'
import { rows } from '../repositories/db.js'
import { createHash } from 'node:crypto'
export const redis = env.REDIS_URL
  ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, commandTimeout: 3500 })
  : undefined
redis?.on('error', () => log.warn('Redis unavailable'))
export function hash(data: string | Buffer) {
  return createHash('sha256').update(data).digest('hex')
}
const memory = new Map<string, { expires: number; data: string }>()
export async function metric(org: string, kind: string, tokens?: number, success = true) {
  await rows('INSERT INTO api_usage_metrics(org_id,kind,tokens,success) VALUES($1,$2,$3,$4)', [
    org,
    kind,
    tokens ?? null,
    success,
  ])
}
export async function cacheDrop(key: string) {
  if (redis) await redis.del(key).catch(() => null)
  else memory.delete(key)
}
export async function cacheSet(key: string, value: unknown, seconds: number) {
  const data = JSON.stringify(value)
  if (redis) {
    await redis.set(key, data, 'EX', seconds).catch(() => null)
    return
  }
  if (memory.size >= 500) memory.delete(memory.keys().next().value!)
  memory.set(key, { expires: Date.now() + seconds * 1000, data })
}
export async function cacheRead<T>(org: string, key: string): Promise<T | undefined> {
  const m = memory.get(key)
  const v = redis
    ? await redis.get(key).catch(() => null)
    : m && m.expires > Date.now()
      ? m.data
      : undefined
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
