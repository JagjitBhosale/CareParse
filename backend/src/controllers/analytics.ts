import { Router } from 'express'
import { admin, review } from '../middleware/auth.js'
import { paginate, revision } from '../repositories/workspace.js'
import { one, rows } from '../repositories/db.js'
import { bundle } from '../services/fhir.js'
import { id, paging } from '../utils/http.js'
import { cached } from '../services/cache.js'
import { env } from '../config/env.js'
export const analytics = Router()
export async function metrics(org: string) {
  const totals = await one(
    `SELECT count(*) FILTER (WHERE status='QUEUED')::int waiting,
 count(*) FILTER (WHERE status NOT IN ('QUEUED','REVIEW_REQUIRED','COMPLETED','FAILED'))::int active,
 count(*) FILTER (WHERE status IN ('COMPLETED','REVIEW_REQUIRED'))::int completed,
 count(*) FILTER (WHERE status='FAILED')::int failed,
 coalesce(avg(extract(epoch from finished_at-started_at)),0)::float duration,
 coalesce(avg(extract(epoch from started_at-created_at)),0)::float wait,
 coalesce(sum(greatest(0,attempts-1)+generation),0)::int retries FROM processing_jobs WHERE org_id=$1`,
    [org],
  )
  const usage = await one(
    `SELECT count(*) FILTER(WHERE kind LIKE 'gemini.%')::int calls,
 sum(tokens) FILTER(WHERE kind LIKE 'gemini.%')::int tokens,
 count(*) FILTER(WHERE kind='cache.hit')::int hits,count(*) FILTER(WHERE kind='cache.miss')::int misses FROM api_usage_metrics WHERE org_id=$1`,
    [org],
  )
  return {
    ...totals,
    ...usage,
    concurrency: env.WORKER_CONCURRENCY,
    depth: totals.waiting,
    hitRatio: usage.hits + usage.misses ? usage.hits / (usage.hits + usage.misses) : 0,
  }
}
analytics.get('/admin/metrics', admin, async (req, res) => {
  res.json(await metrics(req.member.org))
})
analytics.get('/dashboard/stats', async (req, res) => {
  const u = req.member,
    a = [u.org]
  const stats = await cached(
    u.org,
    'stats:' + u.role + ':' + (await revision(u.org)),
    20,
    async () => {
      const counts = await one(
        `SELECT (SELECT count(*)::int FROM patients WHERE org_id=$1) patients,(SELECT count(*)::int FROM documents WHERE org_id=$1) documents,(SELECT count(*)::int FROM clinical_records WHERE org_id=$1 AND status='PENDING') pending,(SELECT count(*)::int FROM referrals WHERE org_id=$1 AND status NOT IN ('COMPLETED','DECLINED')) referrals`,
        a,
      )
      const activity = await rows(
        `SELECT to_char(d.day,'YYYY-MM-DD') AS "day",count(j.id) FILTER(WHERE j.status IN ('REVIEW_REQUIRED','COMPLETED'))::int processed,count(j.id) FILTER(WHERE j.status='FAILED')::int failed FROM generate_series(current_date-29,current_date,interval '1 day') AS d("day") LEFT JOIN processing_jobs j ON date_trunc('day',j.finished_at)=d.day AND j.org_id=$1 GROUP BY d.day ORDER BY d.day`,
        a,
      )
      const types = await rows(
        'SELECT doc_type name,count(*)::int value FROM documents WHERE org_id=$1 GROUP BY doc_type ORDER BY value DESC',
        a,
      )
      const referrals = await rows(
        'SELECT status name,count(*)::int value FROM referrals WHERE org_id=$1 GROUP BY status ORDER BY value DESC',
        a,
      )
      return { ...counts, activity, types, statuses: referrals }
    },
  )
  const [activity, people, documents, tasks] = await Promise.all([
    rows(
      'SELECT action,created_at FROM audit_logs WHERE org_id=$1 ORDER BY created_at DESC LIMIT 5',
      a,
    ),
    rows(
      'SELECT id,first_name,last_name,mrn FROM patients WHERE org_id=$1 ORDER BY created_at DESC LIMIT 4',
      a,
    ),
    rows(
      'SELECT d.id,d.filename,d.created_at,d.doc_type,j.status,p.first_name,p.last_name FROM documents d JOIN patients p ON d.patient_id=p.id AND p.org_id=d.org_id JOIN processing_jobs j ON j.document_id=d.id AND j.org_id=d.org_id WHERE d.org_id=$1 ORDER BY d.created_at DESC LIMIT 6',
      a,
    ),
    rows(
      "SELECT d.id,d.filename,p.first_name,p.last_name FROM clinical_records r JOIN documents d ON d.id=r.document_id AND d.org_id=r.org_id JOIN patients p ON p.org_id=r.org_id AND p.id=r.patient_id WHERE r.org_id=$1 AND r.status='PENDING' ORDER BY d.created_at LIMIT 4",
      a,
    ),
  ])
  res.json({
    ...stats,
    recent: documents,
    people,
    tasks,
    events: activity,
    metrics: await metrics(u.org),
  })
})
analytics.get('/audit-logs', admin, async (req, res) => {
  const q = paging.parse(req.query)
  res.json(
    await paginate(
      `SELECT a.*,u.name FROM audit_logs a JOIN users u ON u.id=a.actor WHERE a.org_id=$1 AND concat_ws(' ',u.name,a.action) ILIKE $2`,
      [req.member.org, '%' + q.q + '%'],
      q,
      'a.created_at DESC,a.id',
    ),
  )
})
analytics.get('/patients/:id/fhir', review, async (req, res) => {
  const pid = id.parse(req.params.id)
  res
    .attachment('careparse-' + pid + '.json')
    .type('application/fhir+json')
    .json(await bundle(req.member, pid))
})
