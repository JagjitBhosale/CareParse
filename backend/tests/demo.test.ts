import { afterAll, expect, test } from 'vitest'
import { migrate, closeDB, one, rows } from '../src/repositories/db.js'
import { prepareDemoWorkspaces } from '../src/demo.js'
import { env } from '../src/config/env.js'
import { post, get, register } from './helpers.js'

afterAll(closeDB)

test('startup prepares public demo data once and preserves registered and demo records', async () => {
  await migrate()
  const owner = await register('private-team')
  await post('auth/demo').send({}).expect(503)
  env.DEMO_MODE = false
  try {
    await prepareDemoWorkspaces()
    await post('auth/demo').send({}).expect(404)
    expect((await one('SELECT count(*)::int n FROM organizations WHERE demo')).n).toBe(0)
  } finally {
    env.DEMO_MODE = true
  }
  await prepareDemoWorkspaces()
  const { body: session } = await post('auth/demo').send({}).expect(200)
  expect(session.user).toMatchObject({
    organization: 'Northstar Health',
    role: 'ADMIN',
    demo: true,
  })
  const counts = async () => (await get('dashboard/stats', session.token).expect(200)).body
  expect(await counts()).toMatchObject({ patients: 6, documents: 15, pending: 12 })
  for (const role of ['REVIEWER', 'STAFF']) {
    const { body } = await post('auth/demo').send({ role }).expect(200)
    expect(body.user).toMatchObject({ org: session.user.org, role, demo: true })
  }
  const caseSearch = (await get('patients?q=CP-DEMO-001', session.token).expect(200)).body
  expect(caseSearch.total).toBe(1)
  const demo = caseSearch.items[0]
  expect(demo).toMatchObject({ first_name: 'Aarav', last_name: 'Demo', documents: 5 })
  const record = (await get('patients/' + demo.id, session.token).expect(200)).body
  expect(record.documents.map((d: any) => d.doc_type).sort()).toEqual([
    'Consultation note',
    'Discharge summary',
    'Laboratory report',
    'Laboratory report',
    'Radiology report',
  ])
  for (const d of record.documents) {
    expect(d).toMatchObject({ status: 'REVIEW_REQUIRED', review: 'PENDING' })
    const { body } = await get('documents/' + d.id + '/extraction', session.token).expect(200)
    expect(body.record.original.patient.medicalRecordNumber.value).toBe('CP-DEMO-001')
    expect(body.record.original.patient.dateOfBirth).toBeNull()
    expect(
      body.findings.some((f: any) =>
        ['laboratoryResults', 'medications', 'medicalHistory', 'diagnoses'].includes(f.category),
      ),
    ).toBe(true)
    for (const f of body.findings)
      expect(f).toMatchObject({ evidence: 'MATCHED', status: 'PENDING', page: 1 })
  }
  const labs = record.findings.filter((f: any) => f.category === 'laboratoryResults')
  expect(labs).toHaveLength(17)
  expect(labs.map((f: any) => f.value)).toContain('WBC 13.2 x10^3/uL (reference 4.0-11.0 x10^3/uL)')
  expect(labs.map((f: any) => f.value)).toContain('HbA1c 7.8 % (reference Below 5.7%)')
  await get('patients/' + demo.id, owner.token).expect(404)
  const patient = await one("SELECT id FROM patients WHERE org_id=$1 AND mrn='CP-10701'", [
    session.user.org,
  ])
  await rows("UPDATE patients SET contact='custom training entry' WHERE id=$1", [patient.id])
  await rows("UPDATE patients SET contact='edited contact' WHERE id=$1", [demo.id])
  await prepareDemoWorkspaces()
  await prepareDemoWorkspaces(true)
  expect((await one('SELECT contact FROM patients WHERE id=$1', [demo.id])).contact).toBe(
    'edited contact',
  )
  expect(await counts()).toMatchObject({ patients: 6, documents: 15, pending: 12 })
  expect((await one('SELECT contact FROM patients WHERE id=$1', [patient.id])).contact).toBe(
    'custom training entry',
  )
  expect((await one('SELECT count(*)::int n FROM documents')).n).toBe(25)
  expect((await one('SELECT count(*)::int n FROM referrals')).n).toBe(10)
  expect((await one('SELECT count(*)::int n FROM organization_memberships')).n).toBe(7)
  expect((await get('dashboard/stats', owner.token).expect(200)).body).toMatchObject({
    patients: 0,
    documents: 0,
  })
  await get('patients/' + patient.id, owner.token).expect(404)
}, 120000)
