# Data Model: Workflow Automation MVP

## Conventions

- Use UUID primary keys and UTC timestamps.
- Every workspace-owned row carries `workspaceId`. All reads and writes pass
  through a workspace-scoped repository and a transaction-local RLS context.
  Active membership and role authorization are checked server-side; RLS retains
  the workspace tenant boundary. The membership migration is additive and has
  not been applied, so database-backed RLS behavior is not yet verified.
- Store file bytes, extracted text, and typed intermediate artifacts as private
  Cloudinary assets; store verified metadata and scoped Cloudinary public IDs in
  PostgreSQL. The API and worker access assets through the existing authenticated
  storage adapter.
- Persist workflow definitions and execution snapshots as versioned JSON, but
  validate both with the shared Zod schema before use.
- Logs, queue payloads, and step output metadata MUST NOT contain document text,
  report content, passwords, JWTs, refresh tokens, or provider secrets.

## Entities

### User

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Primary key |
| `firstName` | text? | Nullable only for legacy accounts; required for new registrations; trimmed, 1–50 characters; Unicode names are accepted |
| `lastName` | text? | Nullable only for legacy accounts; required for new registrations; trimmed, 1–50 characters; Unicode names are accepted |
| `email` | text | Required, normalized to lowercase, unique |
| `passwordHash` | text | Argon2id hash; never return in API responses |
| `createdAt`, `updatedAt` | timestamptz | Audit timestamps |

### RefreshToken

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Primary key (`jti` claim of the refresh JWT) |
| `userId` | UUID | Foreign key to `User` |
| `familyId` | UUID | Rotation family identifier; all tokens in the family are revoked on reuse detection |
| `tokenHash` | text | Unique SHA-256 hash of the refresh JWT |
| `expiresAt` | timestamptz | Required (7–30 days) |
| `revokedAt` | timestamptz? | Set on rotation, logout, or reuse revocation |
| `replacedBy` | UUID? | Next `RefreshToken.id` in the rotation chain |
| `createdAt` | timestamptz | Token creation time |

### Workspace

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Primary key |
| `ownerId` | UUID | Legacy ownership and relation key; maps to an Admin membership |
| `name` | text | Required; Admin may rename |
| `createdAt`, `updatedAt` | timestamptz | Audit timestamps |

`WorkspaceMember` is the authorization source after Phase D. An Admin owner
may transfer the legacy `ownerId` to another Admin before demotion or removal
because existing composite foreign keys still refer to that owner field.

### Document

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Primary key |
| `workspaceId` | UUID | Required tenant key |
| `uploadedById` | UUID | Legacy owner-bound relation retained for additive migration compatibility |
| `uploadedByUserId` | UUID | Authenticated member who actually uploaded the file |
| `originalName` | text | Display metadata only; never used as object key |
| `mediaType` | enum | `pdf`, `docx`, or `txt`, verified from file content |
| `byteSize` | integer | 1 through 4,000,000 bytes; Vercel request-body limit |
| `pageCount` | integer? | Native PDF count; maximum 100 |
| `textCharacterCount` | integer? | Extracted Unicode code points; DOCX/TXT maximum 300,000 |
| `sourcePublicId` | text | Workspace-scoped private Cloudinary asset identifier |
| `sourceResourceType`, `sourceDeliveryType`, `sourceFormat` | text | Verified Cloudinary asset metadata |
| `textPublicId` | text? | Private extracted-text asset; deleted with source |
| `textResourceType`, `textDeliveryType`, `textFormat` | text? | Extracted-text asset metadata |
| `checksum` | text? | Verified content digest; null until upload validation succeeds |
| `status` | enum | `uploading`, `validating`, `ready`, `failed`, `deleting` |
| `failureCode` | text? | Sanitized parse/validation failure |
| `createdAt`, `updatedAt` | timestamptz | Audit timestamps |

### Workflow

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Primary key |
| `workspaceId` | UUID | Required tenant key |
| `name` | text | User-visible workflow name |
| `revision` | integer | Incremented on each accepted edit |
| `definitionVersion` | integer | Version of the graph schema |
| `definition` | JSONB | React Flow layout plus executable nodes/edges; no document text |
| `status` | enum | `active`, `archived` |
| `createdAt`, `updatedAt` | timestamptz | Audit timestamps |

### Execution

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Primary key |
| `workspaceId` | UUID | Required tenant key |
| `workflowId` | UUID | Workspace-scoped foreign key |
| `createdById` | UUID | Legacy owner-bound relation retained for additive migration compatibility |
| `startedById` | UUID | Authenticated member who actually started the run |
| `documentId` | UUID? | Set null when source document is removed |
| `workflowRevision` | integer | Revision used for this run |
| `workflowSnapshot` | JSONB | Immutable validated graph; contains no document content |
| `idempotencyKey` | text | Client retry key; unique per workspace and creator |
| `status` | enum | `queued`, `running`, `waiting_approval`, `succeeded`, `failed`, `cancelled` |
| `startedAt`, `finishedAt` | timestamptz? | Execution timing |
| `errorCode`, `errorMessage` | text? | Sanitized, content-free terminal error |
| `createdAt` | timestamptz | Run creation time |

### ExecutionStep and StepAttempt

`ExecutionStep` has one row per workflow node in a run: `id`, `workspaceId`,
`executionId`, `nodeId`, `actionType`, current `status`, and timestamps. Enforce
uniqueness on `(executionId, nodeId)`.

`StepAttempt` has one row per attempt: `id`, `workspaceId`, `executionStepId`,
`attemptNumber`, `status`, `startedAt`, `finishedAt`, `errorCode`, and
sanitized `errorMessage`. Enforce uniqueness on
`(executionStepId, attemptNumber)`. Do not persist AI output or document text
in these records.

### ExecutionArtifact

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Primary key |
| `workspaceId` | UUID | Required tenant key |
| `executionId` | UUID | Workspace-scoped execution reference |
| `executionStepId` | UUID | Workspace-scoped step reference; one artifact per step |
| `sourceDocumentId` | UUID? | Source document; retained until artifact cleanup completes |
| `publicId` | text | Private Cloudinary artifact identifier; never returned to clients |
| `resourceType`, `deliveryType`, `format` | text | Cloudinary metadata needed for authenticated retrieval/deletion |
| `createdAt` | timestamptz | Artifact creation time |

The asset contains only the validated output needed by downstream steps.
PostgreSQL stores no artifact content. Workers write a private Cloudinary asset
first, then persist its reference with the successful step transition in one
transaction. Recovery loads the referenced artifact for completed steps and
never reruns them. Artifacts remain available while an execution is running or
waiting for approval, then are deleted through an outbox event after the
execution becomes terminal. Document deletion also schedules cleanup and keeps
the document in `deleting` state until its artifacts and source objects have
been removed.

### ExecutionEvent

Append-only status/event metadata: `id`, `workspaceId`, `executionId`,
`executionStepId?`, `eventType`, `safeDetails` JSONB, and `createdAt`.
`safeDetails` is allowlisted (state, safe error code, attempt number, elapsed
time); it cannot contain prompts, document/report content, credentials, or
arbitrary provider responses.

### Report

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Primary key |
| `workspaceId` | UUID | Required tenant key |
| `sourceDocumentId` | UUID | Required source; cascade content deletion with document |
| `sourceExecutionId` | UUID | Execution that created the current report |
| `title` | text | User-visible title |
| `content` | JSONB | Validated report sections; private workspace data |
| `revision` | integer | Incremented only on an approved replacement |
| `createdAt`, `updatedAt` | timestamptz | Audit timestamps |

### Approval and PendingReport

`Approval` records `id`, `workspaceId`, `executionId`, `executionStepId`,
`actionType` (`replace_report`), `targetReportId`, `expectedReportRevision`,
`status` (`pending`, `approved`, `rejected`, `cancelled`), `requestedAt`,
`decidedAt?`, `decidedById?`, and `decidedByUserId?`. `decidedById` is the
legacy owner-bound relation; `decidedByUserId` records the actual actor.
Enforce one approval per sensitive step.
`workspaceId`, `actionType`, `targetReportId`, and `expectedReportRevision`
form the immutable scope of the approval. Reviewer and Admin roles may retrieve
details or decide it; Member roles cannot read pending proposed report content.

`PendingReport` holds proposed replacement content separately from the current
`Report`: `id`, `workspaceId`, `approvalId`, `reportId`, `sourceDocumentId`,
`expectedReportRevision`, `proposedContent`, and `createdAt`. It is visible only
through the owner-authorized approval detail flow while the approval is pending.
Its `workspaceId`, `reportId`, and `expectedReportRevision` MUST match the
linked `Approval.workspaceId`, `Approval.targetReportId`, and
`Approval.expectedReportRevision`. The proposed content is returned only by
the approval detail endpoint, never by the approval list. It is deleted on
approval, rejection, cancellation, or source-document removal.

### OutboxEvent

The outbox is a private infrastructure table with `id`, `eventType`,
`aggregateId`, minimal identifier-only `payload`, `createdAt`, `publishedAt?`,
and `attemptCount`. Enforce a unique event key for deduplication. It contains no
workspace content. A dispatcher publishes pending events to BullMQ and marks
them published; duplicate delivery is safe.

## Additive Entities for Phases B–D

Agent execution/task, Phase C support-analysis, and Phase D
membership/invitation entities are represented in the Prisma schema and
application code. Their additive migrations have not been applied;
database-backed RLS behavior remains unverified. Agent definitions are
code-owned; each migration is additive, and its complete SQL must be shown and
explicitly approved before application to the shared database.

### AgentDefinition (code registry)

Agent definitions are registered in application code, not stored as editable
database instructions. Each definition has a stable `id`, `name`, `role`,
versioned `instructions`, Zod `inputSchema` and `outputSchema`, an explicit
list of `allowedToolIds`, and `status` (`enabled` or `disabled`). Errors and
structured logs use task/execution IDs and sanitized codes, never prompts,
document content, outputs, or credentials.

### AgentExecution

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Primary key; execution ID used by handoffs and queue jobs |
| `workspaceId` | UUID | Required tenant key |
| `createdById` | UUID | User authorized for the workspace |
| `goal` | text | Bounded user-supplied goal; private workspace data |
| `plan` | JSONB | Validated plan snapshot containing registered agent IDs and dependencies only |
| `status` | enum | `queued`, `running`, `succeeded`, `partial`, `failed`, `cancelled` |
| `errorCode` | text? | Sanitized execution-level error |
| `aiCallCount` | integer | 0–5 provider HTTP requests reserved for this execution |
| `createdAt`, `updatedAt` | timestamptz | Execution timing |

### AgentTask (durable handoff)

| Field | Type | Constraints / purpose |
|---|---|---|
| `id` | UUID | Task/handoff ID |
| `workspaceId` | UUID | Required tenant key |
| `executionId` | UUID | Same-workspace `AgentExecution` |
| `agentId` | text | Must resolve to an enabled registered agent |
| `input` | JSONB | Persisted validated input; private workspace data |
| `status` | enum | `pending`, `ready`, `running`, `succeeded`, `failed`, `blocked`, `skipped` |
| `output` | JSONB? | Present only after output-schema validation; private workspace data |
| `errorCode` | text? | Sanitized failure code; no raw provider response |
| `retryCount` | integer | Non-negative and bounded by execution policy |
| `createdAt`, `updatedAt` | timestamptz | Handoff lifecycle |

`AgentTaskDependency` links one task to a predecessor task. Both rows MUST
share the same workspace and execution; reject self-dependencies and cycles.
Persist task dependencies separately rather than accepting model-provided SQL
or executable expressions. The existing PostgreSQL outbox and BullMQ
infrastructure carry identifier-only jobs; Redis remains delivery, not state.
An accepted plan has at most four tasks and three dependency levels; one task
is reserved for Reporting so incomplete or failed work is summarized.

### WorkspaceMember and WorkspaceInvite

`WorkspaceMember` contains `workspaceId`, `userId`, role (`admin`, `member`,
`reviewer`), and timestamps, unique on `(workspaceId, userId)`. The existing
`Workspace.ownerId` is retained and maps to Admin. The unapplied migration
backfills the owner as an Admin; server authorization uses active membership,
and RLS policies deny requests without it.

`WorkspaceInvite` contains `id`, `workspaceId`, normalized `email`, requested
role, unique `tokenHash`, `expiresAt`, optional `revokedAt`/`usedAt`,
`createdById`, and `createdAt`. Store only the hash of a high-entropy token.
Acceptance atomically checks expiry, revocation, unused state, and matching
authenticated email before creating membership and marking the invite used.
The raw copyable URL is returned once to an Admin; no email service is needed.
Only Admins can issue/revoke invites or change/remove members. An atomic guard
prevents demoting/removing the final Admin.

### SupportAnalysis, AnalysisSource, SupportReport, ReplyDraft, ReplyDecision

`SupportAnalysis` stores `id`, `workspaceId`, `createdById`, bounded `goal`,
`status`, linked agent execution, and timestamps. `AnalysisSource` stores
`workspaceId`, `analysisId`, `documentId`, and `role` (`complaint` or `faq`);
composite foreign keys prevent cross-workspace references.

`SupportReport` stores `workspaceId`, `analysisId`, validated `findings`,
`incompleteTasks`, `failedTasks`, and timestamps. `ReplyDraft` stores
`workspaceId`, `analysisId`, editable proposed `content`, validated FAQ
`evidence` references, `revision`, `status` (`draft`, `approved`, `rejected`),
and timestamps. Neither model represents a send action.

`ReplyDecision` is append-only and stores `workspaceId`, `replyDraftId`,
`revision`, decision (`approved` or `rejected`), `decidedById`, and
`decidedAt`. Enforce same-workspace relations and one decision per draft
revision. Server permissions require Member or Admin to edit drafts and
Reviewer or Admin to decide them; all content remains workspace-scoped.

## Relationships and Tenant Integrity

- `User 1—N Session` and `User 1—N Workspace`.
- `Workspace 1—N Document, Workflow, Execution, Report, Approval, and
  ExecutionEvent`.
- Implemented in code: `Workspace 1—N AgentExecution, SupportAnalysis,
  SupportReport, ReplyDraft, ReplyDecision, WorkspaceMember, and WorkspaceInvite`.
  The Phase D migration remains unapplied.
- Implemented: `AgentExecution 1—N AgentTask`; `AgentTaskDependency` links
  tasks only within the same execution/workspace; `SupportAnalysis 1—N
  AnalysisSource, SupportReport, and ReplyDraft`; each reply revision may have
  one immutable `ReplyDecision`.
- `Workflow 1—N Execution`; each execution keeps an immutable graph snapshot.
- `Execution 1—N ExecutionStep 1—N StepAttempt`.
- `ExecutionStep 1—0..1 ExecutionArtifact`; an artifact is scoped to the same
  workspace and execution as its step.
- `ExecutionStep 1—0..1 Approval`; a replacement approval may have one
  `PendingReport`.
- `Document 1—N Execution` (nullable reference) and `Document 1—N Report`.
- Add composite unique keys on `(workspaceId, id)` and composite foreign keys
  for workspace-owned relations. A relation with a mismatched workspace must
  fail at the database boundary.
- Apply RLS to every workspace-owned table. Workspace policies use
  transaction-local `app.workspace_id` and the current `app.user_id`'s active
  membership predicate. The migration is additive and has not been applied;
  database-backed behavior remains unverified.

## Validation and Indexes

- Parse workflow `definition` using the shared discriminated Zod schema:
  reject unknown action kinds, unknown fields, invalid config, dangling edges,
  duplicate IDs, cycles, invalid condition branches, more than 25 nodes, or
  more than 60 edges. Require one root, all nodes reachable from it, and
  condition nodes with exactly one `true` and one `false` outgoing edge.
  Conditions use a fixed operator set; they never evaluate JavaScript or
  expressions.
- Check file signature and size independently of browser MIME/extension.
  Enforce the 4,000,000-byte Vercel request-body limit, 100 native PDF pages,
  and a 300,000-character extracted-text
  limit for DOCX/TXT; fail scanned/no-text, encrypted, corrupt, and unsupported
  files with stable error codes.
- Validate AI structured output with the same workflow/report schemas before
  returning a proposal or persisting content.
- Index normalized `User.email`; `(ownerId, createdAt)` on workspaces;
  `(workspaceId, updatedAt)` on workflows; `(workspaceId, createdAt)` on
  documents, reports, and executions; `(workspaceId, status, createdAt)` on
  executions and approvals; and all relation foreign keys.
- Unique constraints: session token hash, `(workspaceId, createdById,
  idempotencyKey)`, one current report per `(workspaceId, sourceExecutionId)`,
  `(executionId, nodeId)`, `(executionStepId, attemptNumber)`, one artifact per
  `(workspaceId, executionStepId)`, and approval per execution step.

## Lifecycle and Deletion

- **Document**: `uploading → validating → ready | failed`; removal immediately
  changes it to `deleting` and denies all new access/runs. In one database
  transaction, delete linked reports and pending report content, cancel
  pending approvals, detach execution document references, and emit an object
  deletion outbox event. The worker retries source/text object deletion and
  then purges the document metadata. Retain only content-free execution and
  error status.
- **Execution**: `queued → running → succeeded | failed | cancelled`; a
  sensitive replacement changes it to `waiting_approval → running` after
  approval or `cancelled` after rejection. A deleted source cancels a waiting
  approval and prevents late worker results from being persisted.
- **Step**: `pending → running → succeeded | failed | skipped`; a sensitive
  replacement can be `waiting_approval`. Retrying a failed safe step creates a
  new `StepAttempt`; completed steps are not rerun. Its `ExecutionArtifact`
  remains available to downstream steps until the execution reaches a terminal
  state.
- **Approval**: `pending → approved | rejected | cancelled`. Detail retrieval
  and decisions require Reviewer or Admin membership; decisions are one-time
  and recorded. Approval
  locks or otherwise atomically guards the target report and verifies
  `Report.revision` equals `Approval.expectedReportRevision` and
  `PendingReport.expectedReportRevision` before replacing content and incrementing
  the report revision. A stale revision returns a conflict, cancels the approval
  and execution, discards pending content, and leaves the report unchanged.
  Rejection likewise discards the proposal and cancels the execution.
- **AgentTask**: `pending → ready → running → succeeded | failed`; unmet or
  failed dependencies remain blocked, and bounded retry updates the same
  handoff's retry count without re-running succeeded dependencies.
- **WorkspaceMember / WorkspaceInvite**: membership role is one of Admin,
  Member, Reviewer; an invite transitions `active → used | revoked | expired`
  exactly once. Authorization is checked on every request and job execution.
- **ReplyDraft / ReplyDecision**: edits create a new draft revision; a
  Reviewer/Admin decision applies to that revision and is immutable. A later
  edit requires a new decision.
