import 'dotenv/config'
import { Redis } from '@upstash/redis'

const url = process.env.UPSTASH_REDIS_REST_URL
const token = process.env.UPSTASH_REDIS_REST_TOKEN
if (!url || !token) throw new Error('UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required')

const redis = new Redis({ url, token })
const key = `careparse:setup-check:${Date.now()}`
await redis.set(key, 'ok', { ex: 60 })
const value = await redis.get(key)
await redis.del(key)
if (value !== 'ok') throw new Error('Upstash REST read-back did not match')
console.log('Upstash REST check passed')
