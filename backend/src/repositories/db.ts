import pg from 'pg'
import { env } from '../config/env.js'
import { mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { vector } from '@electric-sql/pglite/vector'
import { AsyncLocalStorage } from 'node:async_hooks'
type Executor = {
  query: (sql: string, args?: any[]) => Promise<any>
  exec?: (sql: string) => Promise<unknown>
}
const local = new AsyncLocalStorage<Executor>()
const pool = env.DATABASE_URL
  ? new pg.Pool({ connectionString: env.DATABASE_URL, max: 8, connectionTimeoutMillis: 8000 })
  : undefined
if (!pool && env.NODE_ENV !== 'test') mkdirSync(env.DATA_DIR, { recursive: true })
// Windows can start a second worker before Express notices that its port is in use.
// A named pipe gives the embedded database a single owner and closes on process exit.
async function localDbLock() {
  if (pool || env.NODE_ENV === 'test' || process.platform !== 'win32') return
  const id = createHash('sha256')
    .update(realpathSync.native(env.DATA_DIR).toLowerCase())
    .digest('hex')
  const lock = createServer((socket) => socket.destroy())
  await new Promise<void>((resolve, reject) => {
    lock.once('error', (error: NodeJS.ErrnoException) =>
      reject(
        error.code === 'EADDRINUSE'
          ? Error('CareParse already has this local database open. Stop the other instance first.')
          : error,
      ),
    )
    lock.listen('\\\\.\\pipe\\careparse-' + id, resolve)
  })
  return lock.unref()
}
const localLock = await localDbLock()
const lite = pool
  ? undefined
  : new PGlite(env.NODE_ENV === 'test' ? 'memory://' : env.DATA_DIR + '/postgres', {
      extensions: { vector },
    })
const conn = (): Executor => local.getStore() || pool || lite!
export async function rows<T = any>(sql: string, args: unknown[] = []): Promise<T[]> {
  return (await conn().query(sql, args)).rows
}
export async function one<T = any>(sql: string, args: unknown[] = []): Promise<T> {
  return (await rows<T>(sql, args))[0]
}
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  if (local.getStore()) return fn()
  if (lite) return lite.transaction((c) => local.run(c, fn))
  const client = await pool!.connect()
  try {
    await client.query('BEGIN')
    const out = await local.run(client, fn)
    await client.query('COMMIT')
    return out
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}
export async function migrate() {
  await tx(async () => {
    if (pool) await rows('SELECT pg_advisory_xact_lock(4082012)')
    await rows(
      'CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY,digest text NOT NULL,applied_at timestamptz DEFAULT now())',
    )
    for (const version of readdirSync('database/migrations')
      .filter((n) => n.endsWith('.sql'))
      .sort()) {
      const sql = readFileSync('database/migrations/' + version, 'utf8').replace(/\r\n/g, '\n')
      const digest = createHash('sha256').update(sql).digest('hex')
      const done = await one('SELECT digest FROM schema_migrations WHERE version=$1', [version])
      if (done) {
        if (done.digest !== digest) throw Error('Migration checksum changed: ' + version)
        continue
      }
      if (lite) await conn().exec!(sql)
      else await conn().query(sql)
      await rows('INSERT INTO schema_migrations(version,digest) VALUES($1,$2)', [version, digest])
    }
  })
  // Establish a fresh recovery point before the development watcher accepts traffic.
  if (lite && env.NODE_ENV === 'development') await lite.exec('CHECKPOINT')
}
export async function closeDB() {
  await pool?.end()
  await lite?.close()
  localLock?.close()
}
