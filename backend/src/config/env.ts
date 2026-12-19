import 'dotenv/config'
import { z } from 'zod'
import { randomBytes } from 'node:crypto'
import { pino } from 'pino'
const pos = (n: number, max = 1000000) => z.coerce.number().int().positive().max(max).default(n)
const opt = z.string().default('')
const config = z.object({
  NODE_ENV: z.enum(['test', 'development', 'production']).default('development'),
  PORT: pos(3000, 65535),
  FRONTEND_URL: z.string().url().default('http://127.0.0.1:5173'),
  DATABASE_URL: opt,
  REDIS_URL: opt,
  REDIS_MODE: z.enum(['auto', 'cache', 'bullmq']).default('auto'),
  UPSTASH_REDIS_REST_URL: opt,
  UPSTASH_REDIS_REST_TOKEN: opt,
  JWT_ACCESS_SECRET: opt,
  JWT_REFRESH_SECRET: opt,
  GEMINI_API_KEY: opt,
  GEMINI_GENERATION_MODEL: z.string().min(1).default('gemini-3.8-flash'),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-2'),
  SUPABASE_URL: opt,
  SUPABASE_PUBLISHABLE_KEY: opt,
  SUPABASE_SECRET_KEY: opt,
  SUPABASE_JWKS_URL: opt,
  SUPABASE_SERVICE_ROLE_KEY: opt,
  SUPABASE_STORAGE_BUCKET: z.string().min(1).default('careparse'),
  WORKER_CONCURRENCY: pos(2, 16),
  MAX_FILE_SIZE_MB: pos(12, 30),
  DEMO_MODE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((x) => x === 'true'),
  CHUNK_SIZE: pos(1100, 8000),
  CHUNK_OVERLAP: z.coerce.number().int().min(0).default(160),
  RRF_K: pos(60),
  JOB_ATTEMPTS: pos(3, 8),
  JOB_TIMEOUT_MS: pos(180000),
  QUEUE_PER_MINUTE: pos(12),
  PROCESSING_VERSION: z.string().default('v1'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  DATA_DIR: z.string().default('./data/localdb'),
})
export const env = config.parse(process.env)
if (env.NODE_ENV === 'test') {
  Object.assign(env, {
    DATABASE_URL: '',
    REDIS_URL: '',
    SUPABASE_URL: '',
    SUPABASE_PUBLISHABLE_KEY: '',
    SUPABASE_SECRET_KEY: '',
    SUPABASE_JWKS_URL: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    GEMINI_API_KEY: process.env.RUN_GEMINI_TEST === '1' ? env.GEMINI_API_KEY : '',
    DATA_DIR: './data/test',
    DEMO_MODE: true,
    JOB_ATTEMPTS: 3,
  })
}
export const prod = env.NODE_ENV === 'production'
// A blocking worker makes requests even when the queue is empty. Keep metered
// Upstash endpoints for on-demand caching unless the operator opts into BullMQ.
export function useBullMQ(url: string, mode = env.REDIS_MODE) {
  if (!url || mode === 'cache') return false
  return mode === 'bullmq' || !new URL(url).hostname.toLowerCase().endsWith('.upstash.io')
}
export const bullMQEnabled = useBullMQ(env.REDIS_URL)
if (env.CHUNK_OVERLAP >= env.CHUNK_SIZE || new URL(env.FRONTEND_URL).origin !== env.FRONTEND_URL)
  throw Error('Invalid overlap or FRONTEND_URL origin')
if (
  prod &&
  (!env.DATABASE_URL ||
    !env.REDIS_URL ||
    !env.SUPABASE_URL.startsWith('https://') ||
    !(env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY) ||
    !env.FRONTEND_URL.startsWith('https://') ||
    env.JWT_ACCESS_SECRET.length < 32 ||
    env.JWT_REFRESH_SECRET.length < 32 ||
    env.JWT_REFRESH_SECRET === env.JWT_ACCESS_SECRET)
)
  throw Error(
    'Production needs managed services, HTTPS frontend and two different signing keys of at least 32 characters',
  )
if (!env.DEMO_MODE && !env.GEMINI_API_KEY)
  throw Error('Provide a Gemini key or enable demo processing')
if (!!env.SUPABASE_URL !== !!(env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY))
  throw Error('Incomplete storage configuration')
env.JWT_ACCESS_SECRET ||= randomBytes(48).toString('hex')
env.JWT_REFRESH_SECRET ||= randomBytes(48).toString('hex')
export const log = pino({ level: env.NODE_ENV === 'test' ? 'silent' : 'info' })
