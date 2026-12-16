import { migrate, closeDB } from './repositories/db.js'
import { env } from './config/env.js'
import { prepareDemoWorkspaces } from './demo.js'
import { checkStorage } from './services/storage.js'
import { redis } from './services/cache.js'

try {
  if (!env.DEMO_MODE) throw Error('Set DEMO_MODE=true for synthetic seed')
  await migrate()
  await checkStorage()
  await prepareDemoWorkspaces(true)
  console.log('Synthetic workspaces ready')
} finally {
  await redis?.quit()
  await closeDB()
}
