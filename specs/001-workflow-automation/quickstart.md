# Quickstart & Validation Guide

This guide covers the existing FlowPilot AI baseline and the ordered A–D
roadmap. The repository contains the web app, API, worker, workflow builder,
approvals, execution history, Phase A registration/focus fixes, the Phase B
agent foundation, Phase C support dashboard, and Phase D team roles/invitations.
Phase B–D additive migrations are not applied, so hosted database/RLS behavior
is not verified.

## Prerequisites

- Node.js 24 LTS with Corepack enabled. The root `packageManager` field pins
  pnpm 12.24.0. Use the pnpm commands below.
- A Neon PostgreSQL database, an Upstash Redis database, and a Cloudinary
  account (Free plan or higher) for document and artifact storage.
- An OpenRouter API key and a model/provider configuration that supports strict
  structured output (the documented free default is
  `baidu/ernie-5.5-flash-preview:free`). Automated tests use a mock AI adapter;
  never put a real key in source control.

## Hosted Services

1. Copy the environment template:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Set `DATABASE_URL` to Neon’s direct connection URL using a least-privilege
   runtime role with `NOBYPASSRLS`. Set `MIGRATION_URL` to the direct URL for a
   separate migration role. Require TLS with `sslmode=require`; this Prisma
   setup uses the direct Neon host, not the `-pooler` host.
3. Set `REDIS_URL` to Upstash’s TLS Redis protocol URL (`rediss://`). BullMQ
   does not use the Upstash REST URL or REST token.
4. Configure Cloudinary: set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
   and `CLOUDINARY_API_SECRET` from your Cloudinary dashboard. Set
   `CLOUDINARY_SIGNED_URL_TTL_SECONDS` (default 300) for authenticated asset
   access. The upload request-body limit is `DOCUMENT_MAX_BYTES=4000000`
   because of the Vercel request-body limit. The checked-in shared schema,
   config, worker parser, and UI enforce 4,000,000 bytes. The API forwards raw file bytes to
   Cloudinary server-side; browsers do not upload directly.
5. Add the OpenRouter credentials, `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`
   (at least 32 characters each, distinct), and set `APP_ORIGIN` to the local
   web origin. Keep `COOKIE_SECURE=false` for local HTTP only; use `true` behind
   HTTPS in deployment (which enables `__Host-` cookie prefixes). Store real
   values only in `.env` or a secret manager.
   The current adapter requests strict structured output, `data_collection=deny`,
   and ZDR routing by default. Development-only exceptions are refused in
   production. The opt-in live test is not evidence that the configured free
   model works with production privacy settings; that compatibility is
   unverified. Do not change production privacy settings to make it work.
6. Install dependencies and generate Prisma Client. Apply migrations only to
   isolated non-production databases after reviewing their SQL. Any migration
   for the shared database requires the complete SQL to be shown and explicit
   approval before application. Then start the web app, API, and worker:

   ```text
   pnpm install --frozen-lockfile
   pnpm run db:generate
   pnpm run db:migrate:deploy
   pnpm run dev
   ```

7. Confirm the web health page and API health endpoint respond. The browser
   accesses Express through same-origin `/api/v1` routing; it does not connect
   directly to PostgreSQL, Redis, or object storage.

Production deployment remains the existing Vercel setup in `vercel.json`:
Next.js web service, Express API container using `Dockerfile.api`, and BullMQ
worker daemon using `Dockerfile.worker`. Keep both existing Dockerfiles and do
not add a new Docker setup. Inject provider credentials at runtime; never
commit or copy `.env` into deployment artifacts. For local builds:

```text
pnpm --filter @flowpilot/web run build
pnpm --filter @flowpilot/api run build
pnpm --filter @flowpilot/worker run build
pnpm --filter @flowpilot/web run start
pnpm --filter @flowpilot/api run start
pnpm --filter @flowpilot/worker run start
```

The API `/api/v1/readyz` endpoint checks PostgreSQL and Redis availability.
Worker startup verifies its PostgreSQL and Redis connections before it begins
processing jobs.

The [database migration guide](../../packages/db/prisma/migrations/README.md)
describes role separation. See the [Neon Prisma guide](https://neon.com/docs/guides/prisma)
before changing from direct connections to pooled connections.

## Automated Checks

The Phase C checkout was validated with:

```text
pnpm install --frozen-lockfile
pnpm run db:generate
pnpm run lint
pnpm test                      # 53 files: 52 passed, 1 skipped; 190 tests passed, 1 skipped
pnpm run build                 # all workspaces
pnpm run typecheck             # all workspaces; run after build
```

The suite includes mocked Phase B orchestration, tool, quota, API, and
repository-isolation tests, plus Phase C support-analysis worker, API contract,
database repository, and jsdom dashboard tests. The opt-in live OpenRouter test
was skipped; no live provider compatibility is claimed. The disposable
PostgreSQL/RLS and Redis-backed integration tests were not run because no
isolated services were configured and the additive migrations remain unapplied.

The API contract YAML parsed successfully as OpenAPI 3.1.0. Redocly lint passed
with two non-blocking warnings: the API info section has no license field, and
the health endpoint has no 4xx response. The Next.js build reports a
non-blocking warning that its ESLint plugin is not configured.

The current synthetic parser tests exercise a PDF at the 4,000,000-byte
request-body ceiling and 100 pages. These are parser tests, not evidence of
hosted upload behavior. Database-backed RLS behavior still requires isolated
integration testing. The support dashboard's responsive/accessibility
walkthrough and first-use time-to-understand criterion require manual testing.

Do not run `pnpm run test:integration` against production or shared Neon,
Upstash, or object-storage resources. Use a separate, disposable non-production
database, Redis instance, and bucket with test-only credentials. No hosted
integration services were provisioned for this validation, so the
database-backed integration tests were not run. The integration runner requires
`FLOWPILOT_TEST_CONFIRM_NON_PRODUCTION` and `FLOWPILOT_TEST_DATABASE_URL`,
`FLOWPILOT_TEST_MIGRATION_URL`, and `FLOWPILOT_TEST_REDIS_URL`; it deliberately
does not fall back to the ordinary application URLs. The real Cloudinary
integration test (T118) additionally requires `CLOUDINARY_CLOUD_NAME`,
`CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` pointing to a disposable
non-production Cloudinary account.

## Phase A–D Acceptance Walkthrough

Run after each implementation checkpoint, using mocked AI unless explicitly
performing a separate, approved live-provider test:

1. **A**: Register with first/last name; verify no auth cookies/session are
   issued and successful registration takes the browser to login. Log in,
   open Create workspace, type several characters, and verify focus/caret do
   not jump and focus returns to the trigger on close.
2. **B**: With AI mocked, test agent registration, unknown/disabled agent and
   tool rejection, malformed/cyclic plans, dependency ordering, output schema
   rejection, persisted handoff recovery, failure/retry limits, missing
   knowledge reporting, call quotas, and simulated 429 responses.
3. **C**: A first-time user locates New Analysis within 10 seconds, uploads
   complaint and FAQ fixtures within the displayed 4,000,000-byte limit, enters a goal,
   reviews plan/progress, edits a reply, sees its FAQ evidence, approves it,
   and reads the report. Verify no reply-send action exists and Advanced still
   contains workflow-builder/history/approval functions.
4. **D**: With two isolated workspaces, verify Admin/Member/Reviewer allow and
   deny cases, including Admin-only team management and Reviewer/Admin-only
   approval details/decisions. Create a copyable invite and verify its raw token
   is in the URL fragment (not the query string), acceptance is email-bound and
   single-use, and expiry/revocation are enforced. Verify last-Admin protection,
   denial on the removed member's next request, workspace switching, and
   reply-decision attribution. Database-backed RLS still requires an isolated
   PostgreSQL run after migration review; do not apply migrations to shared
   production databases without explicit approval.

Do not run integration tests against production or shared Neon, Upstash, or
Cloudinary resources. Do not apply a shared-database migration without explicit
review and approval of its SQL.

## Advanced Workflow Regression Walkthrough

The product code paths exist, but this walkthrough has not been run end to end.
Run it only with isolated test credentials and non-production hosted services;
do not use production data:

1. Register users, create two workspaces, invite a Member and Reviewer, and
   verify that only active members can see each workspace and that each role
   receives only its allowed actions.
2. Upload a valid PDF, DOCX, or TXT file within the 4,000,000-byte
   request-body limit and 100 pages. Confirm
   the upload transitions to `ready`; try an unsupported/corrupt file and
   confirm it is rejected before a run can start.
3. Describe a document summary task. Inspect and edit the AI-proposed graph in
   the visual builder, save it, and confirm invalid nodes, edges, cycles, and
   unsupported actions are rejected by the server.
4. Start the workflow with an idempotency key. Verify step history, safe event
   details, summary, dates, and action items are visible; repeat the same
   request and verify it does not create duplicate work.
5. Run a workflow that replaces an existing report. Verify the old report
   remains unchanged while approval is pending. Confirm a Member cannot view
   proposed content; reject as a Reviewer and confirm no replace; then run
   again, approve as a Reviewer or Admin, and confirm the new report is saved.
6. Remove the source document. Verify the source, extracted text, linked report
   content, and pending report proposals are inaccessible and queued for
   deletion, while only content-free run status and safe error metadata remain.
7. Interrupt a worker during a run and verify BullMQ redelivery resumes from
   persisted step state without repeating completed steps or duplicating a
   report replacement. Verify manual retry is offered only for transient
   failures in repeatable steps.

The measured acceptance targets are in the feature spec's Success Criteria:
[spec.md](./spec.md). This guide does not prescribe a production availability
SLA, which remains a deployment planning decision.
