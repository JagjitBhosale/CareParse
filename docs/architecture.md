# CareParse architecture

[Back to the README](../README.md) · [API](api.md) · [Deployment](deployment.md)

![Hosted services and processing stages](architecture.svg)

## Overview

One Express process serves the API and runs background work. The browser holds a short-lived access token in memory. Each request reloads membership and checks that its session family is active. Organization-scoped composite foreign keys reject mismatched patient, document and reviewer links. Authentication sessions rotate in a database transaction. Reusing an old refresh token revokes that session family.

Uploads require a synthetic-data confirmation, MIME checks and a patient membership check. An organization, patient, SHA-256 and processing-version constraint resolves races. The transaction writes both the document and job. The worker recovers missed deliveries from PostgreSQL. Storage keys use generated IDs. Signed links expire after 60 seconds.

The worker claims a queued PostgreSQL row atomically. It uses direct delivery with Upstash and BullMQ on dedicated Redis by default. Job IDs combine the database job UUID and generation. A periodic scan reconciles missed deliveries and a startup pass reclaims interrupted jobs. Both delivery modes enforce concurrency and job start limits. PDF reading and local English OCR run in a worker thread. Local extraction reads labeled fields and lab tables. With a configured key, registered workspaces also send synthetic page text for structured extraction. The worker merges equivalent findings by category and page. It preserves conflicting single values for review and saves both source outputs. If AI extraction fails, local findings remain available. If embedding fails, the worker recomputes all vectors for that document locally. Validation, page storage, evidence flags and 768-dimensional vectors commit together.

Each original structured response is immutable. Reviewers can amend individual values, reject or verify findings, add manual evidence and leave notes. Approval locks the record. Unsupported quotes require a note before verification. An approved record is distinct from the original source, whose text remains unverified.

Retrieval runs PostgreSQL English full-text ranking and cosine search on the authorized patient. Reciprocal rank fusion uses k=60. The cache stores result IDs, never raw chunks. A bounded in-memory cache takes over during Redis outages. Keys include organization, principal, permissions, patient, revision and model. Mutations bump the organization revision inside their transaction. Citations must resolve to actual context IDs. Demo answers quote passages. Shared demo accounts never call the external model. New uploads use automatic extraction by default.

Referrals require human transitions. Approval and decline only follow review. A FHIR collection contains patient registration data and verified findings from approved records. The R4 JSON definitions are derived from the [HL7 FHIR R4 schemas](https://hl7.org/fhir/R4/fhir.schema.json.zip) (CC0). The generic nested ResourceList is replaced by separate validation of each supported entry. This checks structural requirements, not terminology, profiles or clinical validity.

## Data relationships

```mermaid
erDiagram
    organizations ||--o{ organization_memberships : grants
    users ||--o{ organization_memberships : joins
    organization_memberships ||--o{ refresh_tokens : holds
    organizations ||--o{ patients : registers
    patients ||--o{ documents : owns
    documents ||--|| processing_jobs : tracks
    documents ||--o{ document_pages : contains
    document_pages ||--o{ document_chunks : indexes
    documents ||--o| clinical_records : produces
    clinical_records ||--o{ clinical_findings : contains
    clinical_records ||--o{ clinical_reviews : records
    patients ||--o{ referrals : receives
    referrals ||--o{ referral_documents : links
    documents ||--o{ referral_documents : supports
    referrals ||--o{ referral_status_history : records
    patients ||--o{ conversations : scopes
    conversations ||--o{ messages : contains
    organizations ||--o{ audit_logs : logs
    organizations ||--o{ api_usage_metrics : measures
    organizations ||--o{ deletion_queue : schedules
```

The [migration](../backend/database/migrations/001_core.sql) defines the keys and indexes. Identity fields from a document never merge or rename patients automatically.

## Document processing

```mermaid
sequenceDiagram
    participant U as User
    participant A as Express
    participant P as PostgreSQL
    participant S as Storage
    participant Q as Job delivery (direct or BullMQ)
    participant W as In-process worker
    U->>A: File, patient and synthetic confirmation
    A->>P: Check membership, patient and content hash
    alt Existing document version
        A-->>U: 200 existing document and job
    else New upload
        A->>S: Store original under generated key
        A->>P: Commit document, job and audit event
        A->>Q: Request job delivery
        A-->>U: 202 document and job identifiers
        Q->>W: Deliver job
        W->>P: Claim matching queued generation
        W->>S: Download and verify checksum
        W->>W: Read pages, OCR, combine findings, validate and index
        W->>P: Commit findings, chunks and review state
        U->>A: Review source and decide each finding
        A->>P: Lock approved record and mark job complete
    end
```

The unique key combines organization, patient, SHA-256 and processing version. Concurrent callers share the winning row. Each retry claims a matching generation, and a transaction commits all derived data. A startup scan reclaims interrupted jobs. Every 20 seconds a reconciliation pass resubmits queued work and retries pending file deletions. Failed jobs remain visible to administrators.

## Patient search

```mermaid
flowchart TD
    A[Question and selected patient] --> B[Check session and organization membership]
    B --> C[Rank full-text matches]
    B --> D[Rank vectors from compatible models]
    C --> E[Reciprocal rank fusion]
    D --> E
    E --> F[Load up to eight authorized passages]
    F --> G{Eligible AI-assisted context?}
    G -->|Yes| H[Generate answer from eligible passages]
    H --> I{Citation IDs belong to supplied passages?}
    I -->|Yes| J[Answer with page links]
    I -->|No| K[Insufficient evidence]
    G -->|No| L[Find relevant local excerpts]
    H -->|Unavailable or empty response| L
    L -->|Matched| J
    L -->|No match| K
```

The [retrieval service](../backend/src/services/retrieval.ts) expands common spellings and abbreviations and scores each candidate by summing `1 / (k + rank)` across result lists. The default `k` is 60. Hybrid search reserves space for the top three text matches. It looks up selected passage IDs again under the same patient and organization before generating a response. The [local matcher](../backend/src/services/localEvidence.ts) uses page layout to identify sentences and table rows, then checks that the excerpts occur in the retrieved passages. A citation contains a page, excerpt, document ID and review status at query time.

## Referral decisions

```mermaid
stateDiagram-v2
    [*] --> RECEIVED
    RECEIVED --> PROCESSING
    RECEIVED --> UNDER_REVIEW
    PROCESSING --> UNDER_REVIEW
    PROCESSING --> INFORMATION_REQUIRED
    UNDER_REVIEW --> INFORMATION_REQUIRED
    INFORMATION_REQUIRED --> UNDER_REVIEW
    UNDER_REVIEW --> APPROVED
    UNDER_REVIEW --> DECLINED
    APPROVED --> COMPLETED
    DECLINED --> [*]
    COMPLETED --> [*]
```

The [referral controller](../backend/src/controllers/referrals.ts) permits only the transitions above. Reviewers and administrators can link documents from the selected patient, assign an eligible reviewer and request missing information. The server locks the row and validates each transition before updating the history and audit log. Extracted missing fields are suggestions for review.

The [record approval endpoint](../backend/src/controllers/reviews.ts) independently requires zero pending findings and at least one verified finding. Approval locks edits and completes the processing job. The [FHIR exporter](../backend/src/services/fhir.ts) uses patient registration data, approved document references and the verified diagnoses, medications, allergies and lab results from approved records. It emits a collection bundle. It does not submit data to an external medical system.

## Code map

| Start here | What to follow |
| --- | --- |
| [Upload panel](../frontend/src/pages/Documents.tsx) → [Ingestion](../backend/src/services/ingestion.ts) | Patient selection, confirmation, duplicate checks and private storage |
| [Job delivery](../backend/src/queues/jobs.ts) → [Processing](../backend/src/services/pipeline.ts) | Queue recovery, file checksum, classification, validation and indexing |
| [Page reader](../backend/src/workers/pages.mjs) → [Table parser](../backend/src/validators/labTables.ts) | PDF text, OCR, table headers, page boundaries, results and units |
| [Merge rules](../backend/src/services/extraction.ts) → [Evidence checks](../backend/src/validators/clinical.ts) | Duplicate handling, source quotes and conflicts |
| [Review screen](../frontend/src/pages/Review.tsx) → [Reviewer actions](../backend/src/controllers/reviews.ts) | Page jumps, corrections, verification, notes and locks |

### Example of a combined finding

A local result and an AI result on the same source page can describe the same table row with slightly different formatting. The merged result below appears once. The original values from both sources remain available under `record.original.sources`.

```json
{
  "category": "laboratoryResults",
  "value": "Sample A 8 pg (reference 0-10)",
  "sourcePage": 1,
  "sourceText": "Sample A | 8 | pg | 0-10",
  "evidence": "MATCHED",
  "verificationStatus": "PENDING"
}
```

The UI displays **Local fallback** if the external extraction request fails. A failed embedding request causes the worker to calculate local vectors for the whole document so it never mixes embedding methods within one document. Opening a legacy review may recover lab rows from saved page text. A reviewer can add a missing finding without modifying the immutable extraction or sending the old pages to the model.

## Runtime boundaries

| Layer | Responsibility |
| --- | --- |
| `app.ts` and `server.ts` | Construct the Express app, validate dependencies, migrate, start the queue, bind HTTP and coordinate shutdown |
| `routes` and `controllers` | Map HTTP requests to organization-scoped operations, validate inputs, select response status and enforce role restrictions |
| `services` | Manage sessions, files, intake, AI calls, processing, caching, retrieval and FHIR resources |
| `repositories` | Provide parameterized database execution, async transaction context, membership checks, audit events, cache revision and scoped record helpers |
| `queues` and `workers` | Reconcile deliveries and move PDF decoding and OCR to CPU threads |
| `modules` and `validators` | Generate API metadata and sample data, enforce file and clinical schemas |

The server accepts a readiness callback and attaches an enqueue function to the app. Integration tests can omit delivery after commit to reproduce a missed queue operation. The AI adapter accepts an injected SDK for tests. The preview endpoint always validates the current user's access before selecting a storage key.

## Delivery and failure handling

The durable job's normal path is `QUEUED → DOWNLOADING → EXTRACTING_TEXT → CLASSIFYING → EXTRACTING_CLINICAL_DATA → VALIDATING → GENERATING_EMBEDDINGS → REVIEW_REQUIRED`. Reviewer approval moves it to `COMPLETED`. Statistics count review-ready and approved records as successful processing. A job in `REVIEW_REQUIRED` no longer occupies a worker.

The job ID and generation identify one delivery. Atomic updates claim only queued rows. Each stage also checks the attempt number, so superseded attempts cannot commit clinical results. Attempts use exponential backoff. Failure after the configured limit leaves a sanitized reason and stage history in PostgreSQL. An administrator can requeue it with a fresh generation. AI calls also have bounded retries for rate limits and transient service failures. The queue limits job starts rather than per-document token consumption.

On startup recovery runs before the optional BullMQ consumer begins. While running, the periodic pass checks queued jobs and reclaims stages older than the timeout plus 30 seconds. On SIGTERM or SIGINT the server stops accepting HTTP connections, drains workers and closes Redis and database connections. A forced termination may repeat an external model call. Database uniqueness and transactions protect persistent derived records from duplication. Keep one active service instance because startup assumes ownership of interrupted tasks.

Storage and the database have separate commits. If insertion loses a duplicate race, the application attempts to remove the extra private object. Deleting a document queues file removal inside the database transaction and removes conversations that cite the deleted source. The reconciliation pass retries pending removals. A crash between storage upload and database commit can still leave an unreferenced private object. Periodic storage inventory is advisable for longer deployments.

## Access and cache policy

| Data | Cache lifetime | Scope and contents |
| --- | ---: | --- |
| Duplicate hint | 1 hour | Tenant, patient, hash and processing version. The document ID is rechecked against PostgreSQL |
| Query vector | 15 minutes | Tenant, patient, principal, role, revision, model and hashed query |
| Search results | 3 minutes | Same scope plus retrieval mode. Chunk IDs are reloaded with tenant and patient predicates |
| Dashboard totals and series | 20 seconds | Tenant, role and revision. Recent tasks, patients and events are read separately |
| Last processing progress | 90 seconds | Tenant and job ID. The database remains authoritative |
| Rate limiting | 60 seconds | Per-process counters by IP for authentication and by organization plus user ID for workspace traffic |

Organization revisions invalidate cached results after uploads, review actions, deletions and role changes. Each authenticated request checks the active session family in PostgreSQL. Role changes revoke the affected member's sessions. The API uses scoped SQL predicates and composite keys. It does not rely on client filters or database row-level security.

## Evidence and limitations

A direct PDF text layer takes precedence. Textless pages and raster uploads use Tesseract with bundled English data. Source evidence matching normalizes Unicode, whitespace and case. A quote can match while the proposed value is still wrong. Reviewer corrections retain previous values, the quote and a history entry. A human can add a missing fact only against an existing page. The FHIR exporter reads registered demographics and verified facts from approved records. It uses text for unsupported terminology, emits metadata-only document references and never includes a signed storage credential.

The assistant retrieves from original source passages. A citation's approval label reflects record status at query time. A later review does not rewrite historical conversations. Queries on mixed patient records send only AI-assisted passages to the model. Simulation uses deterministic matches and cannot synthesize arbitrary narratives. Restricted prompts, model JSON schemas, normalized evidence checks and citation ID validation reduce errors. They cannot prove entailment or guarantee resistance to all malicious document content. All workflows must remain synthetic.
