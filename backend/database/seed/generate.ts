import { fixture, pdf, banner } from '../../src/modules/samples.js'
import { mkdir, writeFile } from 'node:fs/promises'
const records = []
await mkdir('database/seed/samples', { recursive: true })
for (let i = 0; i < 10; i++)
  for (const n of [0, 1]) {
    const sample = fixture(i, n),
      filename = sample.patient.mrn + '-' + n + '.pdf'
    await writeFile('database/seed/samples/' + filename, await pdf(sample))
    records.push({ filename, label: banner, ...sample })
  }
await writeFile('database/seed/ground-truth.json', JSON.stringify(records, null, 2))
