import { Ajv } from 'ajv'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { rows, tx } from '../repositories/db.js'
import { patient, audit } from '../repositories/workspace.js'
import type { Member } from '../types/index.js'
import { Failure } from '../utils/http.js'
const schemas = JSON.parse(readFileSync('database/schemas/fhir-r4.json', 'utf8'))
const ajv = new Ajv({
  strict: false,
  validateFormats: false,
  unicodeRegExp: false,
  inlineRefs: false,
})
ajv.addSchema(schemas, 'r4')
export function validateResource(resource: any) {
  const validator = ajv.getSchema('r4#/definitions/' + resource.resourceType)
  if (!validator || !validator(resource))
    throw new Failure(422, 'R4 schema validation failed for ' + resource.resourceType)
}
export async function bundle(u: Member, pid: string) {
  return tx(async () => {
    const p = await patient(u.org, pid)
    const docs = await rows(
      `SELECT d.id,d.filename,d.mime,d.doc_type,d.created_at,r.id rid FROM documents d JOIN clinical_records r ON r.org_id=d.org_id AND r.document_id=d.id WHERE d.org_id=$1 AND d.patient_id=$2 AND r.status='APPROVED'`,
      [u.org, pid],
    )
    if (!docs.length) throw new Failure(409, 'Approve a clinical record before exporting')
    const subject = { reference: 'urn:uuid:' + pid }
    const entries: any[] = []
    function add(resource: any) {
      validateResource(resource)
      entries.push({ fullUrl: 'urn:uuid:' + resource.id, resource })
    }
    add({
      resourceType: 'Patient',
      id: pid,
      identifier: [{ system: 'urn:uuid:' + u.org, value: p.mrn }],
      name: [{ family: p.last_name, given: [p.first_name] }],
      birthDate: p.dob,
      gender: p.gender,
    })
    for (const d of docs) {
      add({
        resourceType: 'DocumentReference',
        id: d.id,
        status: 'current',
        subject,
        date: new Date(d.created_at).toISOString(),
        type: { text: d.doc_type },
        content: [{ attachment: { title: d.filename, contentType: d.mime } }],
      })
      const facts = await rows(
        "SELECT * FROM clinical_findings WHERE org_id=$1 AND record_id=$2 AND status='VERIFIED'",
        [u.org, d.rid],
      )
      for (const f of facts) {
        const code = { text: f.value },
          id = f.id
        if (f.category === 'diagnoses') add({ resourceType: 'Condition', id, subject, code })
        if (f.category === 'medications')
          add({
            resourceType: 'MedicationStatement',
            id,
            subject,
            status: 'unknown',
            medicationCodeableConcept: code,
          })
        if (f.category === 'allergies')
          add({ resourceType: 'AllergyIntolerance', id, patient: subject, code })
        if (f.category === 'laboratoryResults')
          add({
            resourceType: 'Observation',
            id,
            subject,
            status: 'unknown',
            code,
            valueString: f.value,
            derivedFrom: [{ reference: 'urn:uuid:' + d.id }],
          })
      }
    }
    const out = {
      resourceType: 'Bundle',
      id: randomUUID(),
      type: 'collection',
      timestamp: new Date().toISOString(),
      entry: entries,
    }
    validateResource(out)
    await audit(u, 'Exported approved FHIR bundle', out.id, pid)
    return out
  })
}
