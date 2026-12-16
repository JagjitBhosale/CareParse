import assert from 'node:assert/strict'
import { post, get, client } from './helpers.js'
import { closeDB } from '../src/repositories/db.js'
import { redis } from '../src/services/cache.js'
try {
  const session = await post('auth/demo').send({}).expect(200)
  const { token, user } = session.body
  assert.equal(user.organization, 'Northstar Health')
  const dashboard = await get('dashboard/stats', token).expect(200)
  assert.equal(dashboard.body.patients, 6)
  assert.equal(dashboard.body.documents, 15)
  assert.equal(dashboard.body.pending, 12)
  const library = (await get('documents?status=PENDING', token).expect(200)).body
  assert.equal(library.total, 12)
  const casePatient = (await get('patients?q=CP-DEMO-001', token).expect(200)).body.items[0]
  assert.equal(casePatient.documents, 5)
  const p = (await get('patients?q=CP-10701', token).expect(200)).body.items[0]
  const bundle = await get('patients/' + p.id + '/fhir', token).expect(200)
  assert.equal(bundle.body.entry[0].resource.birthDate, '1975-03-12')
  const other = (
    await post('auth/login')
      .send({ email: 'reviewer@harbor.example', password: 'SyntheticDemo!42' })
      .expect(200)
  ).body
  await get('patients/' + p.id, other.token).expect(404)
  await get('documents/' + library.items[0].id + '/preview', other.token).expect(404)
  await get('audit-logs', other.token).expect(403)
  for (let i = 0; i < 2; i++) {
    const r = await post('chat/query', token)
      .send({ patientId: p.id, question: 'What medications are documented?' })
      .expect(200)
    assert.ok(r.body.answer.includes('Albuterol'))
    assert.equal(r.body.citations[0].page, 2)
  }
  const m = (await get('admin/metrics', token)).body
  assert.ok(m.hits >= 1)
  assert.equal(m.calls, 0)
  await client.get('/ready').expect(200)
  console.log(
    'Verified demo organization isolation, analytics, R4 export, citation pages and repeated searches',
  )
} finally {
  await redis?.quit()
  await closeDB()
}
