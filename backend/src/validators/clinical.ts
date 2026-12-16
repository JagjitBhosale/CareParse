import { z } from 'zod'
export const types = [
  'Discharge summary',
  'Referral form',
  'Prescription',
  'Laboratory report',
  'Medical history',
  'Other clinical document',
] as const
export const groups = [
  'diagnoses',
  'medications',
  'allergies',
  'laboratoryResults',
  'procedures',
  'medicalHistory',
  'missingInformation',
  'conflictingInformation',
] as const
export const identity = ['name', 'dateOfBirth', 'gender', 'medicalRecordNumber'] as const
export const categories = [...groups, ...identity, 'reason', 'referrer', 'specialty'] as const
const fact = z
  .object({
    value: z.string().min(1).max(1500),
    sourcePage: z.number().int().positive(),
    sourceText: z.string().max(2500),
  })
  .strict()
export type Fact = z.infer<typeof fact>
const many = z.array(fact).max(100)
export const extraction = z
  .object({
    documentType: z.enum(types),
    patient: z.object({
      name: fact.nullable(),
      dateOfBirth: fact.nullable(),
      gender: fact.nullable(),
      medicalRecordNumber: fact.nullable(),
    }),
    diagnoses: many,
    medications: many,
    allergies: many,
    laboratoryResults: many,
    procedures: many,
    medicalHistory: many,
    referralDetails: z.object({
      reason: fact.nullable(),
      referrer: fact.nullable(),
      specialty: fact.nullable(),
    }),
    missingInformation: many,
    conflictingInformation: many,
  })
  .strict()
export type Page = { page: number; content: string; method: string }
export function normalize(s: string) {
  return s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}
export function evidence(pages: Page[], f: Fact) {
  const text = pages.find((p) => p.page === f.sourcePage)?.content
  return text && normalize(f.sourceText) && normalize(text).includes(normalize(f.sourceText))
    ? 'MATCHED'
    : 'UNSUPPORTED'
}
export function flatten(x: z.infer<typeof extraction>) {
  const facts: { category: string; fact: Fact }[] = []
  for (const category of groups) for (const fact of x[category]) facts.push({ category, fact })
  for (const [category, fact] of Object.entries({ ...x.patient, ...x.referralDetails }))
    if (fact) facts.push({ category, fact })
  return facts
}
export const fields: Record<string, string> = {
  Patient: 'name',
  'Date of birth': 'dateOfBirth',
  Gender: 'gender',
  MRN: 'medicalRecordNumber',
  Diagnosis: 'diagnoses',
  Medication: 'medications',
  Allergy: 'allergies',
  Laboratory: 'laboratoryResults',
  Procedure: 'procedures',
  History: 'medicalHistory',
  Missing: 'missingInformation',
  Conflict: 'conflictingInformation',
  Reason: 'reason',
  Referrer: 'referrer',
  Specialty: 'specialty',
}
export function simulate(pages: Page[], documentType: string) {
  return labeledFields(pages, documentType).result
}
export function labeledFields(pages: Page[], documentType: string) {
  let truncated = false
  const result: any = {
    documentType,
    patient: { name: null, dateOfBirth: null, gender: null, medicalRecordNumber: null },
    referralDetails: { reason: null, referrer: null, specialty: null },
  }
  for (const key of groups) result[key] = []
  for (const p of pages)
    for (const line of p.content.split('\n')) {
      const split = line.indexOf(':'),
        name = line.slice(0, split).trim(),
        value = line.slice(split + 1).trim()
      const key = fields[name]
      if (split < 1 || !value || !Object.hasOwn(fields, name)) continue
      if (value.length > 1500 || line.trim().length > 2500) {
        truncated = true
        continue
      }
      const f = { value, sourcePage: p.page, sourceText: line.trim() }
      if (Array.isArray(result[key])) {
        if (result[key].length < 100) result[key].push(f)
        else truncated = true
      } else {
        const section = key in result.patient ? result.patient : result.referralDetails
        if (section[key] && section[key].value !== value) {
          if (result.conflictingInformation.length < 100) result.conflictingInformation.push(f)
          else truncated = true
        } else section[key] = f
      }
    }
  return { result: extraction.parse(result), truncated }
}
