# CareParse project files

128 files in the source release. Generated dependencies, build artifacts, private data and local credentials are excluded.

```text
CareParse/
├── .github/
│   └── workflows/
│       └── ci.yml
├── backend/
│   ├── database/
│   │   ├── migrations/
│   │   │   └── 001_core.sql
│   │   ├── schemas/
│   │   │   └── fhir-r4.json
│   │   └── seed/
│   │       ├── samples/
│   │       │   ├── CP-10701-0.pdf
│   │       │   ├── CP-10701-1.pdf
│   │       │   ├── CP-10702-0.pdf
│   │       │   ├── CP-10702-1.pdf
│   │       │   ├── CP-10703-0.pdf
│   │       │   ├── CP-10703-1.pdf
│   │       │   ├── CP-10704-0.pdf
│   │       │   ├── CP-10704-1.pdf
│   │       │   ├── CP-10705-0.pdf
│   │       │   ├── CP-10705-1.pdf
│   │       │   ├── CP-10706-0.pdf
│   │       │   ├── CP-10706-1.pdf
│   │       │   ├── CP-10707-0.pdf
│   │       │   ├── CP-10707-1.pdf
│   │       │   ├── CP-10708-0.pdf
│   │       │   ├── CP-10708-1.pdf
│   │       │   ├── CP-10709-0.pdf
│   │       │   ├── CP-10709-1.pdf
│   │       │   ├── CP-10710-0.pdf
│   │       │   ├── CP-10710-1.pdf
│   │       │   ├── CP-DEMO-001-01_blood_test.pdf
│   │       │   ├── CP-DEMO-001-02_liver_kidney_panel.pdf
│   │       │   ├── CP-DEMO-001-03_chest_xray.pdf
│   │       │   ├── CP-DEMO-001-04_consultation_prescription.pdf
│   │       │   └── CP-DEMO-001-05_discharge_summary.pdf
│   │       ├── generate.ts
│   │       └── ground-truth.json
│   ├── scripts/
│   │   └── verify-upstash.mjs
│   ├── src/
│   │   ├── config/
│   │   │   └── env.ts
│   │   ├── controllers/
│   │   │   ├── analytics.ts
│   │   │   ├── auth.ts
│   │   │   ├── chat.ts
│   │   │   ├── documents.ts
│   │   │   ├── jobs.ts
│   │   │   ├── patients.ts
│   │   │   ├── referrals.ts
│   │   │   └── reviews.ts
│   │   ├── middleware/
│   │   │   └── auth.ts
│   │   ├── modules/
│   │   │   ├── openapi.ts
│   │   │   └── samples.ts
│   │   ├── queues/
│   │   │   └── jobs.ts
│   │   ├── repositories/
│   │   │   ├── db.ts
│   │   │   └── workspace.ts
│   │   ├── routes/
│   │   │   └── api.ts
│   │   ├── services/
│   │   │   ├── auth.ts
│   │   │   ├── cache.ts
│   │   │   ├── extraction.ts
│   │   │   ├── fhir.ts
│   │   │   ├── gemini.ts
│   │   │   ├── ingestion.ts
│   │   │   ├── pipeline.ts
│   │   │   ├── retrieval.ts
│   │   │   └── storage.ts
│   │   ├── types/
│   │   │   └── index.ts
│   │   ├── utils/
│   │   │   └── http.ts
│   │   ├── validators/
│   │   │   ├── clinical.ts
│   │   │   ├── files.ts
│   │   │   └── labTables.ts
│   │   ├── workers/
│   │   │   └── pages.mjs
│   │   ├── app.ts
│   │   ├── demo.ts
│   │   ├── migrate.ts
│   │   ├── seed.ts
│   │   └── server.ts
│   ├── tests/
│   │   ├── benchmark.ts
│   │   ├── demo-integration.ts
│   │   ├── demo.test.ts
│   │   ├── extraction.test.ts
│   │   ├── flows.test.ts
│   │   ├── gemini.test.ts
│   │   ├── helpers.ts
│   │   └── queue-integration.ts
│   ├── .env.example
│   ├── package-lock.json
│   ├── package.json
│   └── tsconfig.json
├── docs/
│   ├── api.md
│   ├── architecture.md
│   ├── architecture.svg
│   ├── benchmark-baseline.json
│   ├── benchmark.json
│   ├── deployment.md
│   ├── evaluation.md
│   ├── k6.json
│   ├── openapi.json
│   └── project-tree.md
├── frontend/
│   ├── public/
│   │   └── mark.svg
│   ├── src/
│   │   ├── components/
│   │   │   ├── ui/
│   │   │   │   └── button.tsx
│   │   │   ├── Common.tsx
│   │   │   └── Viewer.tsx
│   │   ├── contexts/
│   │   │   └── session.tsx
│   │   ├── hooks/
│   │   │   └── data.ts
│   │   ├── layouts/
│   │   │   ├── navigation.ts
│   │   │   └── Shell.tsx
│   │   ├── pages/
│   │   │   ├── Assistant.tsx
│   │   │   ├── Documents.tsx
│   │   │   ├── Operations.tsx
│   │   │   ├── Overview.tsx
│   │   │   ├── Patients.tsx
│   │   │   ├── Referrals.tsx
│   │   │   ├── Review.tsx
│   │   │   └── SignIn.tsx
│   │   ├── services/
│   │   │   └── api.ts
│   │   ├── types/
│   │   │   └── index.ts
│   │   ├── utils/
│   │   │   └── format.ts
│   │   ├── main.tsx
│   │   ├── styles.css
│   │   └── workspace.test.tsx
│   ├── .env.example
│   ├── components.json
│   ├── index.html
│   ├── package-lock.json
│   ├── package.json
│   ├── tsconfig.json
│   ├── vercel.json
│   └── vite.config.ts
├── scripts/
│   └── demo.mjs
├── tests/
│   └── load-tests/
│       └── workspace.js
├── .gitattributes
├── .gitignore
├── docker-compose.yml
├── package-lock.json
├── package.json
├── README.md
└── render.yaml
```
