import { z } from 'zod'
import { Router } from 'express'
import { review } from '../middleware/auth.js'
import { audit, change, membership, paginate, patient } from '../repositories/workspace.js'
import { one, rows } from '../repositories/db.js'
import { id, day, label, Failure, need, paging } from '../utils/http.js'
import type { Member } from '../types/index.js'
export const transitions: Record<string, string[]> = {
  RECEIVED: ['PROCESSING', 'UNDER_REVIEW'],
  PROCESSING: ['UNDER_REVIEW', 'INFORMATION_REQUIRED'],
  UNDER_REVIEW: ['INFORMATION_REQUIRED', 'APPROVED', 'DECLINED'],
  INFORMATION_REQUIRED: ['UNDER_REVIEW'],
  APPROVED: ['COMPLETED'],
  DECLINED: [],
  COMPLETED: [],
}
export const referrals = Router()
const form = z.object({
  patientId: id,
  referrer: label,
  specialty: label,
  date: day,
  reviewer: id.nullable(),
  missing: z.string().max(1500).default(''),
  notes: z.string().max(3000).default(''),
  documents: z.array(id).max(30).default([]),
})
const base = `SELECT r.*,r.referral_date::text AS "day",p.first_name||' '||p.last_name patient,u.name assignee FROM referrals r JOIN patients p ON p.org_id=r.org_id AND p.id=r.patient_id LEFT JOIN organization_memberships m ON m.org_id=r.org_id AND m.user_id=r.reviewer LEFT JOIN users u ON u.id=m.user_id WHERE r.org_id=$1`
async function history(u: Member, r: any) {
  await rows(
    'INSERT INTO referral_status_history(org_id,referral_id,status,actor) VALUES($1,$2,$3,$4)',
    [u.org, r.id, r.status, u.id],
  )
  await audit(u, 'Referral • ' + r.status, r.id, r.patient_id)
}
async function validateReviewer(u: Member, reviewer: string | null) {
  if (reviewer && !['ADMIN', 'REVIEWER'].includes((await membership(reviewer, u.org))?.role))
    throw new Failure(400, 'Select a reviewer from your organization')
}
export async function createReferral(u: Member, b: z.infer<typeof form>) {
  return change(u, async () => {
    await patient(u.org, b.patientId)
    await validateReviewer(u, b.reviewer)
    const r = await one(
      'INSERT INTO referrals(org_id,patient_id,referrer,specialty,referral_date,reviewer,missing,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
      [u.org, b.patientId, b.referrer, b.specialty, b.date, b.reviewer, b.missing, b.notes],
    )
    for (const d of new Set(b.documents))
      await rows(
        'INSERT INTO referral_documents(org_id,patient_id,referral_id,document_id) VALUES ($1,$2,$3,$4)',
        [u.org, b.patientId, r.id, d],
      )
    await history(u, r)
    return r
  })
}
export async function transition(u: Member, rid: string, status: string) {
  return change(u, async () => {
    const r = need(
      await one('SELECT * FROM referrals WHERE org_id=$1 AND id=$2 FOR UPDATE', [u.org, rid]),
    )
    if (!transitions[r.status].includes(status))
      throw new Failure(409, 'Invalid referral transition')
    const next = await one(
      'UPDATE referrals SET status=$3,updated_at=now() WHERE org_id=$1 AND id=$2 RETURNING *',
      [u.org, rid, status],
    )
    await history(u, next)
    return next
  })
}
referrals.get('/referrals', async (req, res) => {
  const q = paging.parse(req.query)
  const page = await paginate(
    base +
      ` AND concat_ws(' ',p.first_name,p.last_name,r.specialty,r.referrer) ILIKE $2 AND ($3::text IS NULL OR r.status=$3) AND ($4::uuid IS NULL OR r.patient_id=$4)`,
    [req.member.org, '%' + q.q + '%', q.status ?? null, q.patientId ?? null],
    q,
    'r.created_at DESC,r.id',
  )
  res.json({ ...page, transitions })
})
referrals.get('/referrals/:id', async (req, res) => {
  const args = [req.member.org, id.parse(req.params.id)]
  const r = need(await one(base + ' AND r.id=$2', args))
  const history = await rows(
    'SELECT h.*,u.name FROM referral_status_history h JOIN users u ON u.id=h.actor WHERE h.org_id=$1 AND h.referral_id=$2 ORDER BY h.created_at',
    args,
  )
  const documents = await rows(
    `SELECT d.id,d.filename,c.original->'missingInformation' missing FROM referral_documents rd JOIN documents d ON d.org_id=rd.org_id AND d.id=rd.document_id LEFT JOIN clinical_records c ON c.org_id=d.org_id AND c.document_id=d.id WHERE rd.org_id=$1 AND rd.referral_id=$2`,
    args,
  )
  res.json({ ...r, history, documents, next: transitions[r.status] })
})
referrals.post('/referrals', review, async (req, res) => {
  res.status(201).json(await createReferral(req.member, form.parse(req.body)))
})
referrals.patch('/referrals/:id/status', review, async (req, res) => {
  res.json(await transition(req.member, id.parse(req.params.id), label.parse(req.body.status)))
})
referrals.patch('/referrals/:id', review, async (req, res) => {
  const u = req.member,
    b = form.pick({ reviewer: true, missing: true, notes: true }).parse(req.body)
  await validateReviewer(u, b.reviewer)
  res.json(
    await change(u, async () => {
      const r = need(
        await one(
          'UPDATE referrals SET reviewer=$3,missing=$4,notes=$5,updated_at=now() WHERE org_id=$1 AND id=$2 RETURNING *',
          [u.org, id.parse(req.params.id), b.reviewer, b.missing, b.notes],
        ),
      )
      await audit(u, 'Edited referral', r.id, r.patient_id)
      return r
    }),
  )
})
