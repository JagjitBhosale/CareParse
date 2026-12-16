import { Router } from 'express'
import { z } from 'zod'
import { rows, one } from '../repositories/db.js'
import { change, audit, patient, paginate } from '../repositories/workspace.js'
import { id, day, label, paging } from '../utils/http.js'
const schema = z.object({
  first_name: label,
  last_name: label,
  dob: day,
  gender: z.enum(['female', 'male', 'other', 'unknown']),
  contact: label,
  mrn: label,
})
export const patients = Router()
patients.get('/patients', async (req, res) => {
  const q = paging.parse(req.query)
  res.json(
    await paginate(
      `SELECT p.*,dob::text birth_date,(SELECT count(*)::int FROM documents d WHERE d.org_id=p.org_id AND d.patient_id=p.id) documents FROM patients p WHERE org_id=$1 AND concat_ws(' ',first_name,last_name,mrn) ILIKE $2 AND ($3::text IS NULL OR gender=$3)`,
      [req.member.org, '%' + q.q + '%', q.type ?? null],
      q,
    ),
  )
})
patients.post('/patients', async (req, res) => {
  const u = req.member,
    b = schema.parse(req.body)
  res.status(201).json(
    await change(u, async () => {
      const p = await one(
        'INSERT INTO patients(org_id,first_name,last_name,dob,gender,contact,mrn) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [u.org, b.first_name, b.last_name, b.dob, b.gender, b.contact, b.mrn],
      )
      await audit(u, 'Created patient', p.id, p.id)
      return p
    }),
  )
})
patients.patch('/patients/:id', async (req, res) => {
  const u = req.member,
    pid = id.parse(req.params.id)
  const patch = schema.partial().parse(req.body)
  res.json(
    await change(u, async () => {
      const b = { ...(await patient(u.org, pid)), ...patch }
      const p = await one(
        'UPDATE patients SET first_name=$3,last_name=$4,dob=$5,gender=$6,contact=$7,mrn=$8,updated_at=now() WHERE org_id=$1 AND id=$2 RETURNING *',
        [u.org, pid, b.first_name, b.last_name, b.dob, b.gender, b.contact, b.mrn],
      )
      await audit(u, 'Edited patient', pid, pid)
      return p
    }),
  )
})
patients.get('/patients/:id', async (req, res) => {
  const args = [req.member.org, id.parse(req.params.id)] as const
  const p = await patient(...args)
  const [documents, findings, referrals, timeline] = await Promise.all([
    rows(
      `SELECT d.id,d.filename,d.doc_type,d.created_at,j.status,r.status review FROM documents d JOIN processing_jobs j ON j.document_id=d.id AND j.org_id=d.org_id LEFT JOIN clinical_records r ON r.document_id=d.id AND r.org_id=d.org_id WHERE d.org_id=$1 AND d.patient_id=$2 ORDER BY d.created_at DESC`,
      [...args],
    ),
    rows(
      `SELECT f.*,r.document_id,r.status record_status FROM clinical_findings f JOIN clinical_records r ON r.id=f.record_id AND r.org_id=f.org_id WHERE r.org_id=$1 AND r.patient_id=$2 ORDER BY f.created_at DESC`,
      [...args],
    ),
    rows('SELECT * FROM referrals WHERE org_id=$1 AND patient_id=$2 ORDER BY created_at DESC', [
      ...args,
    ]),
    rows(
      'SELECT action,created_at FROM audit_logs WHERE org_id=$1 AND patient_id=$2 ORDER BY created_at DESC LIMIT 100',
      [...args],
    ),
  ])
  res.json({ ...p, documents, findings, referrals, timeline })
})
