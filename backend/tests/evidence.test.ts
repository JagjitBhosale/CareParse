import { beforeAll, afterAll, expect, test } from 'vitest'
import { migrate, closeDB, one } from '../src/repositories/db.js'
import { prepareDemoWorkspaces } from '../src/demo.js'
import { get, post, patch, register } from './helpers.js'
import { insufficient } from '../src/services/retrieval.js'
import { quotedAnswer } from '../src/services/localEvidence.js'

let admin: string, reviewer: string, staff: string, patientId: string, xray: string, lab: string
beforeAll(async () => {
  await migrate()
  await prepareDemoWorkspaces()
  const login = async (role: string) =>
    (await post('auth/demo').send({ role }).expect(200)).body.token
  admin = await login('ADMIN')
  reviewer = await login('REVIEWER')
  staff = await login('STAFF')
  patientId = (await get('patients?q=CP-DEMO-001', admin)).body.items[0].id
  const { documents } = (await get('patients/' + patientId, admin)).body
  const path = (filename: string) =>
    'documents/' +
    documents.find((d: { filename: string }) => d.filename === filename).id +
    '/extraction'
  xray = path('03_chest_xray.pdf')
  lab = path('01_blood_test.pdf')
})
afterAll(closeDB)

test('answers the demo questions from cited sentences and lab rows', async () => {
  const ask = async (question: string) =>
    (await post('chat/query', admin).send({ patientId, question }).expect(200)).body
  const allergy = await ask('Are any allergies documented?')
  expect(allergy.answer).toBe('• No known drug allergies recorded.')
  expect((await ask('Does the patient have any known allergies?')).answer).toBe(allergy.answer)
  expect(allergy.citations).toEqual([
    expect.objectContaining({
      filename: '04_consultation_prescription.pdf',
      page: 1,
      excerpt: 'No known drug allergies recorded.',
    }),
  ])
  const hb = await ask('What is Haemoglobin of patient')
  expect(hb.answer).toContain('Hemoglobin 13.8 g/dL')
  expect(hb.citations[0].excerpt).toMatch(/^Hemoglobin 13.8/)
  const meds = await ask('What medications are documented?')
  expect(meds.answer).toMatch(/metformin 500 mg/i)
  expect(meds.answer).not.toMatch(/medicine clinic/i)
  for (const query of [
    'What problem he has',
    'What conditions are mentioned?',
    'what are findings',
  ]) {
    expect((await ask(query)).answer).toMatch(/pneumonia/i)
  }
  expect((await ask('Liver & Kidney Function Pane')).answer).toContain('Creatinine 1.0 mg/dL')
  expect((await ask('What are the lab results?')).answer).toContain('HbA1c 7.8%')
  for (const query of ['What is cholesterol?', 'Should the patient take metformin?']) {
    expect(await ask(query)).toMatchObject({ answer: insufficient, citations: [] })
  }
})

test('does not drop negation across a line break or quote outside the selected chunk', () => {
  const page = {
    document_id: 'doc',
    page: 1,
    content: 'No known drug\nallergies recorded.\nOther details.',
  }
  const hit = {
    ...page,
    content: 'No known drug allergies recorded.',
    id: '1',
    filename: 'test.pdf',
    review: 'PENDING',
    mode: 'demo',
    doc_type: 'Other',
  }
  expect(quotedAnswer('Any allergies?', [hit], [page])?.answer).toBe(
    '• No known drug allergies recorded.',
  )
  expect(
    quotedAnswer('Any allergies?', [{ ...hit, content: 'allergies recorded.' }], [page]),
  ).toBeUndefined()
})

test('batch verification checks role, tenant, evidence, version and record lock, preserving existing decisions', async () => {
  const read = async (path = xray) => (await get(path, admin).expect(200)).body
  const initial = await read()
  const other = await read(lab)
  const base = 'records/' + initial.record.id
  const verify = (token: string, pendingVersion: string, note = '') =>
    post(base + '/verify-all', token).send({ pendingVersion, note })
  const [first, second] = initial.findings
  await verify(staff, initial.pendingVersion).expect(403)
  await verify((await register('isolated')).token, initial.pendingVersion).expect(404)
  await patch('findings/' + first.id, admin)
    .send({ value: 'Corrected example' })
    .expect(200)
  await verify(admin, initial.pendingVersion).expect(409)
  await post('findings/' + first.id + '/verify', admin)
    .send({ note: 'Checked' })
    .expect(200)
  await patch('findings/' + second.id, admin)
    .send({ action: 'REJECTED' })
    .expect(200)
  await post(base + '/findings', admin)
    .send({ category: 'medicalHistory', value: 'Synthetic value', quote: 'unmatched', page: 1 })
    .expect(201)
  const { pendingVersion, findings } = await read()
  const pending = findings.filter((f: { status: string }) => f.status === 'PENDING')
  await verify(reviewer, pendingVersion, '  ').expect(400)
  expect((await read()).pendingVersion).toBe(pendingVersion)
  const note = 'Manually compared with original'
  const { body } = await verify(reviewer, pendingVersion, note).expect(200)
  expect(body.verified).toBe(pending.length)
  const reviewed = await read()
  expect(reviewed.record.status).toBe('PENDING')
  expect(reviewed.findings.filter((f: { status: string }) => f.status === 'PENDING')).toHaveLength(
    0,
  )
  expect(reviewed.findings).toEqual(
    expect.arrayContaining(findings.filter((f: { status: string }) => f.status !== 'PENDING')),
  )
  for (const f of pending) {
    expect(reviewed.history).toContainEqual(
      expect.objectContaining({
        finding_id: f.id,
        action: 'VERIFIED',
        note,
        before_value: f.value,
        after_value: f.value,
      }),
    )
  }
  expect(
    await one('SELECT action FROM audit_logs WHERE target=$1 AND action LIKE $2', [
      initial.record.id,
      'Verified % pending findings',
    ]),
  ).toBeTruthy()
  expect((await read(lab)).pendingVersion).toBe(other.pendingVersion)
  await verify(reviewer, pendingVersion, note).expect(409)
  await post(base + '/approve', admin)
    .send({})
    .expect(200)
  await verify(admin, pendingVersion).expect(409)
})
