import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { env } from '../config/env.js'
import { rows, one } from '../repositories/db.js'
import { admin } from '../middleware/auth.js'
import { ingest } from '../services/ingestion.js'
import { preview, purge, read } from '../services/storage.js'
import { hash, cacheDrop } from '../services/cache.js'
import { audit, change, doc, paginate } from '../repositories/workspace.js'
import { Failure, id, paging, need } from '../utils/http.js'
export const documents = Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fields: 4, fileSize: env.MAX_FILE_SIZE_MB * 1048576 },
})
const list = `SELECT d.id,d.patient_id,d.filename,d.mime,d.bytes,d.doc_type,CASE WHEN d.mode='demo' THEN 'demo' ELSE 'assisted' END AS mode,d.created_at,j.id job_id,j.status,j.progress,j.error,r.status review,r.id record_id,p.first_name||' '||p.last_name patient FROM documents d JOIN patients p ON p.org_id=d.org_id AND p.id=d.patient_id JOIN processing_jobs j ON j.org_id=d.org_id AND j.document_id=d.id LEFT JOIN clinical_records r ON r.org_id=d.org_id AND r.document_id=d.id WHERE d.org_id=$1`
documents.post('/documents/upload', upload.single('file'), async (req, res) => {
  const b = z
    .object({
      patientId: id,
      mode: z.enum(['auto', 'demo', 'gemini']).default('auto'),
      synthetic: z.literal('true'),
    })
    .parse(req.body)
  if (!req.file) throw new Failure(400, 'A file is required')
  const result = await ingest(req.member, b.patientId, req.file, b.mode)
  if (!result.duplicate) req.app.locals.enqueue?.(req.member.org, result.jobId)
  res.status(result.duplicate ? 200 : 202).json(result)
})
documents.get('/documents', async (req, res) => {
  const q = paging.parse(req.query)
  res.json(
    await paginate(
      list +
        ` AND concat_ws(' ',d.filename,p.first_name,p.last_name,p.mrn) ILIKE $2 AND ($3::uuid IS NULL OR d.patient_id=$3) AND ($4::text IS NULL OR j.status=$4 OR r.status=$4) AND ($5::text IS NULL OR d.doc_type=$5)`,
      [req.member.org, '%' + q.q + '%', q.patientId ?? null, q.status ?? null, q.type ?? null],
      q,
      'd.created_at DESC,d.id',
    ),
  )
})
documents.get('/documents/:id', async (req, res) => {
  res.json(need(await one(list + ' AND d.id=$2', [req.member.org, id.parse(req.params.id)])))
})
documents.get('/documents/:id/preview', async (req, res) => {
  const d = await doc(req.member.org, id.parse(req.params.id))
  await audit(req.member, 'Viewed document', d.id, d.patient_id)
  const url = await preview(d.object_key)
  if (url) {
    res.json({ url, expiresIn: 60 })
    return
  }
  res.type(d.mime).send(await read(d.object_key))
})
documents.delete('/documents/:id', admin, async (req, res) => {
  const u = req.member,
    d = await doc(u.org, id.parse(req.params.id))
  await change(u, async () => {
    await rows('INSERT INTO deletion_queue(org_id,object_key) VALUES($1,$2)', [u.org, d.object_key])
    await rows(
      `DELETE FROM conversations c WHERE c.org_id=$1 AND c.patient_id=$2 AND EXISTS(SELECT 1 FROM messages m WHERE m.org_id=c.org_id AND m.conversation_id=c.id AND m.citations @> $3::jsonb)`,
      [u.org, d.patient_id, JSON.stringify([{ document_id: d.id }])],
    )
    await rows('DELETE FROM documents WHERE org_id=$1 AND id=$2', [u.org, d.id])
    await audit(u, 'Deleted document and conversations citing it', d.id, d.patient_id)
  })
  await cacheDrop(
    'cp:' + u.org + ':duplicate:' + hash([u.org, d.patient_id, d.sha256, d.version].join('/')),
  )
  await purge()
  res.status(204).end()
})
