import { patients } from '../controllers/patients.js'
import { documents } from '../controllers/documents.js'
import { jobs } from '../controllers/jobs.js'
import { reviews } from '../controllers/reviews.js'
import { chat } from '../controllers/chat.js'
import { referrals } from '../controllers/referrals.js'
import { analytics } from '../controllers/analytics.js'
import { Router } from 'express'
import { auth } from '../controllers/auth.js'
import { redis } from '../services/cache.js'
import { rateLimit } from 'express-rate-limit'
import { RedisStore } from 'rate-limit-redis'
import { env } from '../config/env.js'
function limit(prefix: string, count: number) {
  return rateLimit({
    windowMs: 60000,
    limit: count,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => env.NODE_ENV === 'test',
    message: { error: 'Too many requests. Please try again in a minute.' },
    ...(redis
      ? {
          store: new RedisStore({
            prefix: 'cp:' + prefix + ':',
            sendCommand: async (...args: string[]) =>
              (await redis!.call(args[0], ...args.slice(1))) as any,
          }),
        }
      : {}),
    ...(prefix === 'user'
      ? { keyGenerator: (req: any) => req.member.org + ':' + req.member.id }
      : {}),
  })
}
export function routes() {
  const api = Router()
  api.use('/auth', limit('auth', 40))
  api.use(auth)
  api.use(limit('user', 240))
  api.use(patients)
  api.use(documents)
  api.use(jobs)
  api.use(reviews)
  api.use(chat)
  api.use(referrals)
  api.use(analytics)
  return api
}
