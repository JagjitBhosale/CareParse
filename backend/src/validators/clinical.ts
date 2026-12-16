import { z } from 'zod'
export const types = [
  'Discharge summary',
  'Referral form',
  'Prescription',
  'Laboratory report',
  'Medical history',
  'Radiology report',
  'Consultation note',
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
// Paired-column headers and stand-alone sections used in clinical centre reports.
// Keep qualifiers and complete paragraphs intact, including negations.
const headings = new Map([
  ['Findings', 'medicalHistory'],
  ['Impression', 'medicalHistory'],
  ['Medical history', 'medicalHistory'],
  ['Assessment', 'medicalHistory'],
  ['Final diagnoses', 'diagnoses'],
  ['Hospital course', 'medicalHistory'],
  ['Medication reconciliation', 'medications'],
  ['Discharge medication record', 'medications'],
])
function* reportFields(content: string) {
  const lines = content.split(/\r?\n/).map((line) => line.trim())
  const paired = lines.some((line) => /^Patient\s+.{1,140}\s+Patient ID\s+\S+$/i.test(line))
  for (const [i, line] of lines.entries()) {
    const split = line.indexOf(':')
    if (split > 0) {
      const name = line.slice(0, split).trim(),
        value = line.slice(split + 1).trim()
      if (value && Object.hasOwn(fields, name)) yield { key: fields[name], value, line }
    }
    if (!paired) continue
    const identity = /^Patient\s+(.{1,140}?)\s+Patient ID\s+(\S+)$/i.exec(line)
    if (identity) {
      yield { key: 'name', value: identity[1].replace(/\s+\(fictional\)$/i, ''), line }
      yield { key: 'medicalRecordNumber', value: identity[2], line }
    }
    const sex = /^Age\s*\/\s*Sex\s+\d+ years?\s*\/\s*(\w+)\s+Report ID\s+\S+$/i.exec(line)
    if (sex) yield { key: 'gender', value: sex[1], line }
    const key = headings.get(line)
    if (!key) continue
    // Accept only complete, bounded sections on this page.
    const body: string[] = []
    for (const part of lines.slice(i + 1, i + 9)) {
      if (!part || headings.has(part)) break
      body.push(part)
      if (/[.!?]$/.test(part)) {
        yield { key, value: body.join(' '), line: [line, ...body].join('\n') }
        break
      }
    }
  }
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
    for (const { key, value, line } of reportFields(p.content)) {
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
