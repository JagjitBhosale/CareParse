# CareParse

[![Build and integration tests](https://github.com/JagjitBhosale/CareParse/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JagjitBhosale/CareParse/actions/workflows/ci.yml)
[Quick start](#quick-start) · [Walkthrough](#try-the-workflow) · [Architecture](docs/architecture.md) · [API](docs/api.md) · [Deployment](docs/deployment.md) · [Tests](docs/evaluation.md)

CareParse turns PDFs and scans into **reviewable findings linked to source pages**. A team can register a patient, check an extracted value against the original report, track a referral and export approved findings in a FHIR R4 bundle.

> **Use synthetic data only.** This is a training project. Never upload real patient records. CareParse does not diagnose, recommend treatment or decide whether to accept a referral.

[![CareParse hosted architecture showing the React client, Node.js API and worker, PostgreSQL, Redis, private storage and optional AI](docs/architecture.svg)](docs/architecture.md)

## Quick start

Use Node.js 24, npm and Git. A fresh clone runs locally without cloud credentials or Docker.

```sh
git clone https://github.com/JagjitBhosale/CareParse.git
cd CareParse
npm run demo
```

The command installs missing dependencies, migrates the embedded database, creates two training organizations and starts the API and frontend. Open **[CareParse](http://127.0.0.1:5173)** and select **Explore demo workspace**. Use `127.0.0.1` consistently so the browser origin matches the API configuration.

- **First visit** — Northstar Health starts with six fictional patients, 15 documents and 12 pending reviews. Open **Patients** and search for `CP-DEMO-001` to see Aarav Demo’s five reports.
- **Next visit** — Stop the running process with Ctrl+C. Use `npm run dev` to start it again. The server checks the demo accounts and preserves existing records.
- **Service checks** — [API readiness](http://127.0.0.1:3000/ready) · [Swagger UI](http://127.0.0.1:3000/docs/) · [OpenAPI JSON](docs/openapi.json)

<details>
<summary>Sign in as an administrator, reviewer or staff member</summary>

### Demo credentials

| Workspace | Administrator | Reviewer | Staff |
| --- | --- | --- | --- |
| Northstar Health | admin@north.example | reviewer@north.example | staff@north.example |
| Harbor Medical | admin@harbor.example | reviewer@harbor.example | staff@harbor.example |

All six training accounts use `SyntheticDemo!42`. These are public, shared accounts with fixed roles. Register a new organization to manage a private synthetic team. Keep public demo environments isolated from any real systems.

Staff can register patients and upload documents. Reviewers and administrators can verify findings, manage referrals and export approved records. Administrators also manage team roles, retry failed jobs and inspect audit logs.

</details>

When demo mode is enabled, the backend initializes missing training workspaces at startup. The first start can take longer while it processes the synthetic documents. See the [deployment guide](docs/deployment.md#migrate-safely) for hosted setup.

## Try the workflow

### 1. Choose or register a patient

In the shared demo, open **Patients** and search for `CP-10701`. In a new organization the list starts empty. Choose **Patients → New patient**, enter fictional details and a unique medical record number, then choose **Save patient**. Open the patient and choose **Upload** to carry the selection into Documents.

### 2. Upload a report

Select the patient, confirm the file contains synthetic data only and choose a PDF, PNG or JPEG. Try [the sample discharge summary](backend/database/seed/samples/CP-10701-0.pdf) for `CP-10701`. The [sample library](backend/database/seed/samples) includes the 20 generated PDFs with [expected fields](backend/database/seed/ground-truth.json) and five synthetic reports for `CP-DEMO-001`. Those five cover blood tests, liver and kidney tests, a chest X-ray report, a consultation and discharge. Each remains pending for review. The reports provide age only, so the registration uses `1980-01-01` as a demo placeholder. No date of birth is extracted from the files.

The server returns a job ID while the worker reads the file. Upload the same bytes for the same patient and processing version again to see duplicate detection. An existing job is reused.

### 3. Check the evidence

Open **Clinical Review** and select a pending document. Choose a finding to jump to its page. Check the patient, value, units and quote. Correct or reject individual findings and use **Add** to record missing evidence.

After checking the remaining findings against the source, choose **Verify all** and confirm the count. This verifies only pending findings in the open document. If any quote is unmatched, describe your manual check in the verification note. **Approve record** is a separate step that requires at least one verified finding and no pending findings. Approval locks the record.

### 4. Ask a question and follow the citation

In **AI Assistant**, select `CP-10701` and ask *What medications are documented?* Open the citation to compare the answer with page 2. For Aarav Demo (`CP-DEMO-001`), try *Are any allergies documented?* or *What is the haemoglobin level?* Search uses original passages, including material awaiting review. A matching quote alone cannot establish that a value is correct.

### 5. Track a referral or export a record

In **Referrals**, move a received referral to **Under review** and inspect the status history. Referral decisions remain human actions. Approving a document leaves the referral status unchanged.

In the patient profile, select **Export approved FHIR**. The collection includes registered demographics, approved document references and supported verified findings. See the [referral state diagram and export rules](docs/architecture.md#referral-decisions).

## How automatic extraction works

```mermaid
flowchart TD
    A[PDF or image] --> B[Read page text or run English OCR]
    B --> C[Extract labeled fields and lab rows locally]
    C --> D{AI enabled for this upload?}
    D -->|Yes| E[Extract structured findings from page text]
    D -->|No| F[Use local findings]
    E -->|Unavailable or invalid| F
    E -->|Success| G[Merge matching findings and preserve disagreements]
    G --> H[Check quotes against source pages]
    F --> H
    H --> I[Human review]
    I --> J[Approved record]
```

| Workspace | Processing |
| --- | --- |
| Shared demo | Local rules, table parsing and simulated search. No external model requests. |
| Registered workspace without a model key | Local extraction while demo processing is enabled. |
| Registered workspace with a model key | Automatic extraction sends synthetic page text to Google and merges the response with local results. The review shows **Local fallback** if extraction fails. |

For example, a local rule can return `Sample A 8 pg (reference 0-10)` while the model returns `Sample A 8 pg (0-10)` on the same page. CareParse shows one finding. A different result or conflicting reference range stays visible for review. Both original outputs are available in the JSON tab after a combined run.

The [processing sequence](docs/architecture.md#document-processing), [database diagram](docs/architecture.md#data-relationships) and [search flow](docs/architecture.md#patient-search) explain how the system stores and retrieves evidence.

## Local and hosted configurations

| Component | Fresh clone | Hosted configuration |
| --- | --- | --- |
| Frontend | React, TypeScript and Vite on port 5173 | Vercel, with `VITE_API_URL` ending in `/api` |
| Backend | Express on port 3000 | One Render service running the API and document worker |
| Records and search | Embedded PGlite with pgvector | PostgreSQL with pgvector through `DATABASE_URL` |
| Processing and cache | In-process runner and memory cache | PostgreSQL jobs and Upstash caching, or BullMQ with dedicated Redis |
| Original documents | Private files under `backend/data/localdb` | Private Supabase Storage bucket |
| AI | Optional | Server-only credentials for registered organizations |

**Storage and database connections are separate.** A Supabase bucket stores original files. Patient records, extracted findings and review history use PostgreSQL. An Upstash REST token alone cannot run the BullMQ worker.

Copy the [backend](backend/.env.example) and [frontend](frontend/.env.example) environment templates only when customizing the defaults. Keep secrets out of Git and frontend variables. The [deployment guide](docs/deployment.md) covers local Docker services, migrations, [Render](render.yaml), [Vercel](frontend/vercel.json), cookies and release checks.

## Development

Run commands from the repository root. Stop the development server before migrating or seeding an embedded database.

| Command | Purpose |
| --- | --- |
| `npm ci` then `npm run setup` | Install the three locked dependency sets |
| `npm run migrate` | Apply pending database migrations |
| `npm run seed` | Create the fictional organizations and documents |
| `npm run dev` | Start the API and web app |
| `npm run build` | Compile the server and build the web app |
| `npm test` | Run backend and frontend tests with simulated provider responses |
| `docker compose up -d --wait` | Start optional PostgreSQL and Redis services. See [local configuration](docs/deployment.md#local-options) for connection strings. |

[GitHub Actions](.github/workflows/ci.yml) runs build checks, automated tests and integration tests against PostgreSQL, pgvector and Redis. The [evaluation guide](docs/evaluation.md) documents the test fixtures, optional live checks, benchmark results and limitations.

## Repository guide

| Path | Contents |
| --- | --- |
| [frontend/src](frontend/src) | Pages, navigation, session state, upload controls and document viewer |
| [backend/src](backend/src) | Express routes, extraction, worker, retrieval, referrals and FHIR export |
| [backend/database](backend/database) | Migration, export schema, synthetic sample PDFs and expected results |
| [backend/tests](backend/tests) · [tests/load-tests](tests/load-tests) | Service tests, integration checks, benchmarks and k6 workload |
| [docs](docs) | [Full tree](docs/project-tree.md), [architecture](docs/architecture.md), [API](docs/api.md), [deployment](docs/deployment.md) and [evaluation](docs/evaluation.md) |

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| No patients appear | Register a fictional patient in the current organization or use the seeded demo. |
| **Choose files** is disabled | Select a patient and confirm synthetic data. Check [upload settings](http://127.0.0.1:3000/api/auth/options) if the control stays disabled. |
| A review has no findings | Check **Source text** for readable content. Older pending reports may show a local lab preview. Select a row to inspect its source before adding it. |
| A report name differs from the selected patient | Check the file association before verifying. Extraction never changes the registered identity. |
| The server says the database is open | Stop the other local API, seed or migration process. Start one instance with `npm run dev`. |

**Limits.** Default uploads are limited to 12 MiB, 30 PDF pages, 20 megapixels per uploaded image and 160,000 extracted characters. Local tables need recognizable headings and include up to 100 rows. English OCR and model output can miss information. FHIR validation covers selected R4 structures. Clinical validity, terminology and EHR interoperability require separate evaluation.
