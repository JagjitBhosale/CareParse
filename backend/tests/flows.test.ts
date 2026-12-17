import { beforeAll, afterAll, test, expect } from 'vitest'
import { migrate, closeDB } from '../src/repositories/db.js'
import { register, post, client, get, patch } from './helpers.js'
let a: string, b: string
beforeAll(async () => {
  await migrate()
  await migrate()
  a = (await register('a')).token
  b = (await register('b')).token
})
afterAll(closeDB)
test('login, rotation, replay and CSRF', async () => {
  await client.post('/api/auth/refresh').expect(403)
  const login = await post('auth/login')
    .send({ email: 'a@example.org', password: 'test-only-password' })
    .expect(200)
  const cookie = login.headers['set-cookie'][0].split(';')[0]
  const next = await post('auth/refresh').set('Cookie', cookie).expect(200)
  await post('auth/refresh').set('Cookie', cookie).expect(401)
  await get('auth/me', next.body.token).expect(401)
  await get('auth/me', a).expect(200)
})

import sharp from 'sharp'
import { one } from '../src/repositories/db.js'
let pid: string, did: string, jid: string
test('patient tenancy, upload rejection and concurrent duplicate handling', async () => {
  const p = await post('patients', a)
    .send({
      first_name: 'Ira',
      last_name: 'River',
      gender: 'other',
      contact: 'example',
      dob: '1991-01-01',
      mrn: 'EX1',
    })
    .expect(201)
  pid = p.body.id
  await get('patients/' + pid, b).expect(404)
  const upload = (t: string, data: Buffer) =>
    post('documents/upload', t)
      .field({ patientId: pid, mode: 'demo', synthetic: 'true' })
      .attach('file', data, 'demo.png')
  await upload(a, Buffer.from('wrong')).expect(415)
  const bytes = await sharp({ create: { width: 30, height: 20, channels: 3, background: 'white' } })
    .png()
    .toBuffer()
  await upload(b, bytes).expect(404)
  const pair = await Promise.all([upload(a, bytes), upload(a, bytes)])
  expect(pair.map((r) => r.status).sort()).toEqual([200, 202])
  did = pair[0].body.documentId
  jid = pair[0].body.jobId
  expect(pair[1].body.jobId).toBe(jid)
  await get('documents/' + did + '/preview', b).expect(404)
  await get('documents/' + did + '/preview', a).expect(200)
  expect((await one('SELECT count(*)::int n FROM processing_jobs')).n).toBe(1)
})

import { extraction, evidence, simulate } from '../src/validators/clinical.js'
import { Gemini } from '../src/services/gemini.js'
import { vi } from 'vitest'
test('mock SDK, schema and evidence validation', async () => {
  const p = [{ page: 2, method: 'PDF', content: 'Allergy: Sample' }]
  const x = simulate(p, 'Medical history')
  const sdk = { models: { generateContent: vi.fn(async () => ({ text: JSON.stringify(x) })) } }
  const mock = new Gemini((await get('auth/me', a)).body.org, AbortSignal.timeout(2000), sdk as any)
  expect(await mock.extract(p, 'Medical history')).toEqual(x)
  expect(sdk.models.generateContent).toHaveBeenCalledOnce()
  expect(extraction.safeParse({}).success).toBe(false)
  expect(evidence(p, x.allergies[0])).toBe('MATCHED')
  expect(evidence(p, { ...x.allergies[0], sourcePage: 3 })).toBe('UNSUPPORTED')
  await get('jobs/' + jid, b).expect(404)
})

import { fixture, pdf } from '../src/modules/samples.js'
import { processJob } from '../src/services/pipeline.js'
let report: string, org: string
test('two-page PDF, idempotency, authorization, manual review and original retention', async () => {
  org = (await get('auth/me', a)).body.org
  const bytes = await pdf(fixture(0, 0))
  const result = await post('documents/upload', a)
    .field({ patientId: pid, mode: 'demo', synthetic: 'true' })
    .attach('file', bytes, 'case.pdf')
    .expect(202)
  report = result.body.documentId
  const run = () => processJob(org, result.body.jobId, 0)
  await Promise.all([run(), run()])
  await run()
  const path = 'documents/' + report + '/extraction'
  const { body: r } = await get(path, a).expect(200)
  expect(r.pages.length).toBe(2)
  expect(r.findings.length).toBeGreaterThan(3)
  expect(r.findings.some((f: any) => f.page === 2 && f.evidence === 'MATCHED')).toBe(true)
  await get(path, b).expect(404)
  const fid = r.findings[0].id
  await post('records/' + r.record.id + '/approve', a)
    .send({})
    .expect(409)
  await patch('findings/' + fid, b)
    .send({ value: 'edited' })
    .expect(404)
  await patch('findings/' + fid, a)
    .send({ value: 'Corrected sample' })
    .expect(200)
  for (const f of r.findings)
    await post('findings/' + f.id + '/verify', a)
      .send({ note: 'Source read' })
      .expect(200)
  await post('records/' + r.record.id + '/approve', a)
    .send({})
    .expect(200)
  const approved = (await get(path, a)).body
  expect(approved.record.original).toEqual(r.record.original)
  expect(approved.findings.find((f: any) => f.id === fid).value).toBe('Corrected sample')
  await patch('findings/' + fid, a)
    .send({ value: 'unexpected' })
    .expect(409)
})

import { rrf, insufficient } from '../src/services/retrieval.js'
test('RRF, tenant-scoped citations and cache invalidation', async () => {
  expect(
    rrf([
      ['a', 'b'],
      ['b', 'c'],
    ])[0],
  ).toBe('b')
  const ask = (token: string, question = 'What medications are documented?') =>
    post('chat/query', token).send({ patientId: pid, question })
  await ask(b).expect(404)
  const { body } = await ask(a).expect(200)
  expect(body.citations[0]).toMatchObject({ document_id: report, page: 2 })
  await get('chat/conversations/' + body.conversationId, b).expect(404)
  expect((await ask(a, 'Should we admit this patient?')).body.answer).toBe(insufficient)
  await ask(a).expect(200)
  const misses = async () =>
    Number(
      (
        await one(
          "SELECT count(*) n FROM api_usage_metrics WHERE org_id=$1 AND kind='cache.miss'",
          [org],
        )
      ).n,
    )
  const m = await misses()
  await patch('patients/' + pid, a)
    .send({ contact: 'demo' })
    .expect(200)
  await ask(a).expect(200)
  expect(await misses()).toBeGreaterThan(m)
})

test('referral transitions, stats, audit and R4 schemas', async () => {
  const r = await post('referrals', a)
    .send({
      patientId: pid,
      referrer: 'Clinic',
      specialty: 'Intake',
      date: '2026-01-01',
      reviewer: null,
      documents: [report],
    })
    .expect(201)
  const path = 'referrals/' + r.body.id
  await patch(path + '/status', b)
    .send({ status: 'UNDER_REVIEW' })
    .expect(404)
  await patch(path + '/status', a)
    .send({ status: 'APPROVED' })
    .expect(409)
  await patch(path + '/status', a)
    .send({ status: 'UNDER_REVIEW' })
    .expect(200)
  expect((await get(path, a)).body.history.length).toBe(2)
  expect((await get('dashboard/stats', a).expect(200)).body.metrics.completed).toBe(1)
  expect((await get('dashboard/stats', b)).body.documents).toBe(0)
  await get('audit-logs', a).expect(200)
  await get('patients/' + pid + '/fhir', b).expect(404)
  const result = await get('patients/' + pid + '/fhir', a)
  expect(result.body.error).toBeUndefined()
  expect(result.body.entry.map((e: any) => e.resource.resourceType)).toContain(
    'MedicationStatement',
  )
})

import { env } from '../src/config/env.js'
import { rows } from '../src/repositories/db.js'
test('valid list endpoints, roles, job recovery, checked deletes, logout', async () => {
  for (const p of [
    'patients',
    'patients/' + pid,
    'referrals',
    'documents',
    'jobs',
    'admin/metrics',
    'users',
    'auth/me',
  ])
    await get(p, a).expect(200)
  await client.get('/ready').expect(200)
  const spec = (await client.get('/openapi.json')).body
  expect(Object.keys(spec.paths).length).toBeGreaterThan(28)
  const user = await post('users', a)
    .send({
      name: 'Synthetic Staff',
      role: 'STAFF',
      email: 'staff@unit.test',
      password: 'test-only-password',
    })
    .expect(201)
  const session = await post('auth/login')
    .send({ email: user.body.email, password: 'test-only-password' })
    .expect(200)
  const staff = session.body.token
  await get('audit-logs', staff).expect(403)
  await post('referrals', staff).send({}).expect(403)
  await post('jobs/' + jid + '/retry', staff).expect(403)
  await post('jobs/' + jid + '/retry', a).expect(409)
  await rows("UPDATE processing_jobs SET status='FAILED',attempts=3 WHERE id=$1", [jid])
  const j = (await post('jobs/' + jid + '/retry', a).expect(202)).body
  expect(j.generation).toBe(1)
  await processJob(org, jid, 0)
  expect((await get('jobs/' + jid, a)).body.status).toBe('QUEUED')
  await patch('users/' + user.body.id, a)
    .send({ role: 'REVIEWER' })
    .expect(200)
  await get('patients', staff).expect(401)
  await client
    .delete('/api/documents/' + did)
    .set('Authorization', 'Bearer ' + b)
    .set('X-CareParse', '1')
    .expect(404)
  await client
    .delete('/api/documents/' + did)
    .set('Authorization', 'Bearer ' + a)
    .set('X-CareParse', '1')
    .expect(204)
  await get('documents/' + did, a).expect(404)
  await post('auth/logout')
    .set('Cookie', session.headers['set-cookie'][0].split(';')[0])
    .expect(204)
})
test('automatic uploads merge both sources and do not repeat AI calls on duplicate jobs', async () => {
  env.GEMINI_API_KEY = 'offline-mock'
  const classify = vi.spyOn(Gemini.prototype, 'classify').mockResolvedValue('Prescription')
  const extract = vi.spyOn(Gemini.prototype, 'extract').mockImplementation(async (pages) => {
    const result = simulate(pages, 'Prescription')
    result.allergies = []
    result.procedures.push({
      value: 'Sample procedure',
      sourcePage: 2,
      sourceText: 'Sample procedure was documented',
    })
    return result
  })
  const embed = vi.spyOn(Gemini.prototype, 'embed').mockResolvedValue(Array(768).fill(0.1))
  try {
    const example = fixture(1, 0)
    example.pages[1].push('Sample procedure was documented')
    const data = await pdf(example)
    const send = () =>
      post('documents/upload', a)
        .field({ patientId: pid, synthetic: 'true' })
        .attach('file', data, 'sample.pdf')
    const result = await send().expect(202)
    const run = () => processJob(org, result.body.jobId, 0)
    await run()
    const path = 'documents/' + result.body.documentId
    expect((await get(path, a)).body.mode).toBe('assisted')
    const {
      body: { record, findings },
    } = await get(path + '/extraction', a).expect(200)
    expect(record.original.processing).toMatchObject({ method: 'combined', localIndex: false })
    expect(record.original.sources.local.procedures).toHaveLength(0)
    expect(record.original.sources.ai.allergies).toHaveLength(0)
    expect(findings.filter((f: any) => f.category === 'medications')).toHaveLength(2)
    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: 'Penicillin', evidence: 'MATCHED', status: 'PENDING' }),
        expect.objectContaining({
          value: 'Sample procedure',
          evidence: 'MATCHED',
          status: 'PENDING',
        }),
      ]),
    )
    await send().expect(200)
    await run()
    expect(classify).toHaveBeenCalledOnce()
    expect(extract).toHaveBeenCalledOnce()
    expect(embed).toHaveBeenCalledTimes(2)
    expect(
      (
        await one('SELECT count(*)::int n FROM clinical_records WHERE document_id=$1', [
          result.body.documentId,
        ])
      ).n,
    ).toBe(1)
    const generate = vi
      .spyOn(Gemini.prototype, 'generate')
      .mockResolvedValue({ answer: 'No source', ids: ['not-in-context'] })
    const reply = await post('chat/query', a)
      .send({ patientId: pid, question: 'What medications are documented?' })
      .expect(200)
    expect(reply.body.answer).toBe(insufficient)
    const sent = generate.mock.calls[0][2] as { chunks: Array<{ id: string }> }
    const allowed = await rows('SELECT id FROM document_chunks WHERE document_id=$1', [
      result.body.documentId,
    ])
    expect(sent.chunks.length).toBeGreaterThan(0)
    expect(sent.chunks.every((c) => allowed.some((row) => row.id === c.id))).toBe(true)
    generate
      .mockRejectedValueOnce(Error('Provider unavailable'))
      .mockResolvedValueOnce({ answer: '', ids: [] })
    for (const question of ['Are any allergies documented?', 'What allergies are mentioned?']) {
      const { body } = await post('chat/query', a).send({ patientId: pid, question }).expect(200)
      expect(body.answer).toContain('Penicillin')
      expect(
        body.citations.some((c: { excerpt: string }) => c.excerpt.includes('Penicillin')),
      ).toBe(true)
    }
  } finally {
    vi.restoreAllMocks()
    env.GEMINI_API_KEY = ''
  }
})
test('a shared workspace uses local tables and older records get read-only previews', async () => {
  const orgB = (await get('auth/me', b)).body.org
  const p = await post('patients', b)
    .send({
      first_name: 'Ira',
      last_name: 'River',
      gender: 'other',
      dob: '1991-01-01',
      mrn: 'EX2',
      contact: 'example',
    })
    .expect(201)
  await rows('UPDATE organizations SET demo=true WHERE id=$1', [orgB])
  env.GEMINI_API_KEY = 'offline-mock'
  const classify = vi.spyOn(Gemini.prototype, 'classify').mockRejectedValue(Error('unexpected'))
  const extract = vi.spyOn(Gemini.prototype, 'extract').mockRejectedValue(Error('unexpected'))
  const embed = vi.spyOn(Gemini.prototype, 'embed').mockRejectedValue(Error('unexpected'))
  try {
    const sample = fixture(1, 1)
    sample.pages = [
      ['Name: Another Example', 'Test | Result | Unit | Reference', 'Marker | 8 | pg | 0-10'],
    ]
    const data = await pdf(sample)
    const send = (mode: string) =>
      post('documents/upload', b)
        .field({ patientId: p.body.id, mode, synthetic: 'true' })
        .attach('file', data, 'lab.pdf')
    await send('gemini').expect(403)
    const { body: job } = await send('auto').expect(202)
    await processJob(orgB, job.jobId, 0)
    const path = 'documents/' + job.documentId + '/extraction'
    const current = (await get(path, b).expect(200)).body
    expect(current.record.original.processing.method).toBe('local')
    expect(current.nameMismatch).toBe(true)
    expect(current.findings).toContainEqual(
      expect.objectContaining({
        category: 'laboratoryResults',
        evidence: 'MATCHED',
        value: 'Marker 8 pg (reference 0-10)',
      }),
    )
    expect(current.labPreview).toEqual([])
    // Reproduce an old empty extraction with only its page text retained.
    await rows('DELETE FROM clinical_findings WHERE record_id=$1', [current.record.id])
    await rows('UPDATE clinical_records SET original=$2 WHERE id=$1', [
      current.record.id,
      JSON.stringify(simulate([], 'Laboratory report')),
    ])
    const preview = (await get(path, b).expect(200)).body
    expect(preview.labPreview).toHaveLength(1)
    expect(preview.labPreview[0].sourcePage).toBe(1)
    expect((await get(path, b)).body.findings).toEqual([])
    expect(classify).not.toHaveBeenCalled()
    expect(extract).not.toHaveBeenCalled()
    expect(embed).not.toHaveBeenCalled()
  } finally {
    await rows('UPDATE organizations SET demo=false WHERE id=$1', [orgB])
    vi.restoreAllMocks()
    env.GEMINI_API_KEY = ''
  }
})
test('an unavailable AI service keeps local findings ready for review', async () => {
  env.GEMINI_API_KEY = 'offline-mock'
  vi.spyOn(Gemini.prototype, 'classify').mockRejectedValue(Error('unavailable'))
  const extract = vi.spyOn(Gemini.prototype, 'extract').mockRejectedValue(Error('unavailable'))
  const embed = vi.spyOn(Gemini.prototype, 'embed').mockRejectedValue(Error('unexpected'))
  try {
    const bytes = await pdf(fixture(1, 1))
    const { body: job } = await post('documents/upload', a)
      .field({ patientId: pid, mode: 'auto', synthetic: 'true' })
      .attach('file', bytes, 'sample.pdf')
      .expect(202)
    await processJob(org, job.jobId, 0)
    const r = (await get('documents/' + job.documentId + '/extraction', a).expect(200)).body
    expect(r.record.original.processing).toMatchObject({ method: 'fallback', localIndex: true })
    expect(
      r.findings.filter((f: any) => f.category === 'laboratoryResults' && f.evidence === 'MATCHED'),
    ).toHaveLength(2)
    expect(extract).toHaveBeenCalledOnce()
    expect(embed).not.toHaveBeenCalled()
    const { body: local } = await post('documents/upload', a)
      .field({ patientId: pid, mode: 'demo', synthetic: 'true' })
      .attach('file', bytes, 'local.pdf')
      .expect(202)
    await processJob(org, local.jobId, 0)
    expect(
      (await get('documents/' + local.documentId + '/extraction', a)).body.record.original
        .processing.method,
    ).toBe('local')
    expect(extract).toHaveBeenCalledOnce()
  } finally {
    vi.restoreAllMocks()
    env.GEMINI_API_KEY = ''
  }
})
