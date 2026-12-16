import { createQueue } from '../src/queues/jobs.js'
import { migrate, closeDB, one } from '../src/repositories/db.js'
import { setTimeout as delay } from 'node:timers/promises'
import { redis } from '../src/services/cache.js'
import { post, register, app } from './helpers.js'
import { fixture, pdf } from '../src/modules/samples.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
await migrate()
const queue = await createQueue()
try {
  const { user, token } = await register(randomUUID())
  const f = fixture(0, 0)
  const p = await post('patients', token).send(f.patient).expect(201)
  // Simulate interruption after database commit by leaving the API's enqueue callback unset.
  const result = await post('documents/upload', token)
    .field({ patientId: p.body.id, mode: 'demo', synthetic: 'true' })
    .attach('file', await pdf(f), 'training.pdf')
    .expect(202)
  assert.equal(app.locals.enqueue, undefined)
  let state
  for (let i = 0; i < 90; i++) {
    state = await one('SELECT status FROM processing_jobs WHERE id=$1 AND org_id=$2', [
      result.body.jobId,
      user.org,
    ])
    if (state.status === 'REVIEW_REQUIRED' || state.status === 'FAILED') break
    await delay(500)
  }
  assert.equal(state.status, 'REVIEW_REQUIRED')
  console.log('Recovered unqueued upload and processed it once')
} finally {
  await queue.close()
  await redis?.quit()
  await closeDB()
}
