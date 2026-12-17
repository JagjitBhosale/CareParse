import { Router } from 'express'
import { z } from 'zod'
import { review } from '../middleware/auth.js'
import { rows, one } from '../repositories/db.js'
import { doc, change, audit, patient } from '../repositories/workspace.js'
import { labTables, nameDiffers } from '../validators/labTables.js'
import { id, need, Failure } from '../utils/http.js'
import { categories, evidence } from '../validators/clinical.js'
import type { Member } from '../types/index.js'
import { hash } from '../services/cache.js'
export const reviews = Router()
// Both reads use the same order. Bind confirmation to the exact set and values
// the reviewer saw, including changes that don't change the pending count.
function pendingVersion(findings: Record<string, unknown>[]) {
  return hash(
    JSON.stringify(
      findings
        .filter((f) => f.status === 'PENDING')
        .map((f) => [f.id, f.value, f.category, f.page, f.quote, f.evidence, f.updated_at]),
    ),
  )
}
reviews.get('/documents/:id/extraction', async (req, res) => {
  const org = req.member.org,
    d = await doc(org, id.parse(req.params.id))
  const record = need(
    await one('SELECT * FROM clinical_records WHERE org_id=$1 AND document_id=$2', [org, d.id]),
    'Results are not ready',
  )
  const findings = await rows(
    'SELECT * FROM clinical_findings WHERE org_id=$1 AND record_id=$2 ORDER BY page,category,id',
    [org, record.id],
  )
  const pages = await rows(
    'SELECT page,content,method FROM document_pages WHERE org_id=$1 AND document_id=$2 ORDER BY page',
    [org, d.id],
  )
  const history = await rows(
    'SELECT * FROM clinical_reviews WHERE org_id=$1 AND record_id=$2 ORDER BY created_at DESC',
    [org, record.id],
  )
  // Read-only recovery for pre-upgrade uploads. Never call a model on a read.
  const labs = labTables(pages)
  const existing = new Set(
    findings.filter((f) => f.category === 'laboratoryResults').map((f) => f.page + '|' + f.quote),
  )
  const labPreview =
    record.status === 'PENDING' &&
    !record.original.processing &&
    !record.original.laboratoryResults?.length
      ? labs.rows.filter((f) => !existing.has(f.sourcePage + '|' + f.sourceText))
      : []
  let nameMismatch = false
  if (labs.names.length) {
    const selected = await patient(org, d.patient_id)
    nameMismatch = nameDiffers(labs.names, selected.first_name + ' ' + selected.last_name)
  }
  res.json({
    record,
    findings,
    pendingVersion: pendingVersion(findings),
    pages,
    history,
    labPreview,
    nameMismatch,
    tableLimit: labs.truncated,
  })
})
async function lock(u: Member, rid: string) {
  const r = need(
    await one('SELECT * FROM clinical_records WHERE org_id=$1 AND id=$2 FOR UPDATE', [u.org, rid]),
  )
  if (r.status === 'APPROVED') throw new Failure(409, 'This record has been approved and locked')
  return r
}
async function logReview(
  u: Member,
  r: any,
  action: string,
  note: string,
  fid?: string,
  before?: string,
  after?: string,
) {
  await rows(
    'INSERT INTO clinical_reviews(org_id,record_id,finding_id,reviewer,action,note,before_value,after_value) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [u.org, r.id, fid ?? null, u.id, action, note, before ?? null, after ?? null],
  )
  await audit(u, action, r.id, r.patient_id)
}
const note = z.string().trim().max(1500).default('')
const value = z.string().trim().min(1).max(1500)
async function decide(u: Member, fid: string, b: { action: string; value?: string; note: string }) {
  return change(u, async () => {
    const ref = need(
      await one('SELECT record_id FROM clinical_findings WHERE org_id=$1 AND id=$2', [u.org, fid]),
    )
    const r = await lock(u, ref.record_id)
    const f = need(
      await one('SELECT * FROM clinical_findings WHERE org_id=$1 AND id=$2', [u.org, fid]),
    )
    if (b.action === 'VERIFIED' && f.evidence !== 'MATCHED' && !b.note)
      throw new Failure(400, 'Document your manual evidence check in a note')
    const next = await one(
      `UPDATE clinical_findings SET value=$3,status=$4,reviewer=$5,reviewed_at=now(),updated_at=now() WHERE org_id=$1 AND id=$2 RETURNING *`,
      [u.org, fid, b.value ?? f.value, b.action, u.id],
    )
    await logReview(u, r, b.action, b.note, fid, f.value, next.value)
    return next
  })
}
reviews.patch('/findings/:id', review, async (req, res) => {
  const b = z
    .union([
      z.object({ action: z.literal('REJECTED'), note }),
      z.object({ action: z.literal('PENDING').default('PENDING'), value, note }),
    ])
    .parse(req.body)
  res.json(await decide(req.member, id.parse(req.params.id), b))
})
reviews.post('/findings/:id/verify', review, async (req, res) => {
  res.json(
    await decide(req.member, id.parse(req.params.id), {
      action: 'VERIFIED',
      note: note.parse(req.body?.note),
    }),
  )
})
reviews.post('/records/:id/verify-all', review, async (req, res) => {
  const u = req.member
  const input = z
    .object({ pendingVersion: z.string().regex(/^[a-f0-9]{64}$/), note })
    .parse(req.body)
  res.json(
    await change(u, async () => {
      const r = await lock(u, id.parse(req.params.id))
      const pending = await rows(
        "SELECT * FROM clinical_findings WHERE org_id=$1 AND record_id=$2 AND status='PENDING' ORDER BY page,category,id FOR UPDATE",
        [u.org, r.id],
      )
      if (!pending.length || input.pendingVersion !== pendingVersion(pending))
        throw new Failure(
          409,
          'The pending findings changed. Recheck this document before verifying.',
        )
      if (pending.some((f) => f.evidence !== 'MATCHED') && !input.note)
        throw new Failure(400, 'Document your manual evidence check in a note')
      // All review mutations take the same record lock. Write one history item
      // per finding in a single statement, without modifying the approval state.
      await rows(
        `WITH verified AS (
         UPDATE clinical_findings SET status='VERIFIED',reviewer=$3,reviewed_at=now(),updated_at=now()
         WHERE org_id=$1 AND record_id=$2 AND status='PENDING'
         RETURNING org_id,record_id,id,reviewer,value
       )
       INSERT INTO clinical_reviews(org_id,record_id,finding_id,reviewer,action,note,before_value,after_value)
       SELECT org_id,record_id,id,reviewer,'VERIFIED',$4,value,value FROM verified`,
        [u.org, r.id, u.id, input.note],
      )
      await audit(u, 'Verified ' + pending.length + ' pending findings', r.id, r.patient_id)
      return { verified: pending.length }
    }),
  )
})
reviews.post('/records/:id/findings', review, async (req, res) => {
  const u = req.member,
    b = z
      .object({
        category: z.enum(categories),
        value,
        page: z.number().int().positive(),
        quote: z.string().max(2500),
        note,
      })
      .parse(req.body)
  res.status(201).json(
    await change(u, async () => {
      const r = await lock(u, id.parse(req.params.id))
      const p = need(
        await one('SELECT * FROM document_pages WHERE org_id=$1 AND document_id=$2 AND page=$3', [
          u.org,
          r.document_id,
          b.page,
        ]),
        'Page not found',
      )
      const flag = evidence([p], { sourcePage: b.page, sourceText: b.quote, value: b.value })
      const f = await one(
        'INSERT INTO clinical_findings(org_id,record_id,category,value,page,quote,evidence,reviewer) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [u.org, r.id, b.category, b.value, b.page, b.quote, flag, u.id],
      )
      await logReview(u, r, 'ADDED', b.note, f.id, undefined, b.value)
      return f
    }),
  )
})
reviews.post('/records/:id/notes', review, async (req, res) => {
  const u = req.member
  res.status(201).json(
    await change(u, async () => {
      const r = await lock(u, id.parse(req.params.id))
      await logReview(u, r, 'NOTE', value.parse(req.body.note))
      return { id: r.id }
    }),
  )
})
reviews.post('/records/:id/approve', review, async (req, res) => {
  const u = req.member
  res.json(
    await change(u, async () => {
      const r = await lock(u, id.parse(req.params.id))
      const counts = await one(
        `SELECT count(*) FILTER(WHERE status='PENDING')::int pending,count(*) FILTER(WHERE status='VERIFIED')::int verified FROM clinical_findings WHERE org_id=$1 AND record_id=$2`,
        [u.org, r.id],
      )
      if (counts.pending || !counts.verified)
        throw new Failure(409, 'Resolve all pending findings and verify at least one value first')
      const out = await one(
        `UPDATE clinical_records SET status='APPROVED',reviewer=$3,approved_at=now(),updated_at=now() WHERE org_id=$1 AND id=$2 RETURNING *`,
        [u.org, r.id, u.id],
      )
      await rows(
        `UPDATE processing_jobs SET status='COMPLETED',history=history||$3::jsonb,updated_at=now() WHERE org_id=$1 AND document_id=$2`,
        [u.org, r.document_id, JSON.stringify([{ stage: 'COMPLETED', at: new Date() }])],
      )
      await logReview(u, r, 'APPROVED', note.parse(req.body?.note))
      return out
    }),
  )
})
