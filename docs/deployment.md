# Run and deploy CareParse

Deploy a static Vite frontend and **one Node.js web service**. The API and document worker start together. Rate limits use per-process counters and reset on restart. Keep one instance running. Use an isolated synthetic-only database, storage project and Redis instance for each environment. No external provider credentials are included.

## Local options

Install Node.js 24 and npm. From the root, `npm run demo` installs missing dependencies, applies migrations, seeds the two demo organizations and starts both development commands. The frontend listens at http://127.0.0.1:5173. The API listens at http://127.0.0.1:3000. Prefer that exact hostname. A mismatched Origin header will be rejected.

For manual installation or a fresh lockfile install use the following commands.

```sh
npm ci
npm run setup
npm run migrate
npm run seed
npm run dev
```

With no connection strings, the server uses PGlite with pgvector, a private local directory and a development runner. Use one process per local database. On Windows a named pipe prevents a second instance from opening the same data directory. Stop the running API before a manual migration or seed. Development secrets default to random values, so restarting the app requires signing in again. The seed skips existing sample documents and referrals. It does not reset every edit to a shared demo.

To use local PostgreSQL and Redis instead, stop the backend, copy `backend/.env.example` to `backend/.env` and run `docker compose up -d --wait` from the root. Set these development-only values, then migrate, seed and run the app again.

```dotenv
DATABASE_URL=postgresql://careparse:local-development@127.0.0.1:5432/careparse
REDIS_URL=redis://127.0.0.1:6379
DATA_DIR=./data/compose
```

Compose binds the two services to loopback and retains their volumes on `docker compose down`. It does not run a second application server. For a production-build preview, run `npm run build`, set `FRONTEND_URL=http://127.0.0.1:4173` in development, then run `npm start` and `npm --prefix frontend run preview -- --host 127.0.0.1` in separate terminals. Restore port 5173 when switching back to Vite dev.

## Environment reference

Use [backend/.env.example](../backend/.env.example) and [frontend/.env.example](../frontend/.env.example) as templates. Leave secret values out of source control. Never copy a backend credential into a Vite variable.

| Backend variable | Default or production value | Purpose |
| --- | --- | --- |
| NODE_ENV | development, production on Render | Production rejects missing managed services and insecure frontend origins |
| PORT | 3000 locally, supplied by Render | Listen on 0.0.0.0 in production |
| FRONTEND_URL | http://127.0.0.1:5173 | Exact browser origin with no trailing slash, path or wildcard. Use HTTPS on Render |
| DATABASE_URL | Neon PostgreSQL connection URI | Keep the provider TLS options. Use the direct endpoint for DDL |
| REDIS_URL | Upstash TLS URI such as `rediss://default:<token>@<database>.upstash.io:6379` | Use `rediss` for TLS. Cache failures fall back to bounded process memory |
| REDIS_MODE | `auto` | Upstash hosts use Redis only for caching and PostgreSQL for jobs. Other hosts use BullMQ. Set `cache` or `bullmq` to override |
| UPSTASH_REDIS_REST_URL | `https://<database>.upstash.io` | REST endpoint for the optional verification command |
| UPSTASH_REDIS_REST_TOKEN | Server-only REST token | Used only by `npm run upstash:check`. Keep it out of frontend variables |
| JWT_ACCESS_SECRET, JWT_REFRESH_SECRET | Two distinct random secrets, at least 32 characters each | Signing and refresh token digest keys. The blueprint generates both |
| SUPABASE_URL | HTTPS project URL | Backend project endpoint |
| SUPABASE_SECRET_KEY | Server-only `sb_secret_...` key | Access only the dedicated storage project. The older `SUPABASE_SERVICE_ROLE_KEY` remains a compatibility fallback |
| SUPABASE_PUBLISHABLE_KEY | `sb_publishable_...` key | Public Supabase configuration for future browser-safe integrations. Do not use it for storage administration |
| SUPABASE_JWKS_URL | Supabase Auth JWKS endpoint | Recorded for future Supabase JWT verification. CareParse's existing application JWT remains the active session mechanism |
| SUPABASE_STORAGE_BUCKET | careparse | Private bucket name. Public buckets fail startup |
| DEMO_MODE | true | Enables public training accounts and local simulation. Turning it off requires an AI key |
| GEMINI_API_KEY | Empty | Enables automatic AI extraction on new uploads in registered workspaces. Store only in backend secrets |
| GEMINI_GENERATION_MODEL | gemini-3.8-flash | Configurable structured-output model |
| GEMINI_EMBEDDING_MODEL | gemini-embedding-2 | Must accept 768 output dimensions |
| WORKER_CONCURRENCY | 2 | Maximum concurrent processing tasks, 1–16. Reduce to 1 for small hosts |
| MAX_FILE_SIZE_MB | 12 | Per-file MiB limit, maximum 30. Match the storage bucket limit |
| JOB_ATTEMPTS, JOB_TIMEOUT_MS | 3, 180000 | Maximum attempts and time budget per processing attempt |
| QUEUE_PER_MINUTE | 12 | Job start limit for both delivery modes. Individual documents may require multiple model calls |
| CHUNK_SIZE, CHUNK_OVERLAP | 1100, 160 | Character counts. Overlap must be smaller than size |
| RRF_K | 60 | Hybrid rank fusion constant |
| PROCESSING_VERSION | v1 | Change for incompatible extraction or indexing changes |
| TRUST_PROXY_HOPS | 0 locally, 1 in blueprint | Match the verified proxy path for IP rate limiting |
| DATA_DIR | ./data/localdb | Development-only database and private storage location |

The only frontend variable is `VITE_API_URL`. Set it to `/api` locally. In production use the full backend path, for example `https://api.example.org/api`. Values are included at build time. Rebuild Vercel after changing the variable.

## Prepare the managed services

1. In Neon, create an isolated database or branch and a role that can create the vector extension and tables. Use the dashboard's TLS connection string. The migration enables `vector` and builds GIN and HNSW indexes. The server pool allows up to eight connections.
2. Use the Upstash TLS endpoint with `REDIS_MODE=auto` to avoid worker polling on a metered plan. If the command quota is exhausted, the cache waits 15 minutes before retrying on demand. Sign-in and document processing continue. For BullMQ, provision a dedicated TCP/TLS endpoint with enough connections for the cache, producer and blocking consumer. A REST-only URL cannot serve the blocking worker. Configure `noeviction` and persistence where supported. The worker uses `maxRetriesPerRequest: null`. See [BullMQ connection guidance](https://docs.bullmq.io/guide/connections).
3. Create a [private Supabase Storage bucket](https://supabase.com/docs/guides/storage/buckets/fundamentals) named `careparse`. Permit PDF, PNG and JPEG. Keep anonymous reads disabled. Authorized previews receive a signed URL valid for 60 seconds. Never log or share those URLs.
4. Start with the AI key unset. For live experiments, use a restricted project with usage limits and verify model access in that account. Check [structured output](https://aistudio.google.com/docs/structured-output), [generation model](https://aistudio.google.com/docs/models/gemini-3.8-flash), [embedding settings](https://aistudio.google.com/docs/embeddings) and [provider terms](https://aistudio.google.com/docs/terms). Only use fictional training material. Changing vector dimensions requires a schema change and reindexing. Changing the embedding model requires reprocessing for semantic search under the new model.
5. Reserve a stable frontend origin and backend URL. Prefer HTTPS sibling subdomains on one site to improve cookie compatibility. Keep registration behind access control when enabling billed features. Any visitor who can register a workspace can otherwise consume configured AI quota.

## Migrate safely

Take a database snapshot and test the release on a branch. Keep the previous application version compatible during the change. From `backend` with the target environment securely configured, run the following before taking traffic.

```sh
npm ci --include=dev
npm run build
npm run db:migrate
```

The migration runner holds a transaction advisory lock on PostgreSQL. It checks the SHA-256 of previously applied files and applies each new ordered SQL file in the same transaction. A failure rolls back the transaction. Never edit an applied migration. Add a new numbered migration for forward fixes. Startup also runs this idempotent check before the worker starts. Use a direct database connection if the configured pooler does not support these operations.

For a **dedicated synthetic demo**, set `DEMO_MODE=true`. After migrations and the private storage check, the server prepares the two training workspaces before starting the worker. A fresh setup creates public demo accounts, 11 fictional patients, 25 documents and 10 referrals across both organizations. The Northstar demo adds the five `CP-DEMO-001` reports to existing seeded databases once. The first startup can take longer while the sample files are processed. Later startups check for missing accounts and preserve existing training records. The demo never uses external AI.

If **Explore demo workspace** reports that the demo is unavailable, check the Render startup logs for `Demo workspaces ready`. Verify the service can write to its database and private bucket, then restart it. For an explicit seed, run `npm run db:seed` from `backend` against the same database and storage environment. Running it against a local database has no effect on the deployed service. Keep registered data separate from these public accounts.

## Render

1. Connect the source repository and import [render.yaml](../render.yaml) with [Render Blueprints](https://render.com/docs/blueprint-spec), or create a single Node web service. Choose `backend` as root, Node 24 and one instance. The blueprint leaves service size and billing to the operator.
2. Set build command `npm ci && npm run build`, start command `npm start` and health check path `/ready`. Set `NPM_CONFIG_PRODUCTION=false` so TypeScript is installed during build. Keep `src/workers/pages.mjs` and `database/` in the service checkout.
3. Enter the private environment values above. Render supplies the port. Use independent stable signing secrets across restarts. To enable live AI, add `GEMINI_API_KEY` manually in the secret dashboard. Deploy only after preparing the target database and bucket.
4. Verify `/health`, `/ready` and `/docs/`. Readiness checks the database and worker state. It also checks Redis in BullMQ mode. The private bucket is checked at startup. Do not create an extra worker service or scale the application horizontally.

[Render free services](https://render.com/docs/free) can spin down after idle periods. Cold starts delay requests, the local filesystem is ephemeral and processing stops during sleep. A shutdown can interrupt a job. Startup reconciliation can resume only when the service runs again. OCR and PDF rendering can exceed small memory allowances. Reduce concurrency or choose a larger always-on instance for a sustained workload. There is no artificial keep-alive traffic.

## Vercel and browser sessions

1. Import the same repository with `frontend` as the root and Vite as the framework. Use `npm ci`, `npm run build` and output directory `dist`. [vercel.json](../frontend/vercel.json) rewrites SPA deep links to the entry point. See [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite).
2. Set `VITE_API_URL` to the public Render URL plus `/api`. Deploy, then set Render's `FRONTEND_URL` to that exact Vercel origin and restart the service if needed. Preview deployment origins need their own matched backend configuration.
3. Axios sends credentials. The production refresh cookie is host-only, HttpOnly, Secure, SameSite=None and scoped to `/api/auth`. The API rejects untrusted origins and requires a custom header for writes. Browsers that block third-party cookies can prevent refresh across unrelated Vercel and Render domains. Use same-site custom domains and verify a reload and refresh after ten minutes. Never move refresh credentials into localStorage.

### Check the connection after deployment

Open `https://<backend-host>/api/auth/options`. The response should be JSON containing `demo`, `aiAvailable` and `limit`. Set `VITE_API_URL=https://<backend-host>/api` in the Vercel project's Production environment, then redeploy the frontend. Set `FRONTEND_URL` on the backend to the exact HTTPS frontend origin with no trailing slash and restart the service. A static frontend alone cannot provide login or store records.

Vercel sends browser routes such as `/patients` to the React app. The fallback excludes `/api` and `/assets` so a missing endpoint cannot return the app page as a successful login. If the API is offline or misconfigured, sign-in stays disabled and **Retry connection** checks again.

## Release checks

Use a registered synthetic workspace and the sample files. Check sign-in, refresh, logout, duplicate upload, preview expiry, job completion and graceful restart during a job. Verify a second organization receives 404 for the first one's patient and that staff cannot approve records. Open a source citation, correct a finding, approve the record and download its export. Confirm public links cannot read bucket contents. Inspect request IDs, job attempts, cache hits and provider usage. Keep provider keys disabled on a public demo unless spending and access controls have been reviewed.

Check each deployed environment separately. Confirm the database connection independently of file storage. Configuring Supabase Storage alone leaves development records in PGlite. The production server requires a PostgreSQL connection string, Redis over TCP or TLS and a private bucket.
