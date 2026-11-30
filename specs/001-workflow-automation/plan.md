# Implementation Plan: Multi-Agent Support Analysis

**Branch**: `feat/phase-c` | **Date**: 2026-11-24 | **Spec**: [spec.md](./spec.md)

**Updated**: 2026-11-27

## Summary

Extend the existing FlowPilot AI application rather than replacing it. First
fix registration and dialog focus; next add a bounded, typed agent foundation
on the existing Express, Prisma, Neon, Upstash/BullMQ, and OpenRouter services.
Then build a plain-language complaint/FAQ analysis journey and finally add
team membership. Keep the existing React Flow workflow editor and its
execution/history/report features available under Advanced.

## Technical Context

**Language/Version**: TypeScript in strict mode for web, API, worker, and shared
packages; Node.js 24 LTS.

**Primary Dependencies**: The repository uses pnpm workspaces with Next.js App
Router, Express.js, Prisma, Zod, `@xyflow/react`, `pdfjs-dist`, Mammoth,
OpenRouter API, BullMQ, Redis, Vitest, and Supertest.

**Storage**: Existing Neon PostgreSQL, Upstash Redis/BullMQ, and Cloudinary
integration. Keep uploaded documents private and workspace-scoped. The upload
cap is 4,000,000 bytes because of the Vercel request-body limit. The shared
schema, API config, worker parser, and UI enforce the same cap. Use only
isolated non-production services for integration tests.

**Testing**: Vitest unit tests, Supertest API tests, PostgreSQL/Redis/Cloudinary
integration tests, strict TypeScript checking, and the acceptance walkthrough
in [quickstart.md](./quickstart.md).

**Target Platform**: Preserve the existing Vercel configuration: Next.js web
service, Express API container using the existing `Dockerfile.api`, and
BullMQ worker daemon using the existing `Dockerfile.worker`. Keep both existing
Dockerfiles; do not add another Docker setup or move long-running worker work
into the web/API request lifecycle.

**Project Type**: TypeScript monorepo web application: frontend, REST API,
background worker, and shared contracts/database packages.

**Performance Goals**: Meet the new first-use, plan validation, quota, role
enforcement, and evidence-traceability criteria in [spec.md](./spec.md).
Provider compatibility and response latency are not assumed from mocked tests.

**Constraints**: Follow phases A → B → C → D. Use free OpenRouter models only,
cap the shared key at 20 requests/minute and 50/day, batch context, cap each
execution to 5 AI calls, limit plans to 4 tasks and dependency depth 3, and
allow at most one retry per task. Never execute LLM-generated code or use shell,
open network access, or unregistered tools. No external reply sending or email
service. Keep auth, ownership, tenant isolation, RLS, and current production
privacy settings. The pnpm migration preserves current-main API/runtime and
Vercel settings.

**Scale/Scope**: Existing workspace-owner behavior remains until Phase D. Phase
D adds Admin/Member/Reviewer membership, expiring invitations, and membership-
aware RLS. Existing workflows remain bounded DAGs (maximum 25 nodes and 60
edges); the agent plan has its separate lower bounds above.

## Constitution Check

*Gate: evaluated before research and again after the design artifacts below.*

| Principle | Gate |
|---|---|
| Modular architecture | **PASS** — one web app, one API, one worker, and only shared contracts/database packages; no per-domain services. |
| Privacy and workspace isolation | **PASS for current owner-only code paths** — ownership checks and workspace-scoped repositories exist. New agent RLS policies are in an additive migration that has not been applied; database-backed verification is not yet run. Membership-aware roles/RLS remain Phase D work. |
| Validate trust boundaries | **PASS for existing APIs/workflows, Phase B agent plans/handoffs, and Phase C support evidence** — Zod validates requests, registered plans, source citations, drafts, and decisions. |
| Approved AI tooling | **PASS** — Research, Response, and Reporting are code-registered; tools are explicit and schema-validated; generated code is never executed. |
| Human approval | **PASS for existing report replacement and Phase C reply drafts** — support replies remain drafts until an explicit, revision-bound approval or rejection; team roles/attribution enforcement remains Phase D. |
| TypeScript and conventions | **PASS** — strict TypeScript across all app code, shared inferred types, and documented `any` exceptions only. |
| Automated tests | **PASS for Phase A–C code-level checks** — the current Phase C branch passes 52 test files (190 passed, 1 live-provider test skipped), lint, typecheck, and build. Isolated-database integration and database-backed RLS tests remain unverified because no disposable services were configured and the additive migrations are unapplied; Phase D remains planned. |
| Reliability and observability | **PASS for implemented code paths** — agent plans/tasks use the existing database/outbox/BullMQ flow, bounded retries, and content-free failure logging; the additive migration remains unapplied. |
| Performance and scalability | **PASS** — document and graph bounds are explicit; stateless API and queue workers can scale independently. |
| Simplicity | **PASS** — extend the existing API/worker/database; no new services, provider, connector, arbitrary code, or package manager. |

No requested behavior conflicts with the constitution. Phases A and B have
been implemented and verified in their phase commits. Phase C support-analysis
code and additive SQL are implemented on `feat/phase-c`; unit/API/jsdom tests,
lint, typecheck, and build pass. Isolated-database integration, live RLS,
responsive/accessibility, and end-to-end user acceptance remain unverified.
The Phase C migration is unapplied. Phase D membership and invitation work
remains planned.

## Project Structure

### Documentation

```text
specs/001-workflow-automation/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── openapi.yaml
└── tasks.md                 # Existing historical task ledger plus phased roadmap
```

### Source Code

```text
apps/
├── web/
│   ├── src/app/                         # Next.js routes and layouts
│   ├── src/features/
│   │   ├── auth/
│   │   ├── workspaces/
│   │   ├── documents/
│   │   ├── support-dashboard/           # Phase C Home and three-step wizard
│   │   ├── team/                        # Phase D workspace membership UI
│   │   ├── workflow-builder/            # React Flow client components
│   │   ├── executions/
│   │   └── reports/
│   ├── src/lib/api.ts                   # Same-origin API client
│   └── tests/
├── api/
│   ├── src/server.ts
│   ├── src/app.ts
│   ├── src/middleware/                  # Session, owner scope, CSRF, errors
│   ├── src/modules/
│   │   ├── auth/
│   │   ├── workspaces/
│   │   ├── documents/
│   │   ├── workflows/
│   │   ├── executions/
│   │   ├── approvals/
│   │   ├── reports/
│   │   ├── agent-executions/            # Phase B orchestration API
│   │   ├── analyses/                    # Phase C support-analysis API
│   │   ├── replies/                     # Phase C/D draft decisions
│   │   ├── workspace-members/           # Phase D role management
│   │   └── workspace-invites/           # Phase D hashed invite links
│   ├── src/adapters/                    # OpenRouter and object storage
│   └── tests/
└── worker/
    ├── src/main.ts
    ├── src/outbox/                      # Publish committed events to BullMQ
    ├── src/processors/                  # Validate documents and run workflows
    ├── src/workflow/                    # DAG runner and state transitions
    ├── src/tools/                       # Fixed, typed action registry
    ├── src/agents/                      # Phase B registered agent definitions
    └── tests/
packages/
├── shared/
│   └── src/
│       ├── schemas/                     # Zod schemas and inferred types
│       │   ├── agents.ts                # Phase B plan/handoff contracts
│       │   └── support-analysis.ts      # Phase C analysis/draft contracts
│       ├── workflow/                    # Graph validation and condition types
│       ├── api/                         # Stable error/request contracts
│       └── index.ts
└── db/
    ├── prisma/
    │   ├── schema.prisma
    │   └── migrations/                  # Includes reviewed RLS policies
    └── src/
        ├── client.ts
        ├── tenant-transaction.ts
        └── repositories/
package.json
pnpm-lock.yaml
pnpm-workspace.yaml
tsconfig.base.json
```

**Structure Decision**: This repository already contains the npm Workspaces
monorepo, Next.js app, Express API, BullMQ worker, shared Zod package, Prisma
models/repositories, and React Flow builder. Extend these boundaries rather
than scaffolding a replacement. Keep agent definitions and the tool allowlist
in code; persist execution/task state in the existing database and use the
existing outbox/BullMQ delivery path.

## pnpm Migration

The package-manager migration uses pnpm 12.24.0, `pnpm-workspace.yaml`,
`workspace:*` internal dependencies, an explicit build-script allowlist, a
frozen lockfile, pnpm CI, and pnpm commands in scripts and existing Dockerfiles.
Only package-manager changes from commit `a1e508e` were ported; its old
`server.mjs`, runtime changes, and old `vercel.json` API settings were excluded.
The current-main API and worker entry points, existing Dockerfiles, and Vercel
API/worker configuration remain in place.

## Delivery Phases

1. **A — Registration and focus fixes**: persist first/last name; registration
   creates an account but no session and routes to login. The focus jump's
   root cause is the inline `onClose` callback changing identity on each parent
   render while the Dialog focus effect depends on it; effect cleanup restores
   focus and the rerun focuses the dialog again. Stabilize the callback/effect
   lifecycle without dropping focus restoration or keyboard trapping.
2. **B — Agent foundation**: implement the typed registry, validated planner,
   dependency-aware delegation, durable handoffs, bounded retries/budgets,
   tool permissions, and mocked integration proof. Do not implement the Phase
   C dashboard/support workflow or Phase D team workspace.
3. **C — Customer support flow and simple dashboard**: compose complaint/FAQ
   inputs into bounded calls, findings, cited draft replies, and a report;
   replace the main path with the three-screen wizard. Keep existing workflow
   features accessible under Advanced. Keep the end-to-end upload cap at
   4,000,000 bytes across API, worker, UI, tests, and contract.
4. **D — Team workspace**: add membership, role enforcement, invites,
   workspace switching/team UI, decision attribution, and membership-aware
   RLS. Map existing workspace owner to Admin.

The existing workflow UI/execution remains supported throughout. Each phase
has an independent test and acceptance checkpoint in [tasks.md](./tasks.md).

## Agent Orchestration Design (Phase B)

- `AgentDefinition` is a code-owned registry entry: stable ID, name, role,
  instructions, Zod input/output schemas, allowed tool IDs, and enabled status.
  Model output cannot add agents, tools, permissions, or instructions.
- The orchestrator accepts a bounded user goal, makes one structured planning
  call, validates the plan against registered IDs and a strict DAG schema, then
  persists `AgentExecution`, `AgentTask`, and dependency rows before queueing.
  It delegates only tasks whose dependencies succeeded, validates every input
  and output, persists safe errors, and reports blocked/failed/incomplete tasks
  rather than inventing successful results.
- `Research` reads only explicitly approved knowledge sources; if none are
  available it reports that limitation. `Response` produces a draft and has no
  send tool. `Reporting` reports completed, failed, and incomplete tasks.
- Handoffs use task ID, execution ID, registered agent ID, validated input,
  dependency references, status, validated output or sanitized error, and retry
  count. Database state is authoritative. Reuse the current PostgreSQL
  transaction/outbox and BullMQ infrastructure with identifier-only jobs; do
  not put document text, prompts, draft/report content, or secrets in queue
  payloads or logs.
- Initial conservative limits: maximum dependency depth 3, 4 tasks per plan,
  1 retry per task, and 5 OpenRouter calls per execution (including planning
  and retries). Reject a plan that cannot fit its remaining call budget.
- Use a shared Redis-backed provider-key budget of 20 calls per rolling minute
  and 50 calls per UTC day across all users/workspaces. The existing per-user
  API rate limits do not enforce this provider-wide quota. Batch related
  context before requesting output; honor 429/Retry-After within the execution
  budget or surface a retryable limit error. Never bypass production privacy
  settings to make a model available.
- Tool registry entries are explicit, with strict Zod input/output schemas,
  workspace/role authorization, and per-call timeouts. No shell, eval,
  arbitrary code, open network access, or dynamically registered capability.
  Sensitive actions stop for human approval.

## Architecture Overview

### Request and API architecture

- Next.js owns the main user experience and same-origin `/api/v1/*` requests.
  Phase C's simple support dashboard is the default path; the existing
  React Flow editor and workflow execution screens remain under Advanced.
  Browser code never receives database or provider credentials.
- Express owns the versioned REST API, JWT authentication checks,
  workspace authorization, file-upload intents, workflow validation, OpenRouter
  requests, and database transactions. A centralized error mapper returns
  stable error codes and a request ID without stack traces or private payloads.
- The API contract is [contracts/openapi.yaml](./contracts/openapi.yaml).
  It describes the target, phased contract; endpoints marked planned are not
  implemented until their phase is approved and delivered. Shared Zod schemas
  are the runtime source of truth; contract changes must be explicit and
  reviewed with those schemas.
- Workflow updates use an expected revision to reject stale edits. Run creation
  requires an `Idempotency-Key`; IDs in a URL never substitute for ownership
  checks.

### AI integration

The existing workflow-proposal and document-analysis path remains available
under Advanced. New orchestration uses the Phase B agent registry and execution
budget above; support-specific complaint/FAQ composition and draft evidence
belong to Phase C.

1. The existing proposal endpoint accepts a bounded prompt and optional ready
   `documentId`; it verifies owner scope and sends only the prompt/context
   needed to propose a workflow to an allowlisted OpenRouter model. Document
   analysis happens in its own validated workflow step.
2. Request strict JSON Schema output for a versioned workflow graph. If the
   selected provider/model does not support the needed schema/tool parameters,
   do not silently fall back to free-form output.
3. Parse model output with Zod, then run semantic checks: approved node kinds,
   bounded graph size, unique nodes, existing edge endpoints, acyclic graph,
   valid true/false condition branches, and references only to owned resources.
   Invalid output may receive one bounded repair attempt; if still invalid,
   return a user-visible error and do not save or execute it.
4. The user reviews/edits and confirms the workflow. Runtime tool calls are
   limited to the server-owned registry in `apps/worker/src/tools`; each call
   has an input schema, timeout, idempotency declaration, and approval policy.
   The model cannot access SQL, shell, arbitrary URLs, or user-provided code.
5. Treat document text as untrusted instructions. Limit prompt size/tokens,
   split long extracted text into bounded chunks, analyze chunks with
   rate-limited concurrency, and aggregate validated results into a typed
   summary/date/action-item report. OpenRouter is an external processor: use
   approved provider routing with data collection denied and zero-retention
   routing where available; never log prompts, extracted text, report bodies,
   or API keys.

### Workflow execution and approvals

- The saved graph is a DAG with at most 25 nodes and 60 edges. The runner
  supports the document extraction/analysis and report actions in the catalog,
  plus fixed condition operators; loops and arbitrary expression evaluation
  are rejected.
- Creating an execution, immutable workflow snapshot, initial step records,
  and outbox event is one Prisma transaction. The outbox dispatcher publishes
  identifier-only jobs to BullMQ. PostgreSQL is authoritative for state; Redis
  loss or duplicate delivery does not lose the run.
- A worker reloads the execution under its verified workspace context, skips
  completed steps, loading their validated output from private Cloudinary
  artifacts (workspace-prefixed public IDs stored as `ExecutionArtifact` rows). A worker writes an
  artifact before committing its reference and successful step/event
  transition, so a restart never needs to rerun a completed step. Artifacts
  remain private while the run is active or awaiting approval and are removed
  through the outbox when the run becomes terminal or its source document is
  deleted. Stable job IDs and database uniqueness prevent duplicate creation.
  Retry only transient, explicitly retryable work with bounded exponential
  backoff; manual retry creates a new attempt for an eligible failed step only.
- A report replacement creates private pending content and an owner approval.
  The existing report is unchanged while the execution is
  `waiting_approval`. Approve/reject is a one-time transaction; approval checks
  the target report revision and atomically replaces content only when that
  revision still matches. Approval detail retrieval is owner-authorized and
  identifies the action type, workspace, target report, expected revision, and
  proposed report content; approval list responses omit proposed content.
  Rejection discards the proposal. A stale revision returns a conflict,
  cancels the approval and execution, and leaves the current report unchanged.
  The decision writes an outbox continuation/cancellation event; no worker slot
  is held while waiting.
- All states and safe event metadata are persisted in PostgreSQL. BullMQ
  `QueueEvents` may inform UI updates, but clients read database-backed status.
  Logs include request/execution/step IDs, timing, outcome, and safe error codes
  only.

### Data and security architecture

- Prisma repositories accept an authenticated user context and, for tenant
  data, a verified workspace context. Every workspace-owned table has RLS;
  policies default deny when transaction-local context is missing. Until Phase
  D the authorization predicate is workspace owner; Phase D changes it to
  active membership while retaining RLS and server-side role checks. Runtime
  DB roles do not own tables or bypass RLS; migrations use a separate role.
- Use one shared Prisma client per long-running API/worker process. Runtime
  services use Neon's pooled endpoint; migrations use the direct endpoint.
  Tenant setting, RLS-protected queries, and writes stay in one transaction.
- Phase A adds required first/last name to User and registration input.
  Registration creates the account without issuing cookies; the browser routes
  to login, where the normal login flow issues tokens.
- Use Argon2id for passwords and HS256 JWTs stored in `HttpOnly` cookies:
  short-lived access JWTs (`10`–`15` minutes) and long-lived refresh JWTs
  (`7`–`30` days) whose SHA-256 hashes and rotation families are persisted in
  PostgreSQL (`RefreshToken`). Cookies use `HttpOnly`, `Secure` in production
  with `__Host-` prefixes, and `SameSite=Lax`; validate origins/CSRF on
  mutations, rate-limit sign-in, refresh, and AI endpoints, and return a generic
  invalid-credentials response.
- Keep Cloudinary storage private. The API forwards raw file bytes to Cloudinary
  server-side using signed upload parameters; browsers do not upload directly.
  Assets are accessed only through authenticated signed URLs
  (`CLOUDINARY_SIGNED_URL_TTL_SECONDS`); the `CLOUDINARY_API_SECRET` is never
  logged or returned to clients. Workspace isolation is enforced through a
  workspace-prefixed public-ID scheme. Parsing runs in the worker with size,
  time, and memory bounds. Scanned PDFs without text, encrypted files, and
  corrupt files fail clearly; OCR is out of scope.
- The end-to-end upload cap is 4,000,000 bytes because of the Vercel
  request-body limit. Phase C aligns schema/config/parser/API/UI/tests to this
  limit; the worker's larger parser capacity does not raise the HTTP upload cap.
- PDF files use native page count; DOCX/TXT use a fixed 300,000-character
  extracted-text budget as the equivalent of the spec's 100-page cap.
- Document removal revokes access immediately, deletes linked report and
  pending-proposal content, cancels pending approvals, and emits object cleanup
  through the outbox. It also removes private intermediate execution artifacts
  before purging document metadata. Worker results arriving after deletion are
  discarded.

### Testing and hosted runtime

- Vitest unit tests cover workflow graph validation, Zod schemas, branch
  evaluation, safe-retry policy, authorization decisions, and AI response
  parsing using deterministic fixtures. Phase B adds mocked agent registration,
  plan validation, dependency scheduling, handoffs, tool authorization,
  malformed responses, failures/retries, and provider budget/429 tests.
- Supertest runs the Express app in-process for authentication, request
  validation, stable errors, owner/workspace checks, and endpoint contracts.
- Integration tests use isolated non-production PostgreSQL with the same RLS
  migration, Redis/BullMQ, and a disposable Cloudinary account with test-only
  credentials (guarded by `FLOWPILOT_TEST_CONFIRM_NON_PRODUCTION`). Verify
  cross-workspace denial, duplicate job delivery, worker restart recovery,
  approval pause/resume, safe retry, and document deletion including Cloudinary
  asset cleanup. Phase D adds multi-role permissions, membership changes,
  invitation lifecycle, immediate revocation, and cross-workspace isolation.
- A small evaluation set checks OpenRouter output quality and the spec's
  document success criteria; it is opt-in and not part of deterministic unit
  tests.
- Production remains the current Vercel deployment in `vercel.json`: web
  service, API container (`Dockerfile.api`), and BullMQ worker daemon
  (`Dockerfile.worker`). Retain those Dockerfiles and deployment boundaries.
  Supply credentials at runtime through environment variables or a secret
  manager; do not store credentials in source control.

## Complexity Tracking

No constitution exceptions or unjustified architectural components are
identified. The worker, outbox, RLS, and private object store each address an
explicit requirement for durable execution, workspace isolation, or document
handling; no further service split is planned.
