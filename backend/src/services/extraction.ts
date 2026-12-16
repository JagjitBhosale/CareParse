import type { z } from 'zod'
import {
  evidence,
  extraction,
  groups,
  identity,
  normalize,
  labeledFields,
  types,
  type Fact,
  type Page,
} from '../validators/clinical.js'
import { labTables } from '../validators/labTables.js'

export type Clinical = z.infer<typeof extraction>

export function localExtraction(pages: Page[]) {
  const labs = labTables(pages)
  const heading = pages[0]?.content.toLowerCase() || ''
  const kind =
    (/^consultation (?:&|and) medication record\s*$/im.test(heading)
      ? 'Consultation note'
      : undefined) ??
    types.find((t) => heading.includes(t.toLowerCase())) ??
    (labs.hasTable ? 'Laboratory report' : 'Other clinical document')
  const { result: local, truncated } = labeledFields(pages, kind)
  const { laboratoryResults, patient, conflictingInformation } = local
  for (const { value, sourcePage, sourceText } of labs.rows) {
    laboratoryResults.push({ value, sourcePage, sourceText })
  }
  for (const name of labs.names) {
    if (!patient.name) patient.name = name
    else if (normalize(name.value) !== normalize(patient.name.value))
      conflictingInformation.push(name)
  }
  return { local, truncated: truncated || labs.truncated }
}

// Keep numeric signs, decimals and dosage units significant when comparing transcriptions.
function labParts(value: string) {
  let range = ''
  const key = normalize(value)
    .replace(/\s*\(([^()]+)\)$/, (suffix, content: string) => {
      const label = /^(?:ref(?:erence)?\.?(?: (?:range|interval))?|range)\s*[:=]?\s+/i
      // A bare interval in parentheses is also a common transcription.
      if (
        !label.test(content) &&
        !/^(?:[<>≤≥]=?\s*\d|[+-]?\d+(?:\.\d+)?\s*[-–—]\s*\d)/.test(content)
      )
        return suffix
      range = content.replace(label, '').replace(/[–—]/g, '-').replace(/\s+/g, '')
      return ''
    })
    .replace(/[:|]|\s=\s/g, ' ')
    .replace(/(\d)%/g, '$1 %')
    .replace(/\s+/g, ' ')
    .trim()
  return { key, range }
}

function sameFact(a: Fact, b: Fact, lab: boolean) {
  if (a.sourcePage !== b.sourcePage) return false
  if (normalize(a.value) === normalize(b.value)) return true
  if (!lab) return false
  const { key: one, range: rangeA } = labParts(a.value)
  const { key: two, range: rangeB } = labParts(b.value)
  if (rangeA && rangeB && rangeA !== rangeB) return false
  if (one === two) return true
  // A shorter transcription of the same row may omit the units or reference interval.
  const quote = normalize(a.sourceText),
    other = normalize(b.sourceText)
  if (!quote || !other || (!quote.includes(other) && !other.includes(quote))) return false
  const [short, long] = one.length < two.length ? [one, two] : [two, one]
  return /\d$/.test(short) && long.startsWith(short + ' ') && !/\d/.test(long.slice(short.length))
}

export function combineExtractions(local: Clinical, model: Clinical, pages: Page[]): Clinical {
  const merged = structuredClone(local)
  if (model.documentType !== 'Other clinical document') merged.documentType = model.documentType
  const supported = (f: Fact) => evidence(pages, f) === 'MATCHED'
  for (const category of groups) {
    const target = merged[category]
    for (const f of model[category]) {
      const index = target.findIndex((old) => sameFact(old, f, category === 'laboratoryResults'))
      if (index < 0) target.push(f)
      else if (!supported(target[index]) && supported(f)) target[index] = f
    }
  }
  function combineField(a: Fact | null, b: Fact | null) {
    if (!a || !b) return a ?? b
    const preferred = supported(a) || !supported(b) ? a : b
    const alternative = preferred === a ? b : a
    if (
      normalize(a.value) !== normalize(b.value) &&
      !merged.conflictingInformation.some((f) => sameFact(f, alternative, false))
    ) {
      merged.conflictingInformation.push(alternative)
    }
    return preferred
  }
  for (const k of identity) merged.patient[k] = combineField(local.patient[k], model.patient[k])
  for (const k of ['reason', 'referrer', 'specialty'] as const) {
    merged.referralDetails[k] = combineField(local.referralDetails[k], model.referralDetails[k])
  }
  return merged
}
