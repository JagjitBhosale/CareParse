import { one, rows, tx, migrate, closeDB } from './repositories/db.js'
import { env } from './config/env.js'
import { addUser } from './services/auth.js'
import { membership, audit } from './repositories/workspace.js'
import { sample, pdf, fixture } from './modules/samples.js'
import { ingest } from './services/ingestion.js'
import { processJob } from './services/pipeline.js'
import { createReferral, transition } from './controllers/referrals.js'
import { checkStorage } from './services/storage.js'
import { redis } from './services/cache.js'
async function seed(index: number) {
  const domain = index ? 'harbor' : 'north',
    orgName = index ? 'Harbor Medical' : 'Northstar Health'
  const orgId = '0d04c424-0780-4aba-9000-027dca972ab' + index
  await rows(
    'INSERT INTO organizations(id,name,demo) VALUES($1,$2,true) ON CONFLICT(id) DO NOTHING',
    [orgId, orgName],
  )
  for (const [role, name] of [
    ['ADMIN', 'Elise Carter'],
    ['REVIEWER', 'Alex Hart'],
    ['STAFF', 'Riley Morgan'],
  ] as const) {
    const email = role.toLowerCase() + '@' + domain + '.example'
    if (
      !(await one(
        'SELECT user_id FROM organization_memberships m JOIN users u ON m.user_id=u.id WHERE m.org_id=$1 AND u.email=$2',
        [orgId, email],
      ))
    )
      await addUser(name, email, 'SyntheticDemo!42', orgId, role)
  }
  const member = async (role: string) =>
    membership(
      (await one('SELECT id FROM users WHERE email=$1', [role + '@' + domain + '.example'])).id,
      orgId,
    )
  const u = await member('admin'),
    reviewer = await member('reviewer')
  for (let i = 0; i < 5; i++) {
    const k = i + index * 5,
      p = sample(k)
    const patient = await one(
      'INSERT INTO patients(org_id,first_name,last_name,mrn,gender,dob,contact) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(org_id,mrn) DO UPDATE SET mrn=excluded.mrn RETURNING id',
      [orgId, p.first_name, p.last_name, p.mrn, p.gender, p.dob, p.contact],
    )
    const ids: string[] = []
    for (let n = 0; n < 2; n++) {
      const f = fixture(k, n),
        filename = f.title + ' · ' + p.mrn + '.pdf'
      const date = new Date(
        Date.now() - [0, 1, 1, 3, 4, 4, 6, 2, 0, 5][i * 2 + n] * 86400000 - (n + 1) * 600000,
      )
      const old = await one(
        `SELECT d.id AS "documentId",j.id AS "jobId",j.status FROM documents d JOIN processing_jobs j ON j.document_id=d.id AND j.org_id=d.org_id WHERE d.org_id=$1 AND d.patient_id=$2 AND d.filename=$3`,
        [orgId, patient.id, filename],
      )
      const d =
        old ||
        (await ingest(
          u,
          patient.id,
          { buffer: await pdf(f), originalname: filename, mimetype: 'application/pdf' },
          'demo',
          date,
        ))
      ids.push(d.documentId)
      if (old && old.status !== 'QUEUED') continue
      await processJob(orgId, d.jobId, 0)
      // Place synthetic jobs on the sample timeline while retaining actual execution duration.
      await tx(async () => {
        await rows(
          `UPDATE processing_jobs SET started_at=created_at+interval '1 second',finished_at=created_at+interval '1 second'+(finished_at-started_at) WHERE org_id=$1 AND id=$2`,
          [orgId, d.jobId],
        )
        if ((i < 2 && n === 0) || (i === 3 && n === 1)) {
          const r = await one(
            "UPDATE clinical_records SET status='APPROVED',reviewer=$3,approved_at=now() WHERE org_id=$1 AND document_id=$2 RETURNING id",
            [orgId, d.documentId, reviewer.id],
          )
          await rows(
            "UPDATE clinical_findings SET status='VERIFIED',reviewer=$3,reviewed_at=now() WHERE org_id=$1 AND record_id=$2",
            [orgId, r.id, reviewer.id],
          )
          await rows(
            "INSERT INTO clinical_reviews(org_id,record_id,reviewer,action,note) VALUES($1,$2,$3,'APPROVED','Simulated review for the training workspace')",
            [orgId, r.id, reviewer.id],
          )
          await rows(
            "UPDATE processing_jobs SET status='COMPLETED',history=history||$3::jsonb WHERE org_id=$1 AND id=$2",
            [orgId, d.jobId, JSON.stringify([{ stage: 'COMPLETED', at: new Date() }])],
          )
          await audit(reviewer, 'Simulated approval', r.id, patient.id)
        }
      })
    }
    if (
      !(await one('SELECT id FROM referrals WHERE org_id=$1 AND patient_id=$2', [
        orgId,
        patient.id,
      ]))
    ) {
      const ref = await createReferral(u, {
        patientId: patient.id,
        referrer: [
          'Lakeview Clinic',
          'Hillcrest Practice',
          'Vale Health',
          'Parkside Health',
          'Beacon Clinic',
        ][i],
        specialty: [
          'Cardiology',
          'Internal medicine',
          'Neurology',
          'Dermatology',
          'Outpatient care',
        ][i],
        date: new Date(Date.now() - (i + 1) * 86400000).toISOString().slice(0, 10),
        reviewer: reviewer.id,
        notes: 'Synthetic care coordination exercise',
        documents: ids,
        missing: i === 3 ? 'Referrer phone number' : '',
      })
      for (const step of [
        [],
        ['PROCESSING'],
        ['UNDER_REVIEW'],
        ['UNDER_REVIEW', 'INFORMATION_REQUIRED'],
        ['UNDER_REVIEW', 'APPROVED', 'COMPLETED'],
      ][i])
        await transition(reviewer, ref.id, step)
    }
  }
}
try {
  if (!env.DEMO_MODE) throw Error('Set DEMO_MODE=true for synthetic seed')
  await migrate()
  await checkStorage()
  for (const i of [0, 1]) await seed(i)
  console.log('Synthetic workspaces ready')
} finally {
  await redis?.quit()
  await closeDB()
}
