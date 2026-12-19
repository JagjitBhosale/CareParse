import { Queue, Worker } from 'bullmq'
import { Redis } from 'ioredis'
import { bullMQEnabled, env, log } from '../config/env.js'
import { rows, one } from '../repositories/db.js'
import { processJob } from '../services/pipeline.js'
import { purge } from '../services/storage.js'
import { setTimeout as delay } from 'node:timers/promises'
type Task = { org: string; id: string; generation: number }
export const jobKey = (t: Task) => t.id + '-' + t.generation
export async function createQueue() {
  let stopped = false,
    running = 0,
    scanning = false
  const pending = new Map<string, Promise<void>>()
  const connection = bullMQEnabled
    ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: null })
    : undefined
  const producer = bullMQEnabled
    ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, commandTimeout: 5000 })
    : undefined
  const queue = producer ? new Queue<Task>('careparse', { connection: producer }) : null
  const worker = connection
    ? new Worker<Task>(
        'careparse',
        async (job) => {
          const t = job.data
          await processJob(t.org, t.id, t.generation)
        },
        {
          connection,
          autorun: false,
          concurrency: env.WORKER_CONCURRENCY,
          limiter: { max: env.QUEUE_PER_MINUTE, duration: 60000 },
          maxStalledCount: 2,
        },
      )
    : null
  const warn = () => log.warn('Queue connection interrupted')
  connection?.on('error', warn)
  producer?.on('error', warn)
  worker?.on('error', warn)
  queue?.on('error', warn)
  worker?.on('failed', (job) => log.warn({ jobId: job?.id }, 'Worker attempt failed'))
  // PostgreSQL is the durable queue in cache-only mode. processJob claims the
  // queued generation atomically. Recovery picks up work after a restart.
  const starts: number[] = []
  async function local(t: Task) {
    while (running >= env.WORKER_CONCURRENCY && !stopped) await delay(40)
    if (stopped) return
    running++
    try {
      for (let i = 0; i < env.JOB_ATTEMPTS && !stopped; i++) {
        const now = Date.now()
        while (starts.length && starts[0] <= now - 60000) starts.shift()
        // Leave excess work QUEUED for the next recovery scan.
        if (starts.length >= env.QUEUE_PER_MINUTE) return
        starts.push(now)
        try {
          await processJob(t.org, t.id, t.generation)
          break
        } catch {
          log.warn({ jobId: t.id }, 'Local attempt failed')
          if (i < env.JOB_ATTEMPTS - 1) await delay(1000 * 2 ** i)
        }
      }
    } finally {
      running--
    }
  }
  async function deliver(t: Task) {
    if (stopped) return
    const key = jobKey(t)
    if (queue) {
      const existing = await queue.getJob(key)
      if (existing) {
        const state = await existing.getState()
        if (!['failed', 'completed'].includes(state)) return
        await existing.remove()
      }
      await queue.add('parse', t, {
        jobId: key,
        attempts: env.JOB_ATTEMPTS,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: 100,
      })
    } else if (!pending.has(key))
      pending.set(
        key,
        local(t).finally(() => pending.delete(key)),
      )
  }
  async function recover(start = false) {
    if (scanning || stopped) return
    scanning = true
    try {
      await rows(
        `UPDATE processing_jobs SET status='QUEUED',generation=generation+1,updated_at=now() WHERE status NOT IN ('QUEUED','FAILED','REVIEW_REQUIRED','COMPLETED') AND ($1::boolean OR updated_at<now()-($2::int*interval '1 millisecond'))`,
        [start, env.JOB_TIMEOUT_MS + 30000],
      )
      for (const t of await rows<Task>(
        `SELECT org_id org,id,generation FROM processing_jobs WHERE status='QUEUED' ORDER BY created_at`,
      ))
        await deliver(t)
      await purge()
    } finally {
      scanning = false
    }
  }
  log.info({ delivery: worker ? 'bullmq' : 'database' }, 'Processing jobs')
  await recover(true)
  if (worker) void worker.run().catch(warn)
  const timer = setInterval(() => void recover().catch(warn), 20000)
  return {
    ready: () => !stopped && (!worker || worker.isRunning()),
    enqueue: (org: string, id: string, generation = 0) => {
      void deliver({ org, id, generation }).catch(warn)
    },
    close: async () => {
      stopped = true
      clearInterval(timer)
      await Promise.allSettled(pending.values())
      await worker?.close()
      await queue?.close()
      await producer?.quit()
      await connection?.quit()
    },
  }
}
