import { randomUUID } from 'node:crypto'
import { env } from '../config/env.js'
import { validateFile } from '../validators/files.js'
import { audit, change, patient } from '../repositories/workspace.js'
import { one } from '../repositories/db.js'
import { store, remove } from './storage.js'
import { hash, cacheSet, cacheRead } from './cache.js'
import { Failure } from '../utils/http.js'
import type { Member } from '../types/index.js'
export async function ingest(
  u: Member,
  pid: string,
  file: { buffer: Buffer; originalname: string; mimetype: string },
  requested: 'auto' | 'demo' | 'gemini' = 'auto',
  date = new Date(),
) {
  await patient(u.org, pid)
  // Keep the stored processing policy stable across retries and credential changes.
  // Legacy clients can still explicitly request local processing.
  const eligible = !u.demo && !!env.GEMINI_API_KEY
  if (requested === 'gemini' && !eligible)
    throw new Failure(403, 'External AI processing is unavailable for this workspace')
  const mode = requested !== 'demo' && eligible ? 'gemini' : 'demo'
  if (mode === 'demo' && !env.DEMO_MODE) throw new Failure(403, 'Demo processing disabled')
  const { buffer, mimetype } = file
  await validateFile(buffer, mimetype)
  const sha = hash(buffer),
    version = [
      env.PROCESSING_VERSION,
      'combined-v1',
      mode,
      env.GEMINI_GENERATION_MODEL,
      env.GEMINI_EMBEDDING_MODEL,
      env.CHUNK_SIZE,
      env.CHUNK_OVERLAP,
    ].join('/')
  const args = [u.org, pid, sha, version]
  const key = 'cp:' + u.org + ':duplicate:' + hash(args.join('/'))
  const hint = await cacheRead<string>(u.org, key)
  const find = () =>
    one(
      `SELECT d.id AS "documentId",j.id AS "jobId",true AS duplicate FROM documents d JOIN processing_jobs j ON d.id=j.document_id AND d.org_id=j.org_id WHERE d.org_id=$1 AND d.patient_id=$2 AND d.sha256=$3 AND d.version=$4`,
      args,
    )
  const duplicate = hint
    ? await one(
        'SELECT d.id AS "documentId",j.id AS "jobId",true AS duplicate FROM documents d JOIN processing_jobs j ON d.id=j.document_id AND j.org_id=d.org_id WHERE d.org_id=$1 AND d.patient_id=$2 AND d.sha256=$3 AND d.version=$4 AND d.id=$5',
        [...args, hint],
      )
    : await find()
  if (duplicate) {
    if (!hint) await cacheSet(key, duplicate.documentId, 3600)
    return duplicate
  }
  const did = randomUUID(),
    jid = randomUUID(),
    objectKey = u.org + '/' + pid + '/' + did
  const original = Buffer.from(file.originalname, 'latin1').toString('utf8')
  const filename = (original.includes('�') ? file.originalname : original)
    .replace(/[\\/\x00-\x1F]/g, '_')
    .slice(0, 180)
  await store(objectKey, buffer, mimetype)
  try {
    await change(u, async () => {
      await one(
        `INSERT INTO documents(id,org_id,patient_id,filename,mime,bytes,object_key,sha256,version,doc_type,mode,uploader,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'Unclassified',$10,$11,$12)`,
        [
          did,
          u.org,
          pid,
          filename,
          mimetype,
          buffer.length,
          objectKey,
          sha,
          version,
          mode,
          u.id,
          date,
        ],
      )
      await one(
        `INSERT INTO processing_jobs(id,org_id,document_id,created_at,history) VALUES($1,$2,$3,$4,$5)`,
        [jid, u.org, did, date, JSON.stringify([{ stage: 'QUEUED', at: date }])],
      )
      await audit(u, 'Uploaded document', did, pid)
    })
  } catch (e: any) {
    await remove(objectKey).catch(() => {})
    if (e.code === '23505') {
      const winner = await find()
      if (winner) return winner
    }
    throw e
  }
  await cacheSet(key, did, 3600)
  return { documentId: did, jobId: jid, duplicate: false }
}
