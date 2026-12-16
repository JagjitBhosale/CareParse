import { Router } from 'express'
import { admin } from '../middleware/auth.js'
import { one } from '../repositories/db.js'
import { audit, change, paginate } from '../repositories/workspace.js'
import { Failure, id, need, paging } from '../utils/http.js'
import { cacheRead } from '../services/cache.js'
export const jobs = Router()
const list = `SELECT j.*,d.filename,d.patient_id,extract(epoch from coalesce(j.finished_at,now())-j.started_at)::float seconds FROM processing_jobs j JOIN documents d ON j.document_id=d.id AND j.org_id=d.org_id WHERE j.org_id=$1`
jobs.get('/jobs', async (req, res) => {
  const q = paging.parse(req.query)
  res.json(
    await paginate(
      list + ' AND ($2::text IS NULL OR j.status=$2) AND d.filename ILIKE $3',
      [req.member.org, q.status ?? null, '%' + q.q + '%'],
      q,
      'j.created_at DESC,j.id',
    ),
  )
})
jobs.get('/jobs/:id', async (req, res) => {
  const org = req.member.org,
    j = need(await one(list + ' AND j.id=$2', [org, id.parse(req.params.id)]))
  if (!j.finished_at) j.lastProgress = await cacheRead(org, 'cp:' + org + ':progress:' + j.id)
  res.json(j)
})
jobs.post('/jobs/:id/retry', admin, async (req, res) => {
  const u = req.member,
    jid = id.parse(req.params.id)
  const j = await change(u, async () => {
    const next = await one(
      `UPDATE processing_jobs SET status='QUEUED',started_at=NULL,finished_at=NULL,error=NULL,attempts=0,generation=generation+1,progress=0,updated_at=now(),history=history||$3::jsonb WHERE org_id=$1 AND id=$2 AND status='FAILED' RETURNING *`,
      [u.org, jid, JSON.stringify([{ stage: 'QUEUED', at: new Date(), manual: true }])],
    )
    if (!next) throw new Failure(409, 'Only failed jobs can be retried')
    await audit(u, 'Retried job', jid)
    return next
  })
  req.app.locals.enqueue?.(u.org, jid, j.generation)
  res.status(202).json(j)
})
