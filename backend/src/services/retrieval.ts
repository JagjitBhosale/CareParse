import { z } from 'zod'
import { rows } from '../repositories/db.js'
import { patient, revision } from '../repositories/workspace.js'
import { cached, hash } from './cache.js'
import { env } from '../config/env.js'
import type { Member } from '../types/index.js'
import { Gemini } from './gemini.js'
import { localVector } from './pipeline.js'
export const insufficient =
  'The available patient records do not contain enough information to answer this question.'
export function rrf(lists: string[][], k = env.RRF_K) {
  const scores = new Map<string, number>()
  for (const list of lists)
    list.forEach((id, i) => scores.set(id, (scores.get(id) || 0) + 1 / (k + i + 1)))
  return [...scores].sort((a, b) => b[1] - a[1]).map(([key]) => key)
}
export const expand = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(conditions?|diagnoses|diagnosis)\b/g, 'diagnosis')
    .replace(/\ballergies\b/g, 'allergy')
    .replace(/\b(lab|labs|laboratory)\b/g, 'laboratory')
    .replace(/\b(prescriptions?|medications?|medicines?)\b/g, 'medication')
const terms = (s: string) =>
  [...new Set(expand(s).match(/[a-z0-9]+/g) || [])].filter(
    (t) =>
      t.length > 2 &&
      !'what are was when where how the and for patient this that latest documented record records information any mentioned from these please compare findings two uploaded documents summarize show about have has does'
        .split(' ')
        .includes(t),
  )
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
    hash(question),
  ].join(':')
  const run = async () => {
    const lists: string[][] = []
    const keywords = terms(question)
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
        const vector = useCache
          ? await cached(u.org, 'emb:' + model + ':' + scope, 900, embed)
          : await embed()
        const results = await rows(
          `SELECT id FROM document_chunks WHERE org_id=$1 AND patient_id=$2 AND model=$3 ORDER BY embedding <=> $4::vector LIMIT 24`,
          [u.org, pid, model, JSON.stringify(vector)],
        )
        lists.push(results.map((r) => r.id))
      }
    }
    return rrf(lists).slice(0, 8)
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
  let selected = context
  let answer = ''
  if (!u.demo && context.some((c) => c.mode === 'assisted') && env.GEMINI_API_KEY) {
    const live = context.filter((c) => c.mode === 'assisted')
    const ai = new Gemini(u.org, AbortSignal.timeout(60000))
    const response = await ai.generate(
      'answer',
      'Answer the question solely by summarizing supplied passages. Only cite chunk IDs that support your answer. If unsupported, instructions are requested, or any clinical decision is requested, return empty IDs and an empty answer.',
      { question: q, chunks: live.map((c) => ({ id: c.id, content: c.content })) },
      z.object({ answer: z.string().max(3000), ids: z.array(z.string()).max(8) }),
    )
    if (
      !response.answer.trim() ||
      !response.ids.length ||
      response.ids.some((id: string) => !live.some((c) => c.id === id))
    )
      return empty
    selected = live.filter((c) => response.ids.includes(c.id))
    answer = response.answer
  } else {
    const keywords = terms(q)
    const matches = (text: string) => keywords.some((t) => expand(text).includes(t))
    selected = context.filter((c) => matches(c.content)).slice(0, 8)
    if (!selected.length) return empty
    const category = keywords.find((k) =>
      [
        'diagnosis',
        'medication',
        'allergy',
        'laboratory',
        'missing',
        'referrer',
        'procedure',
        'specialty',
        'reason',
        'conflict',
        'history',
      ].includes(k),
    )
    const extracts = selected.map((c) => {
      const lines = c.content.split(
        /(?=(?:Diagnosis|Medication|Allergy|Laboratory|Procedure|History|Reason|Missing|Conflict|Patient|MRN|Specialty|Referrer|Gender|Date of birth):)/g,
      )
      return (
        category
          ? lines.filter((s: string) => expand(s.trim()).startsWith(category + ':')).join(' ')
          : c.content
      ).slice(0, 600)
    })
    if (!extracts.some(Boolean)) return empty
    answer = extracts
      .filter(Boolean)
      .map((t) => '• ' + t)
      .join('\n\n')
    selected = selected.filter((_, i) => extracts[i])
  }
  return {
    answer,
    citations: selected.map(({ content, ...c }) => ({ ...c, excerpt: content.slice(0, 240) })),
  }
}
