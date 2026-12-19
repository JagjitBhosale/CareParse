import { docs } from './modules/openapi.js'
import express from 'express'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import { randomUUID } from 'node:crypto'
import { bullMQEnabled, env, log, prod } from './config/env.js'
import { routes } from './routes/api.js'
import { errorHandler, Failure } from './utils/http.js'
import { one } from './repositories/db.js'
import { redis } from './services/cache.js'
export function createApp(isReady = () => true) {
  const app = express()
  app.set('trust proxy', env.TRUST_PROXY_HOPS)
  app.use(
    cookieParser(),
    helmet(),
    cors({ origin: env.FRONTEND_URL, credentials: true, exposedHeaders: ['X-Request-Id'] }),
  )
  app.use((req, res, next) => {
    req.trace = randomUUID()
    res.set('X-Request-Id', req.trace)
    res.set('Cache-Control', 'no-store')
    const start = Date.now()
    res.on('finish', () =>
      log.info(
        {
          requestId: req.trace,
          method: req.method,
          route: req.route?.path,
          status: res.statusCode,
          ms: Date.now() - start,
        },
        'HTTP',
      ),
    )
    const origin = req.headers.origin
    if (origin && origin !== env.FRONTEND_URL) throw new Failure(403, 'Untrusted origin')
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      (!req.get('X-CareParse') || (prod && req.cookies?.cp_session && !origin))
    )
      throw new Failure(403, 'Missing request guard')
    next()
  })
  app.use(express.json({ limit: '96kb' }))
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })
  app.get('/ready', async (_req, res) => {
    try {
      await one('SELECT 1 FROM schema_migrations')
      if (bullMQEnabled) await redis?.ping()
      if (!isReady()) throw Error()
      res.json({ status: 'ready' })
    } catch {
      res.status(503).json({ status: 'unavailable' })
    }
  })
  const api = routes()
  docs(app, api)
  app.use('/api', api)
  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' })
  })
  app.use(errorHandler)
  return app
}
