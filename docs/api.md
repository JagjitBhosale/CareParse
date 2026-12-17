# CareParse API

Base path `/api` on the Node service. [OpenAPI 3.0](openapi.json) lists 44 operations, including the probes. The server generates the spec from the Express route tree at `/openapi.json` and serves read-only Swagger at `/docs/`.

## Request conventions

- Send `X-CareParse: 1` on every write, including login. Use `Content-Type: application/json` for JSON requests. Allow the HTTP library to create the multipart boundary for uploads.
- Send `Authorization: Bearer <token>` after authentication. Include cookies for refresh, logout and organization switching. Browsers must match `FRONTEND_URL`. In production, cookie-bearing writes require a matching Origin header.
- Success returns the requested resource or an empty 204. Errors return `error` and normally `requestId`. A matching `X-Request-Id` header supports log lookup. Treat 401 as a session issue, 403 as denied, 404 as unavailable, 409 as a state conflict, 413 as an upload limit, 415 as an invalid file, 422 as an export validation error and 429 as a rate limit.
- Paginated resources return `{items, page, limit, total}`. Pages start at 1. Default limit is 12, maximum 100. IDs are UUIDs. Calendar dates use YYYY-MM-DD.
- Authentication is limited to 40 requests per minute per IP. Protected workspace routes use 240 requests per minute per member and organization. The frontend polls changing data every ten seconds while active.

## Sessions and organizations

| Endpoint | Permission and input |
| --- | --- |
| GET /auth/options | Public. Returns `demo`, `aiAvailable` and the file size `limit` in MiB |
| POST /auth/register | Public. Send name, organization, email and password. Creates an administrator. Use at least 12 characters and at most 72 UTF-8 bytes for new passwords |
| POST /auth/login | Public. Send email and password |
| POST /auth/demo | Public when enabled. Optional role ADMIN, REVIEWER or STAFF. Returns 404 if disabled or 503 if the demo account is unavailable |
| POST /auth/refresh | Requires refresh cookie. Returns a new access token and rotated cookie |
| POST /auth/logout | Revokes the refresh family, clears the cookie and returns 204 |
| GET /auth/me | Current membership and list of authorized organizations |
| POST /auth/switch | Send orgId. Server checks an existing membership before issuing a session |
| GET /users | Members. Email addresses are visible to administrators |
| POST /users | Admin. Send name, email, password and role for a new member |
| PATCH /users/{id} | Admin. Send role. Revokes that member's sessions. Self and demo role changes are disabled |

For example, run this against a seeded local API in PowerShell. The token stays in the local variable.

```powershell
$api = 'http://127.0.0.1:3000/api'
$guard = @{ 'X-CareParse' = '1' }
$session = Invoke-RestMethod -Method Post -Uri "$api/auth/demo" -Headers $guard -ContentType 'application/json' -Body '{}' -SessionVariable cookies
$guard['Authorization'] = 'Bearer ' + $session.token
$people = Invoke-RestMethod -Uri "$api/patients?q=CP-10701" -Headers $guard
$body = @{ patientId = $people.items[0].id; question = 'What medications are documented?' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$api/chat/query" -Headers $guard -ContentType 'application/json' -Body $body
Invoke-RestMethod -Method Post -Uri "$api/auth/logout" -Headers $guard -WebSession $cookies
```

## Patients and intake

All active members may read their organization's records, manage patient registration, upload synthetic files and retrieve source passages. Review actions require REVIEWER or ADMIN. Deletion and manual job retry require ADMIN.

| Endpoint | Behavior |
| --- | --- |
| GET /patients | Search q across name and MRN. Filter type by gender |
| POST /patients | Send first_name, last_name, dob, gender, contact and mrn. Gender accepts female, male, other or unknown |
| GET /patients/{id} | Demographics, related files, findings with verification state, referrals and timeline |
| PATCH /patients/{id} | Partial demographic update. MRN uniqueness is per organization |
| GET /patients/{id}/fhir | Reviewer. Download an approved R4 JSON collection. Returns 409 when no record is approved |
| GET /documents | Filter by q, patientId, type and processing or review status |
| POST /documents/upload | Send multipart `file`, `patientId` and `synthetic=true`. The default `mode=auto` combines local and AI results when available. `mode=demo` requests local processing only. One file per request. New jobs return 202. Duplicates return 200 |
| GET /documents/{id} | File metadata, current job and associated record ID |
| GET /documents/{id}/preview | Private bucket returns url and expiresIn. Development fallback returns binary PDF or image |
| GET /documents/{id}/extraction | Original structured result, current findings, page text, review history, lab preview and patient name mismatch warning |
| DELETE /documents/{id} | Admin. Remove file metadata, derived records, associated job and conversations citing that source. Queue private object deletion |

An accepted upload returns `{documentId, jobId, duplicate: false}`. An identical request with the same patient and version returns the existing IDs with `duplicate: true`. The UI sends one request per file and shows upload and processing separately.

## Clinical review

| Endpoint | Reviewer or administrator action |
| --- | --- |
| PATCH /findings/{id} | Send value and optional note to edit and return to PENDING, or action REJECTED and optional note |
| POST /findings/{id}/verify | A note is required for an unsupported quote |
| POST /records/{id}/verify-all | Reviewer or admin. Send `pendingVersion` from the extraction response and a `note` if any pending quote is unsupported. Returns the verified count. A changed pending set or locked record returns 409. Approval stays separate. |
| POST /records/{id}/findings | Send category, value, positive page, quote and optional note. The source page must exist |
| POST /records/{id}/notes | Send a nonempty note |
| POST /records/{id}/approve | Optional note. All findings must be decided and at least one verified. The approved record becomes immutable |

The [extraction schema](../backend/src/validators/clinical.ts) defines the finding categories. The original result holds source document IDs, quotes and one-based page references. Edits change the current value and append reviewer history. New results include `record.original.processing.method` with `combined`, `local` or `fallback`. Combined records keep each original result in `sources`. A `labPreview` on a legacy record is read-only until a reviewer adds a finding.

## Referrals and retrieval

| Endpoint | Behavior |
| --- | --- |
| GET /referrals | Paged list with q, patientId, status and valid transition map |
| POST /referrals | Reviewer. Send patientId, referrer, specialty, date, reviewer UUID or null, notes, missing and documents array |
| GET /referrals/{id} | Assignment, missing information, attached sources, transitions and history |
| PATCH /referrals/{id} | Reviewer. Update reviewer, notes and missing together |
| PATCH /referrals/{id}/status | Reviewer. Send status. Invalid moves return 409 |
| POST /chat/query | Send patientId, question of 3–500 characters and optional conversationId. Returns answer, citations and conversationId |
| GET /chat/conversations | Requires patientId. Returns up to 100 of the current user's conversations |
| GET /chat/conversations/{id} | Current user's conversation and messages, scoped by organization |

Each citation contains a retrieved chunk ID, document ID, page, file name, excerpt, processing mode and record review state as of the query. A revision conflict during retrieval returns 409. Repeat the query against current sources. The assistant cannot change a referral.

## Monitoring

| Endpoint | Scope |
| --- | --- |
| GET /jobs | Member. Paged by q and status |
| GET /jobs/{id} | Member. Stage, progress, history, attempts and elapsed time |
| POST /jobs/{id}/retry | Admin. Failed jobs only. Increments generation and returns 202 |
| GET /dashboard/stats | Organization counts, recent records, tasks, charts and processing metrics |
| GET /admin/metrics | Admin. Queue activity, timing, counts, cache and AI usage |
| GET /audit-logs | Admin. Paged log with q matching actor or action |
| GET /health | Public. No /api prefix. Liveness |
| GET /ready | Public. No /api prefix. Returns 503 when the database, Redis or worker is unavailable |
