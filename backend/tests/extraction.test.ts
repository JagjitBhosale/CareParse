import { test, expect } from 'vitest'
import { localExtraction, combineExtractions } from '../src/services/extraction.js'
import { evidence, simulate } from '../src/validators/clinical.js'
import { labTables, nameDiffers } from '../src/validators/labTables.js'

const header = 'Investigation \tObserved Value \tUnit \tBiological Reference Interval'
const page = (content: string, n = 1) => ({ page: n, method: 'PDF', content })
test('lab tables preserve page, units, qualifiers, ranges and quoted lines', () => {
  const pages = [
    page(
      'Name \t: Mr. Example Test\n' +
        header +
        '\nSample A \t0 \tmg/dL \t1-2\nSample B\n(Example method)\n<0.4 \tpg \t0-3\nPage 1\nFooter \t44 \tpg \t40-50',
    ),
    page(
      'Ignored \t0 \tpg \t1-5\nTest | Result | Unit | Reference\nSample C | 7 | % | 0-10\nSample D 8 mg/dL 0-10',
      2,
    ),
  ]
  const { local } = localExtraction(pages)
  expect(local.documentType).toBe('Laboratory report')
  expect(local.laboratoryResults.map((f) => f.value)).toEqual([
    'Sample A 0 mg/dL (reference 1-2)',
    'Sample B <0.4 pg (reference 0-3)',
    'Sample C 7 % (reference 0-10)',
    'Sample D 8 mg/dL (reference 0-10)',
  ])
  expect(local.laboratoryResults.map((f) => f.sourcePage)).toEqual([1, 1, 2, 2])
  for (const f of local.laboratoryResults) expect(evidence(pages, f)).toBe('MATCHED')
  expect(nameDiffers(labTables(pages).names, 'Example Test')).toBe(false)
  expect(nameDiffers(labTables(pages).names, 'Different Test')).toBe(true)
})
test('merging deduplicates rows without discarding conflicting values, different pages or original data', () => {
  const row = 'Sample A \t8 \tpg \t1-5'
  const pages = [page('Patient: Example Test\n' + header + '\n' + row), page(row, 2)]
  const { local } = localExtraction(pages)
  const ai = simulate([], 'Other clinical document')
  ai.patient.name = { value: 'Other name', sourceText: 'unsupported', sourcePage: 1 }
  ai.laboratoryResults = [
    { value: 'Sample A: 8 pg', sourceText: row, sourcePage: 1 },
    { value: 'Sample A 8 pg (1-5)', sourceText: row, sourcePage: 1 },
    { value: 'Sample A 8 pg (Reference range: 1 – 5)', sourceText: row, sourcePage: 1 },
    { value: 'Sample A 8 pg (1-7)', sourceText: row, sourcePage: 1 },
    { value: 'Sample A 8', sourceText: row, sourcePage: 1 },
    { value: 'Sample A 9 pg', sourceText: row, sourcePage: 1 },
    { value: 'Sample A 8 pg', sourceText: row, sourcePage: 2 },
  ]
  const combined = combineExtractions(local, ai, pages)
  expect(combined.laboratoryResults.map((f) => f.value)).toEqual([
    'Sample A 8 pg (reference 1-5)',
    'Sample A 8 pg (1-7)',
    'Sample A 9 pg',
    'Sample A 8 pg',
  ])
  expect(combined.patient.name?.value).toBe('Example Test')
  expect(combined.conflictingInformation).toEqual([ai.patient.name])
  expect(local.laboratoryResults).toHaveLength(1)
  expect(ai.laboratoryResults).toHaveLength(7)
})
test('local tables require explicit headers, stay on the same page and report the row limit', () => {
  const unlabelled = page('Sample A \t8 \tpg \t1-5')
  expect(labTables([unlabelled]).rows).toEqual([])
  const many = page(header + '\n' + 'Sample A \t8 \tpg \t1-5\n'.repeat(101))
  expect(labTables([many]).truncated).toBe(true)
  expect(labTables([many]).rows).toHaveLength(100)
})
