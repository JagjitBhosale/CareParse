import { test, expect } from 'vitest'
import { env } from '../src/config/env.js'
import { Gemini } from '../src/services/gemini.js'
import { migrate, one, closeDB } from '../src/repositories/db.js'
test.skipIf(process.env.RUN_GEMINI_TEST !== '1' || !env.GEMINI_API_KEY)(
  'real SDK on synthetic data only',
  async () => {
    try {
      await migrate()
      const u = await one(
        "INSERT INTO organizations(name) VALUES('Synthetic integration test') RETURNING id",
      )
      const sdk = new Gemini(u.id, AbortSignal.timeout(55000))
      const text =
        'SYNTHETIC DEMO DATA — NOT A REAL PATIENT RECORD\nPrescription\nPatient: Fictional Test\nMedication: Saline spray 0.65%'
      expect((await sdk.embed(text)).length).toBe(768)
      const result = await sdk.extract([{ page: 1, method: 'PDF', content: text }], 'Prescription')
      expect(result.medications[0].sourcePage).toBe(1)
    } finally {
      await closeDB()
    }
  },
)
