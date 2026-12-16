# Verification and performance

The performance measurements below were taken on 15 December 2026 on a Windows laptop with an Intel Core i5-12500H and Node.js 24.19.0. The runs used synthetic fixtures. Live provider latency, model accuracy, hosted costs and browser appearance remain unmeasured.

## Repeatable checks

The 16 December checks cover automatic extraction and review in addition to the earlier benchmark. A live test using a two-row synthetic lab PDF produced two merged lab findings, each with a matching source quote. This checks one example and does not estimate accuracy.

From the root after dependency installation, run `npm run build`, `npm test` and `docker compose config --quiet`. The production build compiles the Express application and type-checks the frontend before creating the Vite bundle.

| Check | Local result |
| --- | --- |
| Backend build and frontend production build | Passed |
| Backend tests | 14 passed. The optional live integration passed separately on fictional input |
| React Testing Library with jsdom | 9 passed |
| PostgreSQL with pgvector and Redis | Migration, repeat seed and both integration scripts passed |
| Root demo launch | Migration, seed, API and Vite started. Health, readiness, login, dashboard, cited query and logout passed |
| k6 mixed workload | 56 of 56 logical operations passed |
| Browser visual checks | No browser session or screenshots in this run |

Backend tests exercise demo setup on an empty database, preservation of existing data across restarts, refresh rotation, token replay, request guard, role changes, tenant isolation, file signatures, concurrent duplicates, job claims, invalid structured output, source evidence, review locks, ranking, cache invalidation, referral transitions, FHIR JSON schema checks and deletion. The mocked AI tests cover complementary findings, duplicate uploads, job replay, local fallback during an outage and exclusion of shared demo material from model calls. They also exercise rejected citation IDs, older empty records and patient name warnings.

Frontend checks exercise demo login, compact navigation and sign-out, patient selection and upload confirmation, grid view, rejection of HTML session responses, connection retries, automatic upload settings, legacy lab previews and staff referral permissions. These tests exercise component behavior without checking actual layout, canvas rendering or browser cookie policies.

### PostgreSQL and Redis integration

Use a disposable empty database, a dedicated Redis instance and a fresh private data directory. Set the connection variables as described in [Deployment](deployment.md). Stop other application processes on these test services. Run from `backend` with `DEMO_MODE=true` and no external provider keys.

```sh
npm run db:migrate
node --import tsx tests/queue-integration.ts
npm run db:seed
node --import tsx tests/demo-integration.ts
```

The first integration script deliberately omits enqueue after an HTTP 202 to exercise reconciliation. It waits for the actual BullMQ worker to produce a reviewable record. The second checks the seeded organization, access denial in a different organization, approved export, page citations, metrics and readiness. Repeated seeding keeps six patients, 15 documents and 12 pending records in Northstar and five patients, ten documents and seven pending records in Harbor. The demo test checks the 17 lab rows and source quotes in the five additional reports. These tests write data. Avoid aiming them at a shared demo that has already been edited.

### Optional live AI test

With a valid server key available to the backend, run the following in PowerShell. This sends a fictional text fixture to the provider and can incur charges. The normal test command uses mocks.

```powershell
$env:RUN_GEMINI_TEST = '1'
try { npm --prefix backend test -- gemini.test.ts } finally { Remove-Item Env:RUN_GEMINI_TEST }
```

## Isolated benchmark

Run `npm --prefix backend run benchmark`. This replaces [benchmark.json](benchmark.json) with fresh measurements. It uses a fresh embedded PostgreSQL instance, pgvector, in-memory storage and cache, local OCR, the labeled field extractor and deterministic token-hash vectors. It uses no network provider. Supertest measurements include Express handlers. Search timings call the retrieval service directly.

| Operation | Runs | p50 ms | p95 ms |
| --- | ---: | ---: | ---: |
| Dashboard API | 30 | 10.67 | 18.53 |
| Patient list API | 30 | 6.38 | 9.93 |
| Hybrid retrieval with cache bypass | 30 | 3.53 | 4.84 |
| Repeated hybrid retrieval with warm cache | 30 | 2.97 | 4.22 |
| Chat API | 15 | 11.96 | 18.12 |

| Concurrent tasks | PDFs | Processing time | Documents per second | Mean wait |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 20 | 5.89 s | 3.40 | 3.01 s |
| 2 | 20 | 2.76 s | 7.24 | 1.36 s |

The benchmark stages both batches before processing. It measures the processor directly, bypassing BullMQ rate limits. Wait is measured from job creation to claim and includes time staging the remaining batch. One task was tested first, so warm-up effects may favor the second run. The mixed cache hit ratio was 54.01%. Gemini calls were zero.

### Quality measurements

- Exact extraction matched 146 of 146 expected fields with 146 predictions, giving 100% precision and recall on this fixture set. A match needs the same page, field category and normalized value.
- Retrieval Recall@3 was 20/20 for keyword, 20/20 for token-hash vector and 20/20 for hybrid search. A hit requires the target document and page in the first three results. Each patient has only two documents.
- Citation accuracy evaluates whether a cited page includes the requested field label in the answer key. The [initial run](benchmark-baseline.json) scored 24/35. Matching label lines instead of loose occurrences in headings improved the rerun to 24/24 on the same questions. This is a page-support check and does not assess full textual entailment.
- The fixture generator, simulated extractor and evaluator share a constrained vocabulary. These scores are regression checks on training examples. They cannot establish model accuracy or rank the search methods on independent data.

## Concurrent HTTP workload

Run `k6 run tests/load-tests/workspace.js` against an isolated, running, seeded local API at the default port. Set `BASE_URL` to select another authorized test environment. The script uploads one fixture repeatedly and creates synthetic conversation history. Keep any raw k6 export private because setup data can contain the test session. The [recorded metrics](k6.json) omit setup credentials.

The local k6 2.4.0 run used a compiled Express service, PostgreSQL 16 with pgvector, Redis 7, BullMQ and simulated extraction. Three scenarios each had four virtual users available. The workload was a short concurrency check, with all 56 logical operations completed in about two seconds.

| Observation | Result |
| --- | --- |
| Dashboard requests | 28 succeeded |
| Concurrent uploads of identical bytes | 1 accepted, 7 duplicate responses, 1 reviewable record in the database |
| Search requests | 20 completed. Four initial 409 revision conflicts were retried |
| Final responses for 56 operations | p50 62.83 ms, p95 182.78 ms |
| All 62 HTTP requests including setup and retries | p50 67.32 ms, p95 195.04 ms |

The script counts 409 as an expected temporary search response, then requires a successful final response. Final-response latency excludes earlier attempts and retry delay. A longer soak test and hosted workload are still needed before estimating capacity.
