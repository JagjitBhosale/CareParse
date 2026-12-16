import { readFile } from 'node:fs/promises'
import type { Member } from './types/index.js'
import { hash } from './services/cache.js'
import { one, rows, tx } from './repositories/db.js'
import { env } from './config/env.js'
import { addUser } from './services/auth.js'
import { membership, audit } from './repositories/workspace.js'
import { sample, pdf, fixture } from './modules/samples.js'
import { ingest } from './services/ingestion.js'
import { processJob } from './services/pipeline.js'
import { createReferral, transition } from './controllers/referrals.js'
const accounts = [
  ['ADMIN', 'Elise Carter'],
  ['REVIEWER', 'Alex Hart'],
  ['STAFF', 'Riley Morgan'],
] as const

// Create each demo atomically. The queue must not claim its documents while we
// generate the training reviews, and public logins must see a complete workspace.
export async function prepareDemoWorkspaces(manual = false) {
  if (!env.DEMO_MODE) return
  for (const index of [0, 1]) {
    await tx(async () => {
      if (env.DATABASE_URL) await rows('SELECT pg_advisory_xact_lock(4082013, $1::int)', [index])
      await seed(index, manual)
    })
  }
}

async function seed(index: number, manual: boolean) {
  const domain = index ? 'harbor' : 'north',
    orgName = index ? 'Harbor Medical' : 'Northstar Health'
  const orgId = '0d04c424-0780-4aba-9000-027dca972ab' + index
  const org = await one('SELECT demo FROM organizations WHERE id=$1', [orgId])
  if (org && !org.demo) throw Error('Reserved demo organization ID already in use')
  if (!org)
    await rows('INSERT INTO organizations(id,name,demo) VALUES($1,$2,true)', [orgId, orgName])
  const members = await rows(
    'SELECT m.role,u.email FROM organization_memberships m JOIN users u ON m.user_id=u.id WHERE m.org_id=$1',
    [orgId],
  )
  for (const [role, name] of accounts) {
    const email = role.toLowerCase() + '@' + domain + '.example'
    if (!members.some((m) => m.email === email && m.role === role)) {
      await addUser(name, email, 'SyntheticDemo!42', orgId, role)
    }
  }
  const member = async (role: string) =>
    membership(
      (await one('SELECT id FROM users WHERE email=$1', [role + '@' + domain + '.example'])).id,
      orgId,
    )
  const u = await member('admin')
  if (!org || manual || !(await one('SELECT 1 FROM patients WHERE org_id=$1 LIMIT 1', [orgId])))
    await seedTrainingRecords(u, await member('reviewer'), index)
  if (index === 0) await seedClinicalCase(u, manual)
}

async function seedTrainingRecords(u: Member, reviewer: Member, index: number) {
  const orgId = u.org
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

const caseFiles = [
  '01_blood_test.pdf',
  '02_liver_kidney_panel.pdf',
  '03_chest_xray.pdf',
  '04_consultation_prescription.pdf',
  '05_discharge_summary.pdf',
]

// The fixed ID marks this one-time addition to older demos, even if a reviewer
// edits the MRN. Never attach reports to an unrelated patient with the same MRN.
async function seedClinicalCase(u: Member, manual: boolean) {
  const id = '15835bdf-8a24-4d7f-82d2-5e9b61059ace'
  const mrn = 'CP-DEMO-001'
  // The reports provide age 46 in December 2026, without DOB or contact info.
  const created = await one(
    `INSERT INTO patients(id,org_id,first_name,last_name,mrn,gender,dob,contact)
     VALUES($1,$2,'Aarav','Demo',$3,'male','1980-01-01','Not provided (demo birth date is estimated)')
     ON CONFLICT DO NOTHING RETURNING id`,
    [id, u.org, mrn],
  )
  if (!created) {
    if (!manual) return
    const same = await one('SELECT id FROM patients WHERE id=$1 AND org_id=$2 AND mrn=$3', [
      id,
      u.org,
      mrn,
    ])
    if (!same) throw Error('Demo patient ID or MRN already in use')
  } else await audit(u, 'Created synthetic patient', id, id)
  for (const originalname of caseFiles) {
    const buffer = await readFile('database/seed/samples/' + mrn + '-' + originalname)
    if (
      !created &&
      (await one('SELECT 1 FROM documents WHERE org_id=$1 AND patient_id=$2 AND sha256=$3', [
        u.org,
        id,
        hash(buffer),
      ]))
    )
      continue
    const job = await ingest(u, id, { buffer, originalname, mimetype: 'application/pdf' }, 'demo')
    if (!job.duplicate) await processJob(u.org, job.jobId, 0)
  }
}
