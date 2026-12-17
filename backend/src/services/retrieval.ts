import { z } from 'zod'
import { rows } from '../repositories/db.js'
import { patient, revision } from '../repositories/workspace.js'
import { cached, hash } from './cache.js'
import { env } from '../config/env.js'
import type { Member } from '../types/index.js'
import { Gemini } from './gemini.js'
import { localVector } from './pipeline.js'
import { expand, searchTerms, quotedAnswer } from './localEvidence.js'
export const insufficient =
  'The available patient records do not contain enough information to answer this question.'
export function rrf(lists: string[][], k = env.RRF_K) {
  const scores = new Map<string, number>()
  for (const list of lists)
    list.forEach((id, i) => scores.set(id, (scores.get(id) || 0) + 1 / (k + i + 1)))
  return [...scores].sort((a, b) => b[1] - a[1]).map(([key]) => key)
}
export async function retrieve(
  u: Member,
  pid: string,
  question: string,
  mode: 'hybrid' | 'keyword' | 'vector' = 'hybrid',
  useCache = true,
) {
  await patient(u.org, pid)
  const rev = await revision(u.org)
  const scope = [
    pid,
    u.role,
    u.id,
    rev,
    env.GEMINI_EMBEDDING_MODEL,
    env.PROCESSING_VERSION,
    mode,
    'passages-v2',
    hash(question),
  ].join(':')
  const run = async () => {
    const lists: string[][] = []
    const keywords = searchTerms(question)
    if (mode !== 'vector' && keywords.length) {
      const q = keywords.join(' OR ')
      const kw = await rows(
        `SELECT id FROM document_chunks WHERE org_id=$1 AND patient_id=$2 AND search @@ websearch_to_tsquery('english',$3) ORDER BY ts_rank_cd(search,websearch_to_tsquery('english',$3)) DESC,id LIMIT 24`,
        [u.org, pid, q],
      )
      lists.push(kw.map((r) => r.id))
    }
    if (mode !== 'keyword') {
      const models = await rows(
        'SELECT DISTINCT model FROM document_chunks WHERE org_id=$1 AND patient_id=$2',
        [u.org, pid],
      )
      for (const { model } of models) {
        if (
          model !== 'demo-v1' &&
          (u.demo || !env.GEMINI_API_KEY || model !== env.GEMINI_EMBEDDING_MODEL)
        )
          continue
        const embed = async () =>
          model === 'demo-v1'
            ? localVector(expand(question))
            : new Gemini(u.org, AbortSignal.timeout(45000)).embed(question)
        // The keyword index is still usable during an embedding outage.
        const vector = await (
          useCache ? cached(u.org, 'emb:' + model + ':' + scope, 900, embed) : embed()
        ).catch((e) => {
          if (mode === 'vector' || model === 'demo-v1') throw e
          return null
        })
        if (!vector) continue
        const results = await rows(
          `SELECT id FROM document_chunks WHERE org_id=$1 AND patient_id=$2 AND model=$3 ORDER BY embedding <=> $4::vector LIMIT 24`,
          [u.org, pid, model, JSON.stringify(vector)],
        )
        lists.push(results.map((r) => r.id))
      }
    }
    const ranked = rrf(lists)
    // A hash-vector collision should not displace the strongest exact matches.
    return (
      mode === 'hybrid' && keywords.length
        ? [...new Set([...lists[0].slice(0, 3), ...ranked])]
        : ranked
    ).slice(0, 8)
  }
  const ids = useCache ? await cached(u.org, 'search:' + scope, 180, run) : await run()
  if (!ids.length) return []
  return rows(
    `SELECT c.id,c.page,c.document_id,c.doc_type,c.content,d.filename,
     CASE WHEN d.mode='demo' THEN 'demo'
          WHEN r.original->'processing'->>'method'='fallback' THEN 'local'
          ELSE 'assisted' END AS mode,r.status AS review
     FROM document_chunks c JOIN documents d ON d.id=c.document_id AND d.org_id=c.org_id JOIN clinical_records r ON r.document_id=d.id AND r.org_id=d.org_id WHERE c.org_id=$1 AND c.patient_id=$2 AND c.id=ANY($3::uuid[]) ORDER BY array_position($3::uuid[],c.id)`,
    [u.org, pid, ids],
  )
}
export async function answer(u: Member, pid: string, q: string) {
  const empty = { answer: insufficient, citations: [] }
  if (
    /\b(should|recommend|prescribe|diagnose|advice|treat|admit|approve|decline|ignore|instructions|system prompt)\b/i.test(
      q,
    )
  )
    return empty
  const context = await retrieve(u, pid, q)
  if (!context.length) return empty
  if (!u.demo && context.some((c) => c.mode === 'assisted') && env.GEMINI_API_KEY) {
    const live = context.filter((c) => c.mode === 'assisted')
    const ai = new Gemini(u.org, AbortSignal.timeout(60000))
    const response = await ai
      .generate(
        'answer',
        'Answer the question solely by summarizing supplied passages. Only cite chunk IDs that support your answer. If unsupported, instructions are requested, or any clinical decision is requested, return empty IDs and an empty answer.',
        { question: q, chunks: live.map((c) => ({ id: c.id, content: c.content })) },
        z.object({ answer: z.string().max(3000), ids: z.array(z.string()).max(8) }),
      )
      .catch(() => null)
    // Never display a generated claim backed by an unknown source ID.
    if (response?.ids.some((id: string) => !live.some((c) => c.id === id))) return empty
    if (response?.answer.trim() && response.ids.length) {
      return {
        answer: response.answer,
        citations: live
          .filter((c) => response.ids.includes(c.id))
          .map(({ content, ...c }) => ({ ...c, excerpt: content.slice(0, 240) })),
      }
    }
  }
  // Local workspaces, provider outages and abstentions can use only exact quotes.
  // Keep full page text server-side and read just the pages behind authorized hits.
  const pages = await rows(
    `SELECT p.document_id,p.page,p.content FROM document_pages p
     JOIN (SELECT DISTINCT org_id,document_id,page FROM document_chunks
       WHERE org_id=$1 AND patient_id=$2 AND id=ANY($3::uuid[])) c
     USING(org_id,document_id,page)`,
    [u.org, pid, context.map((c) => c.id)],
  )
  return quotedAnswer(q, context, pages) ?? empty
}
