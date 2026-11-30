# Tasks: Workflow Automation MVP

**Input**: Design documents from `/specs/001-workflow-automation/`

**Prerequisites**:
[plan.md](./plan.md),
[spec.md](./spec.md),
[research.md](./research.md),
[data-model.md](./data-model.md),
[contracts/openapi.yaml](./contracts/openapi.yaml),
[quickstart.md](./quickstart.md)

**Tests**: Unit, API, integration, and security test tasks are included because they are required by the constitution and implementation requirements.

**Organization**: Tasks are grouped by user story so each story can be implemented and verified independently.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Initialize the TypeScript monorepo and local runtime.

- [X] T001 Create the npm Workspaces structure and root configuration in `package.json`, `package-lock.json`, `tsconfig.base.json`, and `.gitignore`
- [X] T002 [P] Create the Next.js TypeScript application scaffold in `apps/web/`
- [X] T003 [P] Create the Express TypeScript API scaffold in `apps/api/`
- [X] T004 [P] Create the BullMQ worker TypeScript scaffold in `apps/worker/`
- [X] T005 [P] Create the shared Zod contracts package in `packages/shared/`
- [X] T006 [P] Create the Prisma database package in `packages/db/`
- [X] T007 Configure strict TypeScript settings, including `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and an `any`-rejection lint rule in `tsconfig.base.json` and root lint configuration
- [X] T008 Add root scripts for install, development, typecheck, lint, formatting, unit tests, integration tests, and migrations in `package.json`
- [X] T009 [P] Document hosted Neon, Upstash, and Cloudinary configuration in `.env.example` and `apps/api/src/config.ts`; include `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_SIGNED_URL_TTL_SECONDS`, and `DOCUMENT_MAX_BYTES` (4,000,000-byte Vercel request-body limit; historical task marked complete, with Phase C still aligning all layers)
- [X] T010 [P] Configure Vitest and Supertest test roots across `apps/*/tests/`, `packages/*/tests/`, and root test configuration
- [X] T011 [P] Configure Next.js same-origin `/api/v1/*` routing to Express in `apps/web/next.config.ts`
- [X] T012 Document required local and deployment environment variables in `apps/api/src/config.ts` and `.env.example`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Build the shared database, tenant boundary, validation, API, and queue primitives required by every story.

**CRITICAL**: No user story implementation can begin until this phase is complete.

### Database and tenant isolation

- [X] T013 Define Prisma models and UUID/tenant relations for `User`, `RefreshToken`, `Workspace`, `Document`, `Workflow`, `Execution`, `ExecutionStep`, `StepAttempt`, `ExecutionEvent`, `Report`, `Approval`, `PendingReport`, and `OutboxEvent` in `packages/db/prisma/schema.prisma`, using constraints from [data-model.md](./data-model.md)
- [X] T014 Create the initial reviewed migration and migration-only role setup in `packages/db/prisma/migrations/`
- [X] T015 Add PostgreSQL RLS policies with default-deny tenant context for every workspace-owned table in `packages/db/prisma/migrations/`
- [X] T016 Implement the runtime Prisma client and direct/migration connection separation in `packages/db/src/client.ts`
- [X] T017 Implement transaction-local `app.user_id` and `app.workspace_id` context in `packages/db/src/tenant-transaction.ts`
- [X] T018 Implement workspace-scoped base repositories and composite-key guards in `packages/db/src/repositories/`
- [X] T019 [P] Add migration/integration tests proving missing tenant context denies access and mismatched workspace relations are rejected in `packages/db/tests/tenant-isolation.test.ts`

### Shared contracts and API foundation

- [X] T020 Create shared Zod schemas for API errors, IDs, auth credentials, and workspace/document/workflow/report contracts in `packages/shared/src/schemas/`
- [X] T021 Create shared workflow graph Zod types and semantic validators for DAG bounds and conditions in `packages/shared/src/workflow/`
- [X] T022 Create stable API error/request contracts and inferred types in `packages/shared/src/api/`
- [X] T023 [P] Add unit tests for Zod schemas and workflow graph validation in `packages/shared/tests/`
- [X] T024 Implement Express application setup, same-origin routing, JSON limits, centralized errors, and request IDs in `apps/api/src/app.ts` and `apps/api/src/middleware/error.ts`
- [X] T025 Implement JWT authentication middleware, secure `__Host-` / `HttpOnly` cookie configuration, origin/CSRF checks, and workspace owner lookup in `apps/api/src/middleware/`
- [X] T026 Implement workspace authorization middleware that sets and verifies tenant context inside a Prisma transaction in `apps/api/src/middleware/workspace.ts`
- [X] T027 [P] Add API security tests for generic errors, unauthenticated access, unauthorized workspace access, CSRF, and missing tenant context in `apps/api/tests/security.test.ts`
- [X] T028 Implement the Cloudinary storage adapter in `apps/api/src/adapters/object-storage.ts`: authenticated upload via signed server-side upload intent, raw-body upload and completion flow, authenticated signed download URLs (using `CLOUDINARY_SIGNED_URL_TTL_SECONDS`), workspace-prefixed `publicId` isolation, and authenticated asset deletion; replaces the former private S3-compatible object-store client
- [X] T029 Implement OpenRouter provider adapter with strict JSON Schema parameters, route restrictions, timeouts, and provider-error mapping in `apps/api/src/adapters/openrouter.ts`
- [ ] T030 [P] Add unit tests for request redaction and Cloudinary adapter behavior in `apps/api/tests/adapters.test.ts`; cover workspace-scoped `publicId` generation, `CloudinaryStorageError` mapping without exposing credentials, authenticated signed-URL issuance, and authenticated asset deletion; remove any remaining S3/`OBJECT_STORAGE_*` fixture references; fix the `OpenRouterConfig` shape mismatch so the config fixture passes `apiKey`, `model`, and `timeoutMs` directly rather than the full `AppConfig` object

### Durable execution foundation

- [X] T031 Implement the BullMQ queue/worker setup and identifier-only job payload schemas in `apps/worker/src/main.ts` and `apps/worker/src/outbox/`
- [X] T032 Implement transactional outbox creation and retryable dispatcher with unique event keys in `apps/worker/src/outbox/`
- [X] T033 Implement persisted execution state transitions and structured execution events in `apps/worker/src/workflow/state.ts`
- [X] T034 Implement the bounded DAG runner, branch evaluation, step scheduling, and no-repeat completed-step policy in `apps/worker/src/workflow/runner.ts`
- [X] T035 Implement the fixed typed tool registry and workspace/document authorization checks in `apps/worker/src/tools/registry.ts`
- [X] T036 [P] Add unit tests for DAG traversal, fixed condition operators, state transitions, retry policy, and tool authorization in `apps/worker/tests/workflow.test.ts`
- [X] T037 [P] Add integration tests for queue duplicate delivery, worker restart recovery, and outbox publication in `apps/worker/tests/durable-execution.test.ts`
- [X] T038 Implement redacted structured logging with request, workspace, execution, step, timing, and safe error fields in `apps/api/src/middleware/logger.ts` and `apps/worker/src/logger.ts`

**Checkpoint**: Shared services are ready; API, UI, and worker story work can proceed independently.

---

## Phase 3: User Story 2 - Create and manage a workspace (Priority: P1)

**Goal**: Provide registration, login, creator-owned workspaces, workspace switching, renaming, and strict cross-workspace isolation.

**Independent Test**: Create two accounts/workspaces and prove the first account cannot list, read, mutate, approve, or delete the second account's documents, workflows, reports, or executions.

### Tests for User Story 2

- [X] T064 [P] [US2] Add Supertest authentication and workspace contract tests in `apps/api/tests/auth-workspaces.contract.test.ts`
- [X] T065 [P] [US2] Add cross-workspace integration tests for every document/workflow/execution/report/approval endpoint in `apps/api/tests/workspace-isolation.test.ts`; ensure the config fixture uses Cloudinary fields (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_SIGNED_URL_TTL_SECONDS`, `DOCUMENT_MAX_BYTES`) and removes all `OBJECT_STORAGE_*` references
- [X] T066 [P] [US2] Add document-removal integration tests proving source/report/pending content and private Cloudinary execution artifacts are deleted (via authenticated Cloudinary asset deletion through the outbox) and only content-free metadata remains in `apps/api/tests/document-deletion.test.ts`

### Implementation for User Story 2

- [X] T067 [P] [US2] Implement `User`, `RefreshToken` rotation/revocation, and password hashing repositories in `packages/db/src/repositories/auth.repository.ts`, using the constraints in [data-model.md](./data-model.md): `User.email`, `User.passwordHash`, `RefreshToken.tokenHash`
- [X] T068 [P] [US2] Implement creator-owned workspace repositories with `(ownerId, createdAt)` lookup and rename behavior in `packages/db/src/repositories/workspace.repository.ts`, citing [data-model.md](./data-model.md): `Workspace.ownerId`, `Workspace.name`
- [X] T069 [US2] Implement Argon2id registration and login, generic invalid-credential responses, and JWT access/refresh cookie issuance in `apps/api/src/modules/auth/`
- [X] T070 [US2] Implement refresh-token rotation with reuse detection, logout family revocation, current-user lookup, and secure cookie clearing in `apps/api/src/modules/auth/`
- [X] T071 [US2] Implement workspace list/create/rename endpoints in `apps/api/src/modules/workspaces/`
- [X] T072 [US2] Enforce owner-only access in every workspace-scoped route and repository call in `apps/api/src/modules/`
- [X] T073 [US2] Implement immediate document removal state, report/pending approval cancellation, authenticated Cloudinary asset deletion outbox event (covering `sourcePublicId`, `textPublicId`, and workspace-prefixed execution artifact public IDs), and execution reference detachment in `apps/api/src/modules/documents/deletion.ts`
- [X] T074 [US2] Implement document delete endpoint `DELETE /workspaces/{workspaceId}/documents/{documentId}` in `apps/api/src/modules/documents/`
- [X] T075 [P] [US2] Build registration, login, logout, workspace selection, and workspace rename UI in `apps/web/src/features/auth/` and `apps/web/src/features/workspaces/`
- [X] T076 [US2] Verify browser navigation and API calls never expose or request resources outside the selected creator-owned workspace in `apps/web/src/features/workspaces/`

**Checkpoint**: User Story 2 provides isolated authentication/workspace management and scoped document deletion.

---

## Phase 4: User Story 1 - Process a document with a workflow (Priority: P1) 🎯 MVP

**Goal**: Allow a signed-in workspace owner to upload a document, receive an editable AI workflow, confirm execution, and view a generated report.

**Independent Test**: Using the authentication and creator-owned workspace completed in US2, upload a valid PDF/DOCX/TXT, generate and confirm a summary workflow, execute it, and verify summary, dates, action items, and approval/replacement behavior where applicable.

### Tests for User Story 1

- [X] T039 [P] [US1] Add Supertest contract tests for document upload, proposal, workflow creation, execution, and report endpoints in `apps/api/tests/document-workflow.contract.test.ts`
- [X] T040 [P] [US1] Add integration tests for PDF/DOCX/TXT parsing limits and invalid/corrupt uploads in `apps/worker/tests/document-processing.test.ts`
- [X] T041 [P] [US1] Add integration tests for proposal validation and one bounded repair attempt in `apps/api/tests/workflow-proposal.test.ts`
- [X] T042 [P] [US1] Add end-to-end worker/API tests for document extraction, analysis, report creation, idempotent execution, and restart recovery from persisted step artifacts in `apps/worker/tests/document-e2e.test.ts`

### Implementation for User Story 1

- [X] T043 [P] [US1] Implement document repositories for `Document.sourcePublicId`, `Document.textPublicId`, `Document.status`, and document metadata in `packages/db/src/repositories/document.repository.ts`, citing [data-model.md](./data-model.md): `Document.status`, `Document.byteSize`, `Document.pageCount`, `Document.textCharacterCount`; Cloudinary asset references are stored as `sourcePublicId`, `sourceResourceType`, `sourceDeliveryType`, `sourceFormat`, `textPublicId`, `textResourceType`, `textDeliveryType`, `textFormat` rather than the former `sourceObjectKey` / `textObjectKey`
- [X] T044 [P] [US1] Implement workflow repositories for `Workflow.definition`, `Workflow.revision`, and `Workflow.definitionVersion` in `packages/db/src/repositories/workflow.repository.ts`
- [X] T045 [P] [US1] Implement execution repositories for immutable snapshots, step-attempt history, and workspace-scoped `ExecutionArtifact` references in `packages/db/src/repositories/execution.repository.ts`; add the Prisma migration and RLS policy
- [X] T046 [P] [US1] Implement report and pending-report repositories in `packages/db/src/repositories/report.repository.ts` and `packages/db/src/repositories/approval.repository.ts`
- [X] T047 [US1] Implement the document upload flow in `apps/api/src/modules/documents/`: issue a server-side upload intent (signed Cloudinary upload parameters), receive the raw file body from the client, forward it to Cloudinary via the upload API, record the resulting `publicId`/`resourceType`/`deliveryType`/`format` metadata, and transition the document to `validating` via the completion endpoint (`POST /workspaces/{workspaceId}/documents` and `/complete`); no presigned browser-direct upload URLs are involved
- [X] T048 [US1] Implement PDF parsing with native page count and PDF.js text extraction in `apps/worker/src/processors/document.processor.ts`
- [X] T049 [US1] Implement DOCX raw-text extraction and UTF-8 TXT decoding with bounded memory and the 300,000-character extracted-text limit in `apps/worker/src/processors/document.processor.ts`, citing [data-model.md](./data-model.md): `Document.textCharacterCount`
- [X] T050 [US1] Implement document validation, 4,000,000-byte file-size enforcement, 100 native PDF-page limit, stable failure codes, and ready status transitions in `apps/worker/src/processors/document.processor.ts`, citing [data-model.md](./data-model.md): `Document.byteSize`, `Document.pageCount`, `Document.mediaType`
- [X] T051 [US1] Implement AI workflow proposal generation for `POST /workspaces/{workspaceId}/workflow-proposals` in `apps/api/src/modules/workflows/proposal.ts`
- [X] T052 [US1] Validate proposal JSON with the shared graph schema and semantic rules; reject unsupported tools and malformed output in `apps/api/src/modules/workflows/validate.ts`
- [X] T053 [US1] Implement save/create/update workflow endpoints and optimistic revision checks in `apps/api/src/modules/workflows/`
- [X] T054 [US1] Implement document-analysis AI calls with bounded chunking, rate-limited concurrency, and typed summary/date/action-item output in `apps/worker/src/tools/analyze-document.ts`
- [X] T055 [US1] Implement document extraction, report creation, and report replacement tool handlers through the fixed registry in `apps/worker/src/processors/workflow.processor.ts` and `apps/worker/src/tools/registry.ts`
- [X] T056 [US1] Create a pending report replacement approval with immutable action type, workspace ID, target report ID, expected revision, and proposed content in `packages/db/src/repositories/execution.repository.ts`, `apps/worker/src/processors/workflow.processor.ts`, and `apps/api/src/modules/approvals/`
- [X] T057 [US1] Implement execution creation with immutable snapshot, initial steps, idempotency key, and outbox event in `apps/api/src/modules/executions/create.ts`
- [X] T058 [US1] Implement execution start, persisted step processing, and waiting states in `apps/api/src/modules/executions/` and `apps/worker/src/processors/workflow.processor.ts`
- [X] T059 [US1] Implement report list/get and workspace-scoped report content response in `apps/api/src/modules/reports/`
- [X] T060 [P] [US1] Build document upload and status UI in `apps/web/src/features/documents/`
- [X] T061 [P] [US1] Build natural-language workflow proposal review UI in `apps/web/src/features/documents/document-workflow-panel.tsx`
- [X] T062 [P] [US1] Build execution confirmation and report-review UI in `apps/web/src/features/documents/document-workflow-panel.tsx`
- [X] T063 [US1] Integrate the authenticated document-to-report journey through the same-origin API client in `apps/web/src/lib/api.ts`

**Checkpoint**: User Story 1 delivers an authenticated upload → propose → confirm → execute → report journey with approved tools and approval pause support.

## Phase 5: User Story 3 - Visually edit and branch a workflow (Priority: P2)

**Goal**: Let users visually add, remove, reorder, and configure a validated workflow graph with fixed condition branches, then save it for reuse.

**Independent Test**: Open a React Flow proposal, edit or branch nodes, save, reload, and verify invalid graphs are rejected while true/false condition outcomes execute the intended branch.

### Tests for User Story 3

- [X] T077 [P] [US3] Add unit tests for node/edge editing invariants and condition branch serialization in `packages/shared/tests/workflow-builder.test.ts`
- [X] T078 [P] [US3] Add integration tests for stale workflow revisions and save/run rejection of malformed graphs in `apps/api/tests/workflows.contract.test.ts`
- [X] T079 [P] [US3] Add worker tests proving exactly the true or false branch executes for fixed condition results in `apps/worker/tests/condition.test.ts`

### Implementation for User Story 3

- [X] T080 [P] [US3] Implement React Flow canvas nodes for approved action types and fixed condition types in `apps/web/src/features/workflow-builder/nodes/`
- [X] T081 [P] [US3] Implement edge rendering and true/false branch controls in `apps/web/src/features/workflow-builder/edges/`
- [X] T082 [P] [US3] Implement visual add/remove/reorder and typed configuration controls in `apps/web/src/features/workflow-builder/`
- [X] T083 [US3] Implement client-side graph validation and actionable save/run feedback in `apps/web/src/features/workflow-builder/validation.ts`
- [X] T084 [US3] Implement workflow list/get/save/update UI against the OpenAPI contracts in `apps/web/src/features/workflows/`
- [X] T085 [US3] Implement `If-Match` expected-revision handling and stale-edit conflict feedback in `apps/api/src/modules/workflows/update.ts`
- [X] T086 [US3] Extend workflow save/run validation to reject unresolved edges, cycles, unreachable nodes, ambiguous conditions, and unsupported fields in `packages/shared/src/workflow/validate.ts`

**Checkpoint**: User Story 3 provides a saved, reusable, visually editable and condition-capable workflow DAG.

---

## Phase 6: User Story 4 - Review runs, errors, and approvals (Priority: P2)

**Goal**: Provide workspace execution history, step-level statuses, owner approval decisions, useful safe errors, and eligible retries.

**Independent Test**: Start one approval-pending run and one failed run; verify pending approval controls, one-time decisions, step history, and retry behavior without repeating completed or unsafe actions.

### Tests for User Story 4

- [X] T087 [P] [US4] Add Supertest contract tests for approval detail retrieval, required action/report/workspace/revision/content fields, list responses without content, and decision responses in `apps/api/tests/approvals-executions.contract.test.ts`
- [X] T088 [P] [US4] Add integration tests for approval pause, approval replacement, rejection without replacement, and stale revision conflict cancelling the approval/execution while leaving the report unchanged in `apps/worker/tests/approval.test.ts`
- [X] T089 [P] [US4] Add integration tests for safe retry, completed-step skipping, and terminal permanent errors in `apps/worker/tests/retry.test.ts`
- [X] T090 [P] [US4] Add security tests proving only the owning workspace owner can list/retrieve approval details or approve/reject, and unauthorized requests reveal no approval or proposed content, in `apps/api/tests/approvals-executions.contract.test.ts`

### Implementation for User Story 4

- [X] T091 [P] [US4] Implement execution/step/event list repositories in `packages/db/src/repositories/execution-history.repository.ts`
- [X] T092 [P] [US4] Implement approval repositories for immutable action/workspace/report/revision scope, owner-scoped detail reads, linked pending content, and one-time status transitions in `packages/db/src/repositories/approval.repository.ts`
- [X] T093 [US4] Implement execution list/get and step/event detail endpoints in `apps/api/src/modules/executions/history.ts`
- [X] T094 [US4] Implement eligible step retry creation and completed-step skip behavior in `apps/api/src/modules/executions/retry.ts`
- [X] T095 [US4] Implement owner-authorized approval list summaries and `GET /workspaces/{workspaceId}/approvals/{approvalId}` detail retrieval returning action type, workspace ID, target report ID, expected revision, and proposed content only while pending in `apps/api/src/modules/approvals/`
- [X] T096 [US4] Implement owner-only approve/reject decisions in one transaction; compare the current report revision with both stored expected revisions before replacement, return conflict and cancel approval/execution on stale revision without changing the report, and discard proposed content on rejection in `packages/db/src/repositories/approval.repository.ts` and `apps/api/src/modules/approvals/`
- [X] T097 [US4] Implement approval continuation and rejection/stale-revision cancellation outbox events; stop execution on rejection or stale revision in `packages/db/src/repositories/approval.repository.ts` and `apps/worker/src/outbox/processor.ts`
- [X] T098 [P] [US4] Build execution history and step-detail UI in `apps/web/src/features/executions/`
- [X] T099 [P] [US4] Build owner-only approval detail UI showing action type, workspace, target report, expected revision, and pending proposed content, with approve/reject and stale/rejected states in `apps/web/src/features/documents/document-workflow-panel.tsx`
- [X] T100 [US4] Build safe retry controls that explain permanent/non-repeatable failure conditions in `apps/web/src/features/executions/retry.tsx`

**Checkpoint**: User Story 4 exposes trustworthy run, error, retry, and approval behavior.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Complete quality, security, performance, deployment, and final acceptance validation.

- [X] T101 [P] Add npm production start scripts for the Next.js app, API, and worker; keep service credentials external in `apps/web/package.json`, `apps/api/package.json`, and `apps/worker/package.json`
- [X] T102 [P] Validate API and worker database/Redis dependencies before accepting or processing work, and expose API readiness in `/readyz` and worker startup status in app entry points
- [X] T103 [P] Add rate limits for authentication, workflow proposals, uploads, and AI calls in `apps/api/src/middleware/rate-limit.ts`
- [X] T104 [P] Add privacy and redaction checks that reject logs/output containing prompts, document text, report content, credentials, Cloudinary API secrets, or provider secrets in `apps/api/tests/redaction.test.ts` and `apps/worker/tests/redaction.test.ts`; verify that `CLOUDINARY_API_SECRET` and Cloudinary-signed URLs with embedded signatures are never written to logs
- [X] T105 Run strict workspace-wide typecheck and remove or document-justify any remaining `any` usage across `apps/` and `packages/`
- [ ] T106 Run the unit and integration suites, inspect coverage for authorization, validation, retry, and deletion, and fix failures in `apps/**/tests/` and `packages/**/tests/`
- [X] T107 Run the OpenAPI lint and align stable response schemas with shared Zod contracts in `specs/001-workflow-automation/contracts/openapi.yaml` and `packages/shared/src/schemas/`
- [ ] T108 Execute the quickstart end-to-end acceptance walkthrough and document exact results in `specs/001-workflow-automation/quickstart.md`
- [X] T109 Verify parser performance at the 4,000,000-byte request-body limit and 100-page PDF boundary in `apps/worker/tests/performance.test.ts`; this parser-only result does not establish hosted upload performance
- [ ] T110 Run a final workspace-isolation/security review across database RLS, API middleware, Cloudinary storage adapter (workspace-prefixed public IDs, authenticated asset access, authenticated deletion, `CLOUDINARY_API_SECRET` protection), and worker state in `apps/`, `packages/db/`, and `packages/shared/`; this task is incomplete until all Cloudinary-specific security properties are verified against a live adapter

---

## Phase 8: Cloudinary Storage Verification

**Purpose**: Verify that every Cloudinary-specific storage behaviour is correct — uploads, authenticated access, deletion, consistency, and integration — using both mocked unit tests and real Cloudinary integration tests where credentials are available.

> [!IMPORTANT]
> Tasks T111–T117 are **mocked unit / contract tests** that must pass in CI without real Cloudinary credentials.
> Task T118 is a **real Cloudinary integration test** that is opt-in and must never run against production resources.

- [ ] T111 [P] Add unit tests for `createObjectStorage` and `createPrivateObjectKey` in `apps/api/tests/adapters.test.ts`: verify that generated public IDs are workspace- and document-scoped (prefix `flowpilot/workspaces/<workspaceId>/documents/<documentId>/`), unique across two calls for the same inputs, and free of the original filename; verify that `CloudinaryStorageError` wrapping does not echo the raw cause message; verify the `CLOUDINARY_SIGNED_URL_TTL_SECONDS` default and range
- [ ] T112 [P] Add unit tests covering the authenticated signed-download flow in the Cloudinary adapter: mock the Cloudinary SDK to assert that `sign_url: true` and the correct TTL are passed for every asset retrieval, that the signed URL is never logged, and that an SDK error is mapped to `CloudinaryStorageError` without exposing the raw error body
- [ ] T113 [P] Add unit tests covering authenticated Cloudinary asset deletion: mock the Cloudinary SDK `destroy` call and verify it is called with the correct `publicId` and `resource_type`, that deletion is idempotent for a `not found` SDK response, and that a network/SDK error is mapped to `CloudinaryStorageError`
- [ ] T114 [P] Add unit tests verifying the API and worker storage interface consistency: assert that `DocumentRepository.createUploadIntent` stores `sourcePublicId`, `sourceResourceType`, `sourceDeliveryType`, and `sourceFormat` (not `sourceObjectKey`); that `markReady` stores `textPublicId`, `textResourceType`, `textDeliveryType`, and `textFormat` (not `textObjectKey`); and that `ExecutionArtifact` rows reference a `publicId` field rather than `objectKey`
- [ ] T115 [P] Add unit tests for the document extraction and report generation code paths that use Cloudinary assets: mock the worker storage adapter's `readObject` call to return fixture bytes for a known `publicId`, run the extraction, and assert that the resulting `textPublicId` written by `markReady` matches the expected Cloudinary public-ID format
- [ ] T116 [P] Add unit tests covering failure handling, retries, and idempotent deletion in the outbox processor: assert that a `CloudinaryStorageError` on deletion is retried up to the configured maximum; that a `not found` response from Cloudinary is treated as a successful deletion (idempotent); that after all Cloudinary deletions succeed the outbox event is marked published and the document row is purged; and that a permanent deletion failure does not leave the document in a non-`deleting` state
- [ ] T117 [P] Add contract/unit tests verifying that the `workspace-isolation.test.ts` and all other API test config fixtures use only Cloudinary config fields (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_SIGNED_URL_TTL_SECONDS`, `DOCUMENT_MAX_BYTES`) and contain no `OBJECT_STORAGE_*` references; assert that `readConfig` rejects a config object that supplies `OBJECT_STORAGE_ENDPOINT` instead of `CLOUDINARY_CLOUD_NAME`
- [ ] T118 Perform a real Cloudinary lifecycle integration test when `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, and `FLOWPILOT_TEST_CONFIRM_NON_PRODUCTION` are set in the environment; the test must: (1) upload a small fixture file using the server-side upload flow and assert the returned `publicId` has the expected workspace prefix; (2) retrieve the asset via an authenticated signed URL and verify content integrity; (3) delete the asset via authenticated deletion and verify the Cloudinary API confirms removal; (4) attempt a second deletion and verify idempotent success; guard this test with the `FLOWPILOT_TEST_CONFIRM_NON_PRODUCTION` sentinel so it never runs in CI without explicit opt-in; document exact results in `specs/001-workflow-automation/quickstart.md` after a successful run

---

## Phase 9: Phase A - Registration and focus fixes (Roadmap US1)

**Goal**: New registrations save first and last names without signing users in; workspace creation does not interrupt typing.

**Independent Test**: Register a user, verify no auth cookies/session are issued and the browser navigates to login; sign in and verify the profile name; type into the create-workspace name field and verify focus/caret stability and focus restoration on close.

### Tests for Phase A

- [X] T119 [P] [US1] Add API contract tests for required registration names, no auth-cookie issuance, and profile-name response in `apps/api/tests/auth-workspaces.contract.test.ts`
- [X] T120 [P] [US1] Add browser tests for successful registration navigating to login without an authenticated session in `apps/web/tests/auth-registration.test.tsx`, and workspace-dialog typing without focus/caret movement plus focus restoration in `apps/web/tests/workspace-focus.test.tsx`

### Implementation for Phase A

- [X] T121 [P] [US1] Define shared first/last-name validation and registration/profile response schemas in `packages/shared/src/schemas/common.ts`, citing [data-model.md](./data-model.md): `User.firstName` and `User.lastName`
- [X] T122 [US1] Add nullable legacy-compatible `User.firstName` and `User.lastName` columns to `packages/db/prisma/schema.prisma` and create an additive migration under `packages/db/prisma/migrations/`; show complete SQL and wait for explicit approval before applying it to the shared database, citing [data-model.md](./data-model.md): `User.firstName` and `User.lastName`
- [X] T123 [US1] Persist registration names, return the created profile without issuing session cookies, and navigate successful registration to login in `apps/api/src/modules/auth/service.ts`, `apps/api/src/modules/auth/routes.ts`, and `apps/web/src/features/auth/auth-panel.tsx`
- [X] T124 [US1] Stabilize the create-workspace dialog close callback so the focus-management effect does not clean up and refocus during parent rerenders in `apps/web/src/features/workspaces/workspace-panel.tsx`; preserve focus restoration on close

**Phase A acceptance**: T119–T124 pass; registration never auto-authenticates, login works with the new profile, and workspace-name focus/caret remain stable while typing.

---

## Phase 10: Phase B - Agent foundation (Roadmap US2)

**Goal**: Add bounded, persisted orchestration using registered agents, explicit tools, validated plans, and the existing database/outbox/BullMQ services. No LLM-generated code is executed.

**Independent Test**: With AI mocked, execute a valid registered-agent plan through persisted handoffs; prove dependency order, schema validation, workspace isolation, bounded retries/calls, sanitized failures, and explicit missing-source reporting.

### Tests for Phase B

- [X] T125 [P] [US2] Add unit tests for agent registration, unknown/disabled agent rejection, malformed plans, missing/cyclic dependencies, schema-invalid outputs, and finite task/depth limits in `packages/shared/tests/agents.test.ts`
- [X] T126 [P] [US2] Add worker tests for delegation order, handoff persistence/recovery, failed-dependency reporting, retry caps, malformed LLM responses, and sanitized failures with mocked AI in `apps/worker/tests/agents.test.ts`
- [X] T127 [P] [US2] Add tool-registry tests for unknown tools, invalid input/output, workspace permissions, timeouts, disabled agents, and rejection of shell/code/open-network capabilities in `apps/worker/tests/agent-tools.test.ts`
- [X] T128 [P] [US2] Add API and database isolation tests for agent execution/task records in `apps/api/tests/agent-workspace-isolation.test.ts`, `packages/db/tests/agent-isolation.test.ts`, and `packages/db/integration/agent-isolation.integration.test.ts`
- [X] T129 [P] [US2] Add mocked and disposable-Redis quota tests for shared provider-key limits of 20 calls per minute and 50 per UTC day, per-execution caps, and 429 handling without over-budget retries in `apps/worker/tests/agent-quota.test.ts` and `apps/worker/integration/agent-quota.integration.test.ts`

### Implementation for Phase B

- [X] T130 [US2] Define Zod contracts for agent definitions, validated plans, task handoffs, tool arguments/results, and execution outcomes in `packages/shared/src/schemas/agents.ts`, citing [data-model.md](./data-model.md): `AgentExecution.goal`, `AgentExecution.plan`, `AgentTask.agentId`, `AgentTask.input`, `AgentTask.status`, `AgentTask.output`, and `AgentTask.retryCount`
- [X] T131 [US2] Add additive Prisma models and workspace-scoped relations for agent executions, tasks, dependencies, and RLS policies in `packages/db/prisma/schema.prisma` and `packages/db/prisma/migrations/`; show complete SQL and wait for explicit approval before applying it to the shared database, citing [data-model.md](./data-model.md): `AgentExecution.workspaceId`, `AgentExecution.createdById`, `AgentExecution.goal`, `AgentExecution.plan`, `AgentExecution.status`, `AgentTask.workspaceId`, `AgentTask.executionId`, `AgentTask.agentId`, `AgentTask.input`, `AgentTask.status`, `AgentTask.output`, and `AgentTask.retryCount`
- [X] T132 [US2] Implement workspace-scoped agent execution/task repositories with same-execution dependency validation and tenant-scoped reads/writes in `packages/db/src/repositories/agent.repository.ts`, citing [data-model.md](./data-model.md): `AgentExecution.workspaceId`, `AgentTask.workspaceId`, `AgentTask.executionId`, and `AgentTask.agentId`
- [X] T133 [US2] Implement a static agent registry for Research, Response, and Reporting with stable IDs, roles, instructions, Zod schemas, explicit allowed-tool IDs, enabled status, and sanitized structured logging in `apps/worker/src/agents/registry.ts`, following [data-model.md](./data-model.md): `AgentDefinition.id`, `AgentDefinition.name`, `AgentDefinition.role`, `AgentDefinition.instructions`, `AgentDefinition.allowedToolIds`, and `AgentDefinition.status`
- [X] T134 [US2] Implement the explicit tool registry with input/output validation, workspace authorization, timeouts, and no shell, arbitrary code, SQL, or open-network tools in `apps/worker/src/agents/tools/registry.ts`
- [X] T135 [US2] Implement goal-to-plan generation and reject unregistered agents, malformed output, cycles, missing dependencies, and plans beyond configured task/depth limits in `apps/worker/src/agents/planner.ts`
- [X] T136 [US2] Implement the orchestrator and wire it to the existing BullMQ worker to persist handoffs, delegate only ready tasks, validate outputs, recover duplicate delivery, and report blocked/failed tasks without rerunning successful dependencies in `apps/worker/src/agents/orchestrator.ts` and `apps/worker/src/main.ts`
- [X] T137 [US2] Implement the shared OpenRouter provider-key budget in existing Upstash Redis, cap calls per execution, batch related inputs, and surface bounded 429 retries in `apps/worker/src/agents/quota.ts` and `apps/worker/src/agents/orchestrator.ts`, using the existing adapter in `packages/shared/src/ai/openrouter.ts`
- [X] T138 [US2] Implement Research using approved knowledge only, Response as draft-only, and Reporting for incomplete/failed work in `apps/worker/src/agents/research.agent.ts`, `apps/worker/src/agents/response.agent.ts`, and `apps/worker/src/agents/reporting.agent.ts`
- [X] T139 [US2] Add authenticated, workspace-scoped create/status endpoints for minimum agent-execution verification in `apps/api/src/modules/agent-executions/routes.ts` and `apps/api/src/modules/agent-executions/service.ts`, and align request/response definitions in `specs/001-workflow-automation/contracts/openapi.yaml`

**Phase B acceptance**: T125–T139 implementation and mocked tests pass; tasks execute only after successful dependencies, handoffs are durable and tenant-scoped, errors are explicit and sanitized, and no agent can send replies or execute generated code. Disposable PostgreSQL/RLS and Redis-backed integration tests are present but were not run because no isolated services were configured; their behavior remains unverified.

---

## Phase 11: Phase C - Customer support flow and simple dashboard (Roadmap US3)

**Goal**: Let a small-business support user upload complaint documents and an FAQ, state a goal, review progress, edit evidence-backed draft replies, and approve them. Existing workflow functionality remains under Advanced.

**Independent Test**: A first-time user finds the next action within 10 seconds, completes the three-step support flow with sample data, sees traceable FAQ evidence, approves an edited draft, and verifies the report; no reply is sent.

### Tests for Phase C

- [X] T140 [P] [US3] Run support-analysis contract tests for goal/source validation, report and draft contracts, reply revision decisions, and workspace authorization in `apps/api/tests/support-analysis.contract.test.ts` and `packages/shared/tests/support-analysis.test.ts`
- [X] T141 [P] [US3] Run mocked worker tests for source-backed findings, FAQ-grounded drafts, missing evidence, incomplete-task reporting, and the absence of response-send tools in `apps/worker/tests/support-analysis.test.ts` and `apps/worker/tests/agents.test.ts`
- [X] T142 [P] [US3] Run jsdom dashboard component tests for Home discovery, analysis creation, visible FAQ evidence, revision approval, and no-send behavior in `apps/web/tests/support-dashboard.test.tsx`; responsive and assistive-technology walkthrough remains manual
- [ ] T143 [P] [US3] Run isolated-database API integration tests for cross-workspace document IDs, reply edit/decision access, and report ownership in `apps/api/tests/support-analysis-isolation.test.ts`; do not point integration tests at shared or production services

### Implementation for Phase C

- [X] T144 [US3] Align shared validation, API configuration, worker parser, upload UI, and boundary tests to the 4,000,000-byte Vercel request-body limit in `packages/shared/src/schemas/resources.ts`, `packages/shared/tests/resources.test.ts`, `apps/api/src/config.ts`, `apps/worker/src/processors/document.processor.ts`, and `apps/web/src/features/documents/upload.ts`
- [X] T145 [US3] Add workspace-scoped support-analysis, source-role, report, reply-draft, evidence, and decision persistence with additive Prisma migration and RLS in `packages/db/prisma/schema.prisma` and `packages/db/prisma/migrations/`; the migration remains unapplied per database-safety requirements, citing [data-model.md](./data-model.md): `SupportAnalysis.workspaceId`, `SupportAnalysis.createdById`, `SupportAnalysis.goal`, `SupportAnalysis.status`, `AnalysisSource.workspaceId`, `AnalysisSource.role`, `AnalysisSource.documentId`, `SupportReport.findings`, `SupportReport.incompleteTasks`, `SupportReport.failedTasks`, `ReplyDraft.content`, `ReplyDraft.evidence`, `ReplyDraft.revision`, `ReplyDraft.status`, `ReplyDecision.revision`, `ReplyDecision.decision`, `ReplyDecision.decidedById`, and `ReplyDecision.decidedAt`
- [X] T146 [US3] Implement support-analysis repositories and validate every complaint/FAQ document belongs to the caller's workspace and is ready before use in `packages/db/src/repositories/support-analysis.repository.ts`, citing [data-model.md](./data-model.md): `SupportAnalysis.workspaceId`, `SupportAnalysis.goal`, `AnalysisSource.workspaceId`, `AnalysisSource.documentId`, and `AnalysisSource.role`
- [X] T147 [US3] Implement support-analysis create/list/status/result and reply edit/decision endpoints with validated contracts in `apps/api/src/modules/analyses/routes.ts`, `apps/api/src/modules/analyses/service.ts`, and `specs/001-workflow-automation/contracts/openapi.yaml`
- [X] T148 [US3] Connect support-analysis routes to the Phase B orchestrator and existing outbox/BullMQ pipeline; restrict Research to approved uploaded knowledge and report explicit missing-source/failure results in `apps/worker/src/processors/support-analysis.processor.ts`
- [X] T149 [US3] Generate and validate complaint findings, draft-only responses, FAQ evidence references, and incomplete/failed task reports; never expose a send tool or present unsupported claims as confirmed in `apps/worker/src/agents/response.agent.ts` and `packages/shared/src/schemas/support-analysis.ts`
- [X] T150 [US3] Implement draft editing and approval/rejection recording for the current revision, including deciding user and timestamp, in `apps/api/src/modules/analyses/routes.ts`, `apps/api/src/modules/analyses/service.ts`, and `packages/db/src/repositories/support-analysis.repository.ts`, citing [data-model.md](./data-model.md): `ReplyDraft.revision`, `ReplyDraft.status`, `ReplyDecision.revision`, `ReplyDecision.decision`, `ReplyDecision.decidedById`, and `ReplyDecision.decidedAt`
- [X] T151 [US3] Build Home content, New Analysis, Try sample data, three steps, recent-analysis statuses, and Home/History/Advanced navigation in `apps/web/src/features/support-dashboard/support-dashboard.tsx`
- [X] T152 [US3] Build the upload-and-goal wizard step using existing authenticated document uploads and plain-language validation in `apps/web/src/features/support-dashboard/support-dashboard.tsx` and `apps/web/src/features/documents/upload.ts`
- [X] T153 [US3] Build plan/live-progress and editable-reply review steps with visible FAQ evidence, report findings, and explicit approval/rejection state in `apps/web/src/features/support-dashboard/support-dashboard.tsx`
- [X] T154 [US3] Add sample complaint/FAQ fixtures and recent-analysis/history views without relocating or deleting existing workflow builder, execution, or approval routes in `apps/web/src/features/support-dashboard/sample-data.ts` and `apps/web/src/features/support-dashboard/support-dashboard.tsx`

**Phase C code status**: Implementation, unit/API/jsdom tests, lint, typecheck, and build pass. T143 isolated-database API integration and the manual first-use/accessibility/responsive walkthrough remain unverified; database RLS is not validated because the additive migration has not been applied.

---

## Phase 12: Phase D - Team workspace (Roadmap US4)

**Goal**: Reuse the current workspace boundary, add Admin/Member/Reviewer membership and server-side authorization, secure copyable invitations, team management, workspace switching, and auditable reply decisions.

**Independent Test**: In two workspaces, test the full role allow/deny matrix, invite acceptance/revocation/expiry/reuse/email binding, last-Admin protection, immediate access removal, RLS isolation, and reply-decision attribution.

### Tests for Phase D

- [X] T155 [P] [US4] Add and run role-matrix API tests covering Member analysis/edit permissions, Reviewer approve/reject permissions, Admin team-management privileges, and sensitive approval-detail access in `apps/api/tests/workspace-roles.test.ts` and `apps/api/tests/support-analysis.contract.test.ts`
- [X] T156 [P] [US4] Add and run invitation tests for hashed tokens, one-time acceptance, expiry, revocation, email/role binding, and atomic consumption in `apps/api/tests/workspace-invites.test.ts` and `packages/db/tests/workspace-membership.test.ts`
- [ ] T157 [P] [US4] Run isolated PostgreSQL integration tests for cross-workspace membership/RLS isolation, last-Admin protection, and immediate denial after removal in `packages/db/tests/workspace-membership.test.ts` and `apps/api/tests/workspace-isolation.test.ts`; database-backed verification is not run because Phase B–D migrations are unapplied and isolated database credentials/services are unavailable
- [X] T158 [P] [US4] Add and run UI tests for Team navigation, workspace switching, member permissions, invite creation/copy/revocation, invitation acceptance, and stale-response isolation in `apps/web/tests/team-workspace.test.tsx`; manual assistive-technology review remains unverified

### Implementation for Phase D

- [X] T159 [US4] Add additive membership/invite Prisma models, owner-to-Admin backfill, actor attribution, and default-deny membership RLS in `packages/db/prisma/schema.prisma` and `packages/db/prisma/migrations/20261130140000_workspace_membership/migration.sql`; migration is not applied, citing [data-model.md](./data-model.md): `WorkspaceMember.workspaceId`, `WorkspaceMember.userId`, `WorkspaceMember.role`, `WorkspaceInvite.workspaceId`, `WorkspaceInvite.email`, `WorkspaceInvite.role`, `WorkspaceInvite.tokenHash`, `WorkspaceInvite.expiresAt`, `WorkspaceInvite.revokedAt`, `WorkspaceInvite.usedAt`, and `WorkspaceInvite.createdById`
- [X] T160 [US4] Implement active-membership authorization in workspace middleware and repositories, map existing `Workspace.ownerId` to Admin, and check membership in API requests and queued workflow/support-analysis jobs in `apps/api/src/middleware/workspace.ts`, `apps/worker/src/processors/workflow.processor.ts`, `apps/worker/src/processors/support-analysis.processor.ts`, `packages/db/src/tenant-transaction.ts`, and `packages/db/src/repositories/workspace.repository.ts`
- [X] T161 [US4] Enforce server-side role permissions for analysis creation/editing, reply editing, review decisions, invitation management, role changes, and member removal in `apps/api/src/modules/analyses/routes.ts`, `apps/api/src/modules/approvals/routes.ts`, `apps/api/src/modules/workspaces/routes.ts`, `apps/api/src/modules/workspaces/service.ts`, and `apps/api/src/middleware/workspace.ts`
- [X] T162 [US4] Implement invitation creation with high-entropy single-use tokens, SHA-256-only persistence, normalized bound email/role, seven-day expiry, revocation, and one-time raw-token return in `apps/api/src/modules/workspaces/service.ts` and `packages/db/src/repositories/workspace.repository.ts`, citing [data-model.md](./data-model.md): `WorkspaceInvite.email`, `WorkspaceInvite.role`, `WorkspaceInvite.tokenHash`, `WorkspaceInvite.expiresAt`, and `WorkspaceInvite.revokedAt`
- [X] T163 [US4] Implement atomic invite acceptance that checks the authenticated email, invited role, expiry, revocation, and unused state before creating membership and consuming the invite in `apps/api/src/modules/workspaces/service.ts` and `packages/db/src/repositories/workspace.repository.ts`
- [X] T164 [US4] Implement Admin role changes and removals with a workspace-row lock, last-Admin guard, owner transfer where required by existing composite foreign keys, and immediate denial of subsequent API/job access in `apps/api/src/modules/workspaces/service.ts` and `packages/db/src/repositories/workspace.repository.ts`
- [X] T165 [US4] Implement workspace-scoped Team/member/invite endpoints, invite acceptance, role enforcement, and authorized-workspace listing for the switcher in `apps/api/src/modules/workspaces/routes.ts`, `apps/api/src/modules/workspaces/service.ts`, and `specs/001-workflow-automation/contracts/openapi.yaml`
- [X] T166 [US4] Preserve append-only reply decisions, enforce Reviewer/Admin authorization, and record deciding user/time per draft revision in `apps/api/src/modules/analyses/routes.ts` and `packages/db/src/repositories/support-analysis.repository.ts`, citing [data-model.md](./data-model.md): `ReplyDecision.revision`, `ReplyDecision.decision`, `ReplyDecision.decidedById`, and `ReplyDecision.decidedAt`
- [X] T167 [US4] Build the Team page with member roles, invitation creation/copy/revocation/acceptance, role changes, removals, and permission-aware loading/empty/error states in `apps/web/src/features/team/team-page.tsx`
- [X] T168 [US4] Build the membership-authorized workspace switcher integration and refresh selected-workspace state after invite acceptance; isolate stale Team responses across workspace switches in `apps/web/src/features/workspaces/workspace-panel.tsx` and `apps/web/src/features/team/team-page.tsx`

**Phase D code status**: T155–T156 and T158–T168 are complete with code-level test evidence. T157 remains unchecked: PostgreSQL/RLS isolation integration is unverified because migrations are intentionally unapplied and isolated services are not configured. The Phase D migration is additive and must not be applied to the shared database without explicit approval.

---

## Repository Prerequisite: npm to pnpm

**Status**: Implemented on `main` from `chore/pnpm-v2`; validation evidence is recorded in
the delivery summary.

- [X] T169 Port only the pnpm package-manager work from commit `a1e508e` onto current main: add `pnpm-workspace.yaml` and `pnpm-lock.yaml`, convert workspace dependencies to `workspace:*`, apply its approved build-script allowlist, update `.github/workflows/ci.yml` and package-manager commands in `package.json`, workspace manifests, `scripts/dev.mjs`, existing Dockerfiles, `vercel.json` web commands, and `specs/001-workflow-automation/quickstart.md`; do not port `apps/api/src/server.mjs`, its old API/runtime changes, or the old `vercel.json` API settings

**Independent Test**: A frozen pnpm install succeeds, approved build scripts run, CI uses pnpm, and typecheck/lint/tests/build pass without changing current-main API/worker entry points or Vercel API/worker settings.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 Setup**: No dependencies; starts immediately.
- **Phase 2 Foundational**: Depends on Phase 1 and blocks every user story.
- **User Story 2**: Depends on Phase 2 and is the authentication/workspace prerequisite for US1.
- **User Story 1**: Depends on Phase 2 and the completed US2 authentication, session, owner-authorization, and workspace-creation implementation.
- **User Story 3**: Depends on Phase 2 and shared workflow validation; can proceed in parallel with US1/US2 after foundation.
- **User Story 4**: Depends on execution, approval, and state foundations plus the relevant US1 implementation.
- **Polish**: Depends on all required user stories.
- **Phase 8 Cloudinary Verification**: Depends on T028 (Cloudinary adapter), T043 (document repository), T073 (deletion), and T104 (redaction); T111–T117 (mocked) can run in CI; T118 (real integration) requires opt-in credentials.
- **Phase A (Roadmap US1)**: Follows the existing auth/workspace baseline; its profile fields and registration behavior are prerequisites for the new user-facing flow.
- **Phase B (Roadmap US2)**: Depends on Phase A and the existing database/outbox/BullMQ/OpenRouter foundation; its registry, orchestration, handoffs, and tests are prerequisites for Phase C.
- **Phase C (Roadmap US3)**: Depends on Phases A and B plus existing document storage; adds the support dashboard and must preserve legacy workflow access.
- **Phase D (Roadmap US4)**: Depends on Phases A–C and adds membership authorization to existing owner-scoped access; shared database SQL requires explicit approval before application.
- **T169 pnpm migration**: Completed repository prerequisite before Phase A. Product phases still run A → B → C → D.

### User Story Dependencies

- **US2 (P1)**: Authentication/workspace prerequisite; must complete registration, login, session management, workspace creation/rename, and owner isolation before US1 begins.
- **US1 (P1)**: Core MVP document/process journey; can begin only after the completed US2 authentication and workspace boundary is available.
- **US3 (P2)**: Independently testable workflow editing and condition behavior; integrates with saved workflow entities.
- **US4 (P2)**: Independently testable history/approval/retry behavior after US1 execution infrastructure exists.
- **Roadmap US1–US4**: New phases A–D are deliberately sequential: registration/focus → agent foundation → support flow/dashboard → team workspace. Each later phase depends on the preceding phase's accepted behavior and persistence boundary.

### Within Each User Story

- Tests first, then repositories/shared data behavior, services/endpoints/tools, UI, and integration verification.
- Database and shared foundation tasks precede story-specific endpoints and UI.
- Complete each story checkpoint before calling it done.

---

## Parallel Opportunities

- Phase 1 scaffolds for web, API, worker, shared, and db can proceed in parallel after the root workspace exists.
- Phase 2 database RLS tests, shared schema tests, API security tests, adapter tests, and worker tests can proceed in parallel once their respective foundations exist.
- After Phase 2, US2 must complete before US1 begins; US3 can proceed in parallel with US2 once shared graph validation exists.
- Under the new roadmap, Phase A tests and schemas may proceed in parallel; Phase B tests for validation, tools, quotas, and isolation may proceed in parallel; Phase C API, worker, and UI tests may proceed in parallel; Phase D role, invitation, RLS, and UI tests may proceed in parallel. Implementations remain gated by their phase's tests, and phase order A → B → C → D is not parallelizable.
- Within US1, document repositories/processors, proposal logic, report tools, and web UI are parallelizable after foundational contracts.
- Within US2, auth repositories/endpoints and workspace UI can proceed in parallel after tenant middleware.
- Within US4, execution history and approval repositories/endpoints/UI can proceed in parallel after state entities exist.
- Phase 8 T111–T117 are independently parallelizable mocked tests; T118 runs sequentially after all mocked tests pass.

---

## Parallel Example: User Story 1

```text
T039 Contract tests
T040 Document parser integration tests
T041 Proposal validation tests
T043-T046 Document/workflow/execution/report repositories
T048-T050 PDF/DOCX/TXT processors
T060-T062 Web document, workflow, execution, and report UI
```

---

## Parallel Example: User Story 2

```text
T064 Auth/workspace contract tests
T065 Cross-workspace isolation tests
T067 Auth repository
T068 Workspace repository
T075 Auth/workspace UI
```

---

## Implementation Strategy

### MVP First

1. Complete Phases 1 and 2.
2. Complete User Story 2 first to establish registration, login, session management, creator-owned workspaces, and owner isolation.
3. Complete User Story 1 after the US2 checkpoint to deliver the authenticated document-to-report workflow.
4. Validate the US1/US2 integrated journey independently.
5. Stop and demo the MVP before P2 stories.

### Incremental Delivery

1. Add US3 for visual editing and reusable conditional workflows.
2. Add US4 for execution history, approvals, safe retry, and review.
3. Complete Polish, security, performance, and acceptance validation.
4. Complete Phase 8 Cloudinary verification (mocked T111–T117 in CI; opt-in T118 with real credentials).

### Parallel Team Strategy

1. One team completes Setup and Foundational.
2. Complete the US2 authentication/workspace checkpoint before starting US1 document execution.
3. Add separate developers for US3 and US4 after shared foundations are stable.
4. Each completed story ends at its checkpoint before remaining work continues.

---

## Notes

- [P] tasks affect different files or isolated concerns and have no dependency on incomplete tasks.
- [USn] labels appear only in user-story phases.
- Setup and Foundational tasks do not have story labels.
- Every task starts with `- [ ]` or `- [X]`, a sequential `T` ID, and an exact or scoped file path.
- Constrained fields cite `data-model.md` with the exact `Entity.field` name.
- No implementation code is created by this task-generation step.
- T001–T118 preserve the historical workflow-automation task record and completion evidence. T119–T139 (Phases A and B) are complete. In Phase C, T140–T142 and T144–T154 are complete; T143 isolated-database testing remains unchecked. In Phase D, T155–T156 and T158–T168 are complete; T157 database-backed RLS/integration testing remains unchecked.
- T169 records the pnpm migration; its completed status is supported by the frozen install and validation results from this branch.
- Storage migration note: the project migrated from a private S3-compatible object store (formerly configured via `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_REGION`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY`, `OBJECT_STORAGE_SECRET_KEY`) to Cloudinary (configured via `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_SIGNED_URL_TTL_SECONDS`, `DOCUMENT_MAX_BYTES`). Any remaining `OBJECT_STORAGE_*` references in source or test files are outdated and must be replaced. The old `sourceObjectKey` / `textObjectKey` database fields have been replaced by `sourcePublicId` / `textPublicId` (and their associated `resourceType`, `deliveryType`, `format` fields). The 4,000,000-byte Vercel request-body limit is the effective upload maximum; the worker's larger parser capacity does not increase it.
