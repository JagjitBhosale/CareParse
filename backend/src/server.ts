import { createApp } from './app.js'
import { env, log, prod } from './config/env.js'
import { closeDB, migrate } from './repositories/db.js'
import { createQueue } from './queues/jobs.js'
import { redis } from './services/cache.js'
import { checkStorage } from './services/storage.js'
import { prepareDemoWorkspaces } from './demo.js'
try {
  await migrate()
  await checkStorage()
  // Keep registered workspaces available even if a demo fixture cannot be installed.
  if (env.DEMO_MODE) {
    try {
      await prepareDemoWorkspaces()
      log.info('Demo workspaces ready')
    } catch (error: any) {
      log.warn(
        { code: error.code || error.name },
        'Demo setup did not finish. Check the database and private storage before restarting.',
      )
    }
  }
  const queue = await createQueue()
  const app = createApp(queue.ready)
  app.locals.enqueue = queue.enqueue
  const server = app.listen(env.PORT, prod ? '0.0.0.0' : '127.0.0.1', () =>
    log.info({ port: env.PORT }, 'CareParse ready'),
  )
  let closing = false
  const stop = async () => {
    if (closing) return
    closing = true
    await new Promise<void>((done) => server.close(() => done()))
    await queue.close()
    await redis?.quit()
    await closeDB()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
} catch (e: any) {
  log.fatal({ code: e.code || e.name }, 'Startup failed. Check migrations, storage and Redis.')
  await closeDB().catch(() => {})
  process.exit(1)
}
