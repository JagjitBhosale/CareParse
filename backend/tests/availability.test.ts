import { expect, test, vi } from 'vitest'
import { env, useBullMQ } from '../src/config/env.js'
import { migrate, closeDB } from '../src/repositories/db.js'

test('metered Redis avoids idle worker traffic, dedicated Redis keeps BullMQ', () => {
  const upstash = 'rediss://default:unused@demo.upstash.io:6379'
  expect(useBullMQ(upstash, 'auto')).toBe(false)
  expect(useBullMQ(upstash, 'bullmq')).toBe(true)
  expect(useBullMQ('redis://localhost:6379', 'auto')).toBe(true)
  expect(useBullMQ('redis://localhost:6379', 'cache')).toBe(false)
  expect(useBullMQ('', 'auto')).toBe(false)
})

test('cache quota failures leave authentication, rate limits and dashboard available', async () => {
  await migrate()
  const before = { ...env }
  // Install an inert lazy client before importing the routes. No external service is used.
  env.REDIS_URL = 'redis://127.0.0.1:1'
  const { redis, cacheSet, cacheRead } = await import('../src/services/cache.js')
  const quota = new Error('ERR max requests limit exceeded')
  const read = vi.spyOn(redis!, 'get').mockRejectedValue(quota)
  const write = vi.spyOn(redis!, 'set').mockRejectedValue(quota)
  const ping = vi.spyOn(redis!, 'ping').mockRejectedValue(quota)
  try {
    const { post, get, register, client } = await import('./helpers.js')
    const { prepareDemoWorkspaces } = await import('../src/demo.js')
    await prepareDemoWorkspaces()
    // Enable the same rate-limit middleware used at runtime after test storage is set up.
    env.NODE_ENV = 'development'
    await client.get('/ready').expect(200)
    expect(ping).not.toHaveBeenCalled()
    await client.get('/api/auth/options').expect(200)
    const demo = (await post('auth/demo').send({}).expect(200)).body
    await get('auth/me', demo.token).expect(200)
    const dashboard = await get('dashboard/stats', demo.token).expect(200)
    expect(dashboard.body.patients).toBe(6)
    await cacheSet('test', 'cached locally', 10)
    expect(await cacheRead(demo.user.org, 'test')).toBe('cached locally')
    expect(read.mock.calls.length + write.mock.calls.length).toBe(1)
    await register('offline')
    await post('auth/login')
      .send({ email: 'offline@example.org', password: 'test-only-password' })
      .expect(200)
    // Five auth requests above. A broken cache must never disable throttling.
    for (let i = 5; i < 40; i++) await client.get('/api/auth/options').expect(200)
    await client.get('/api/auth/options').expect(429)
  } finally {
    Object.assign(env, before)
    redis?.disconnect()
    vi.restoreAllMocks()
    await closeDB()
  }
})
