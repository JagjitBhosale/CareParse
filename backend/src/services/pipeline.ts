// Keep the PDF canvas native module loaded across worker lifetimes on Windows.
import 'pdf-parse'
import { Worker } from 'node:worker_threads'
import { resolve } from 'node:path'
import { env, log } from '../config/env.js'
import { one, rows, tx } from '../repositories/db.js'
import { invalidate } from '../repositories/workspace.js'
import { read } from './storage.js'
import { cacheSet, hash } from './cache.js'
import { Gemini } from './gemini.js'
import { localExtraction, combineExtractions, type Clinical } from './extraction.js'
import { extraction, evidence, flatten, type Page } from '../validators/clinical.js'
export const stages = [
  'QUEUED',
  'DOWNLOADING',
  'EXTRACTING_TEXT',
  'CLASSIFYING',
  'EXTRACTING_CLINICAL_DATA',
  'VALIDATING',
  'GENERATING_EMBEDDINGS',
  'REVIEW_REQUIRED',
  'COMPLETED',
  'FAILED',
]
export function parseFile(data: Buffer, mime: string, signal: AbortSignal) {
  return new Promise<Page[]>((resolvePages, reject) => {
    signal.throwIfAborted()
    const w = new Worker(resolve('src/workers/pages.mjs'), {
      workerData: { data, mime },
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 384 },
    })
    const cancel = () => {
      void w.terminate()
      reject(Error('TIMEOUT'))
    }
    signal.addEventListener('abort', cancel, { once: true })
    w.once('error', reject)
    w.once('exit', () => {
      signal.removeEventListener('abort', cancel)
      reject(Error('UNREADABLE'))
    })
    w.once('message', (r) => (r.error ? reject(Error(r.error)) : resolvePages(r.pages)))
  })
}
export function split(text: string) {
  const out: string[] = []
  const normalized = text.replace(/\s+/g, ' ').trim()
  for (let start = 0; start < normalized.length;) {
    let end = Math.min(normalized.length, start + env.CHUNK_SIZE)
    if (end < normalized.length) {
      const stop = normalized.lastIndexOf(' ', end)
      if (stop > start + Math.max(env.CHUNK_OVERLAP, env.CHUNK_SIZE * 0.65)) end = stop
    }
    out.push(normalized.slice(start, end))
    if (end === normalized.length) break
    start = end - env.CHUNK_OVERLAP
  }
  return out
}
export function localVector(text: string) {
  const v = new Array<number>(768).fill(0)
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    v[parseInt(hash(word).slice(0, 8), 16) % 768]++
  if (!v.some(Boolean)) v[0] = 1
  return v
}
export async function processJob(org: string, jid: string, generation: number) {
  const started = Date.now()
  const signal = AbortSignal.timeout(env.JOB_TIMEOUT_MS)
  const args = [org, jid, generation]
  const j = await one(
    `UPDATE processing_jobs SET status='DOWNLOADING',progress=8,started_at=now(),updated_at=now(),attempts=attempts+1,error=NULL,history=history||$4::jsonb WHERE org_id=$1 AND id=$2 AND generation=$3 AND status='QUEUED' RETURNING *`,
    [...args, JSON.stringify([{ stage: 'DOWNLOADING', at: new Date() }])],
  )
  if (!j) return
  async function stage(status: string, progress: number) {
    signal.throwIfAborted()
    const current = await one(
      `UPDATE processing_jobs SET status=$4,progress=$5,updated_at=now(),history=history||$6::jsonb WHERE org_id=$1 AND id=$2 AND generation=$3 AND attempts=$7 RETURNING id`,
      [...args, status, progress, JSON.stringify([{ stage: status, at: new Date() }]), j.attempts],
    )
    if (!current) throw Error('SUPERSEDED')
    await cacheSet('cp:' + org + ':progress:' + jid, { status, progress }, 90)
  }
  try {
    const d = await one('SELECT * FROM documents WHERE org_id=$1 AND id=$2', [org, j.document_id])
    if (!d) return
    const bytes = await read(d.object_key, signal)
    if (hash(bytes) !== d.sha256) throw Error('CHECKSUM')
    await stage('EXTRACTING_TEXT', 20)
    const pages = await parseFile(bytes, d.mime, signal)
    if (!pages.some((p) => p.content.trim())) throw Error('UNREADABLE')
    await stage('CLASSIFYING', 38)
    const { local, truncated } = localExtraction(pages)
    // Reserve a portion of the job timeout for local indexing and persistence.
    const remaining = Math.max(
      1,
      env.JOB_TIMEOUT_MS -
        (Date.now() - started) -
        Math.min(5000, Math.floor(env.JOB_TIMEOUT_MS / 10)),
    )
    const remoteSignal = AbortSignal.any([signal, AbortSignal.timeout(remaining)])
    const assisted = d.mode === 'gemini'
    const ai = assisted && env.GEMINI_API_KEY ? new Gemini(org, remoteSignal) : null
    let kind = local.documentType
    if (ai) {
      try {
        kind = await ai.classify(pages)
      } catch {
        signal.throwIfAborted()
        log.warn({ jobId: jid }, 'Using local classification')
      }
    }
    await stage('EXTRACTING_CLINICAL_DATA', 50)
    let model: Clinical | undefined
    if (ai && !remoteSignal.aborted) {
      try {
        model = extraction.parse(await ai.extract(pages, kind))
      } catch {
        signal.throwIfAborted()
        log.warn({ jobId: jid }, 'Using local extraction after AI request failure')
      }
    }
    await stage('VALIDATING', 65)
    const x = model ? combineExtractions(local, model, pages) : local
    const method = model ? 'combined' : assisted ? 'fallback' : 'local'
    const findings = flatten(x).map(({ category, fact: f }) => ({
      category,
      ...f,
      documentId: d.id,
      verificationStatus: 'PENDING',
      evidence: evidence(pages, f),
    }))
    await stage('GENERATING_EMBEDDINGS', 75)
    const chunks = pages.flatMap((p) =>
      split(p.content).map((text, i) => ({ page: p.page, i, text })),
    )
    let vectors: number[][] = []
    let embeddingModel = 'demo-v1'
    if (ai && model && !remoteSignal.aborted) {
      try {
        for (const c of chunks) {
          remoteSignal.throwIfAborted()
          vectors.push(await ai.embed(c.text))
        }
        embeddingModel = env.GEMINI_EMBEDDING_MODEL
      } catch {
        signal.throwIfAborted()
        log.warn({ jobId: jid }, 'Using local search index after AI request failure')
      }
    }
    // Never mix vectors from different models within one document.
    if (embeddingModel === 'demo-v1') vectors = chunks.map((c) => localVector(c.text))
    const original = {
      ...x,
      findings,
      processing: { method, truncated, localIndex: embeddingModel === 'demo-v1' },
      ...(model ? { sources: { local, ai: model } } : {}),
    }
    await tx(async () => {
      await stage('REVIEW_REQUIRED', 100)
      await rows('UPDATE documents SET doc_type=$1,updated_at=now() WHERE org_id=$2 AND id=$3', [
        x.documentType,
        org,
        d.id,
      ])
      const r = await one(
        `INSERT INTO clinical_records(org_id,patient_id,document_id,original) VALUES($1,$2,$3,$4) RETURNING id`,
        [org, d.patient_id, d.id, JSON.stringify(original)],
      )
      for (const p of pages)
        await rows(
          'INSERT INTO document_pages(org_id,document_id,page,content,method) VALUES($1,$2,$3,$4,$5)',
          [org, d.id, p.page, p.content, p.method],
        )
      for (const [index, c] of chunks.entries())
        await rows(
          'INSERT INTO document_chunks(org_id,patient_id,document_id,page,chunk_index,doc_type,content,embedding,model) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            org,
            d.patient_id,
            d.id,
            c.page,
            c.i,
            x.documentType,
            c.text,
            JSON.stringify(vectors[index]),
            embeddingModel,
          ],
        )
      for (const f of findings)
        await rows(
          'INSERT INTO clinical_findings(org_id,record_id,category,original_value,value,page,quote,evidence) VALUES($1,$2,$3,$4,$4,$5,$6,$7)',
          [org, r.id, f.category, f.value, f.sourcePage, f.sourceText, f.evidence],
        )
      await rows('UPDATE processing_jobs SET finished_at=now() WHERE org_id=$1 AND id=$2', [
        org,
        jid,
      ])
      await invalidate(org)
    })
  } catch (e: any) {
    const failed = j.attempts >= env.JOB_ATTEMPTS
    const reason = signal.aborted
      ? 'TIMEOUT'
      : ['UNREADABLE', 'PAGE_LIMIT', 'TEXT_LIMIT', 'CHECKSUM'].includes(e.message)
        ? e.message
        : e.status === 429
          ? 'RATE_LIMIT'
          : 'PROCESSING_ERROR'
    const status = failed ? 'FAILED' : 'QUEUED'
    const r = await one(
      `UPDATE processing_jobs SET status=$4,error=$5,updated_at=now(),finished_at=CASE WHEN $4='FAILED' THEN now() ELSE NULL END,history=history||$6::jsonb WHERE org_id=$1 AND id=$2 AND generation=$3 AND attempts=$7 RETURNING id`,
      [
        ...args,
        status,
        reason,
        JSON.stringify([{ stage: status, at: new Date(), error: reason }]),
        j.attempts,
      ],
    )
    if (r) {
      await invalidate(org)
      throw Error(reason)
    }
  }
}
