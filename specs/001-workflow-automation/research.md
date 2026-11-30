# Research & Design Decisions

## Context

The existing repository uses pnpm workspaces and contains a TypeScript
application: Next.js web, Express API, BullMQ worker, Prisma/Neon, Upstash Redis,
Cloudinary, OpenRouter, and React Flow. This update extends the current
implementation; documentation is not treated as proof of behavior. The
inspected source is the baseline for the phased roadmap.

## Decisions

### Monorepo and service boundaries

- **Decision**: Retain the existing TypeScript monorepo boundaries: a Next.js
  web app, one Express API, one BullMQ worker, and the existing shared Zod and
  Prisma packages. Use pnpm workspaces as the package manager.
- **Rationale**: The existing browser, synchronous API operations, and durable
  document/workflow jobs have distinct runtime needs. A single API and worker
  avoid turning MVP domains into separate services while preserving a deployable
  boundary for queued execution.
- **Alternatives considered**: Rewriting the app, moving the API/worker into the
  web runtime, or splitting domains into new services would discard working
  code or add operational complexity without a product need.
- **Web/API boundary**: Route browser `/api/v1/*` traffic to Express through a
  same-origin proxy. Next.js owns presentation only; Express owns authentication,
  authorization, persistence, uploads, AI requests, and queue publication.

### Package-manager migration

- **Decision**: Migrate the repository from npm to pnpm 12.24.0.
- **Scope**: Port only the pnpm workspace file, `workspace:*` dependencies,
  allowed build-script configuration, CI workflow, and command updates from
  commit `a1e508e`. Do not port its old `server.mjs`, runtime changes, or
  `vercel.json` API settings. Preserve the current-main API/worker entry points
  and deployment configuration. Add a pnpm lockfile and CI workflow, and
  update package-manager commands in the repository.
- **Validation**: Verify a frozen pnpm install and the repository's typecheck,
  lint, test, and build commands. These results validate the package-manager
  migration, not the unimplemented roadmap phases.

### TypeScript contracts and validation

- **Decision**: Enable TypeScript `strict` mode in every application and
  package. Define shared Zod schemas in `packages/shared`; derive TypeScript
  types from those schemas and use them on the client and server. Add
  `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and a lint rule
  rejecting `any`; any exception requires a nearby documented justification.
- **Rationale**: Runtime data from browsers, object storage, queues, and AI is
  untrusted regardless of compile-time types. A shared runtime schema keeps
  validation authoritative and minimizes contract drift.
- **Alternatives considered**: Duplicated frontend/backend interfaces and
  generated AI types alone do not validate network or model responses.
- **Sources**: [Zod](https://zod.dev/) describes TypeScript-first runtime
  validation and static type inference.

### Workspace isolation and database access

- **Decision**: Preserve the existing transaction-local `userId` and verified
  `workspaceId`, workspace-scoped repositories, and default-deny RLS. The
  Phase D code checks active membership and role in server middleware,
  repositories, and workers. Its additive migration replaces owner-only RLS
  predicates without removing tenant scoping or the separate migration role.
  The migration is unapplied, so live database/RLS behavior remains unverified.
  Add composite workspace foreign keys so rows cannot refer across tenants.
- **Rationale**: Application predicates provide clear domain authorization;
  RLS limits damage from an accidentally unscoped query. PostgreSQL documents
  default-deny behavior when RLS is enabled without an applicable policy and
  notes that table owners normally bypass policies, so the runtime role must be
  distinct from the migration owner.
- **Connection handling**: Keep existing Neon runtime/migration connection
  separation. Tenant context remains transaction-local. Any new membership RLS
  policy requires isolated integration tests before production use.
- **Alternatives considered**: Application filtering alone is weaker against a
  missed predicate. A database role per workspace is not practical for dynamic
  user-created workspaces.
- **Sources**: [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html),
  [Neon connection pooling](https://neon.com/docs/connect/connection-pooling),
  [Prisma transactions](https://www.prisma.io/docs/orm/fundamentals/transactions),
  and [Prisma database connections](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections).

### Authentication and sessions

- **Decision**: Preserve the implemented email/password authentication,
  Argon2id password hashing, short-lived access and rotating refresh JWTs in
  `HttpOnly`, `Secure`, `SameSite=Lax` cookies, refresh-token hashes, and
  origin/CSRF checks. Phase A added first/last name and changed registration to
  create the account without issuing cookies; successful registration directs
  the user to login. Phase D maps the workspace owner to Admin and adds
  membership roles.
- **Rationale**: This supplies the registration and sign-in flows without
  introducing an unspecified identity provider. OWASP recommends adaptive
  password hashing and high-entropy session identifiers with secure cookie
  protections.
- **Alternatives considered**: Do not replace the current auth/session design
  or add an external identity provider. Invitations are copyable links and do
  not require an email service.
- **Sources**: [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
  and [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

### Document storage and removal

- **Decision**: Retain the existing private Cloudinary integration. The API
  forwards raw file bytes server-side; authenticated signed URLs and scoped
  public IDs are used for access and deletion. Validate content signatures and
  parse results server-side; never trust browser MIME type or filename.
- **Rationale**: Cloudinary, its private asset configuration, and the API/worker
  adapters are already implemented and are explicitly retained by the
  constraints. Do not replace them with S3, presigned browser uploads, or a new
  storage service.
- **Removal behavior**: Revoke access immediately in the database, remove
  report/proposal content and extracted text, then delete source and derived
  objects through a retryable outbox event. Preserve only content-free run
  status and error metadata as required by the spec.
- **Upload cap**: Enforce 4,000,000 bytes end to end because Vercel limits the
  request body to that size. The checked-in shared schema/config enforce this
  limit while the worker parser accepts larger files; parser capacity does not
  increase what can pass through Vercel. Phase C aligns all enforcement and
  messaging to 4,000,000 bytes.

### Document text extraction

- **Decision**: Use PDF.js (`pdfjs-dist`) to extract a PDF text layer and
  determine its native page count. Use Mammoth's raw-text extraction for DOCX;
  do not convert uploaded DOCX to HTML or render embedded images. Decode TXT as
  UTF-8 and reject invalid/unreadable content. Run all parsers in the isolated
  worker with CPU, memory, archive expansion, and wall-clock limits.
- **Page limit mapping**: PDF files are limited by native page count to 100.
  DOCX and TXT do not have a stable page count without imposing a renderer, so
  apply a fixed 300,000-Unicode-code-point extracted-text budget as the product
  equivalent of the 100-page limit. Validate this budget against the
  representative document set before release.
- **Rationale**: PDF.js provides PDF parsing/text extraction; Mammoth exposes
  raw-text extraction and warns that it does not sanitize source documents.
  Using raw text avoids rendering untrusted DOCX markup as HTML. No OCR is
  added to the MVP.
- **Alternatives considered**: Rendering every DOCX/TXT through a headless
  office suite would add a large runtime and still require choosing page
  layout rules for plain text. OCR is outside the stated MVP.
- **Sources**: [PDF.js](https://mozilla.github.io/pdf.js/) and
  [Mammoth raw text and security notes](https://raw.githubusercontent.com/mwilliamson/mammoth.js/master/README.md).

### AI workflow generation and tool execution

- **Decision**: Keep the existing server-side OpenRouter adapter and use only
  free models. Preserve strict JSON Schema output and Zod validation. Retain
  production `data_collection: "deny"` and ZDR routing; fail closed if a free
  model cannot satisfy those settings. Compatibility is not established by
  source inspection or mock tests.
- **Tool policy**: Maintain a typed, server-owned registry of document-analysis
  and report actions with Zod argument schemas, idempotency metadata, and
  approval classification. A model tool call is a request, not execution
  authority. The server validates the tool name, arguments, workspace/document
  ownership, current workflow state, and approval requirement before running a
  handler. No `eval`, generated code, arbitrary network access, SQL, shell, or
  dynamically registered tools are allowed.
- **Agent and tool policy**: Agent definitions are static code-owned contracts;
  structured plan output may reference only registered agents and explicit
  dependencies. The application validates every input/output. Research gets
  approved knowledge only, Response drafts only, and Reporting flags failures.
  Tools have strict schemas, authorization, and timeouts. Never execute
  model-generated code or allow shell, arbitrary network, SQL, or dynamic
  registration.
- **Quota policy**: Enforce a shared provider-key budget of 20 calls per
  rolling minute and 50 per UTC day using existing Redis. Limit each execution
  to 5 calls, plans to 4 tasks/depth 3, and one retry per task. Batch related
  inputs; handle 429 within the remaining call budget or surface a clear
  retryable error. Existing per-user/hour API limits are not a provider-wide
  quota.
- **Privacy status**: `.env.example` selects a free model and leaves the
  non-ZDR and data-collection exceptions disabled. Production rejects those
  exceptions. The opt-in live test is present but no live test was run during
  inspection; therefore AI compatibility with the production privacy policy
  remains unknown. Do not change production settings to make it work.
- **Alternatives considered**: Parsing free-form text is less reliable.
  Automatically executing a general agent SDK loop would obscure policy
  checkpoints; keep the loop bounded and server-controlled instead.
- **Sources**: [OpenRouter structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs),
  [OpenRouter client tools](https://openrouter.ai/docs/guides/features/tool-calling),
  and [OpenRouter provider routing](https://openrouter.ai/docs/guides/routing/provider-selection).

### Durable workflow execution

- **Decision**: Persist execution and step state in PostgreSQL; treat Redis and
  BullMQ as delivery/coordination, not the source of truth. Create an execution
  and its outbox event in one database transaction. An outbox dispatcher
  publishes a job containing identifiers only. Workers reload and authorize
  persisted state, then execute the saved workflow snapshot sequentially.
- **Retries and approvals**: Store each step transition/attempt before moving
  forward. Use stable BullMQ job IDs plus database idempotency constraints;
  handlers declare whether retry is safe. Retry only transient failures with
  bounded exponential backoff and jitter. Permanent validation/policy failures
  are terminal. On report replacement, persist a pending proposal and approval,
  set the execution to `waiting_approval`, and finish the queue job. An
  approval decision creates an outbox continuation job; the worker does not
  hold a Redis job lock while waiting for a person.
- **Rationale**: BullMQ documents retries, job IDs, stalled-job recovery, and
  idempotent processors. The outbox closes the database-commit/Redis-publish
  gap; the database state allows a duplicate or recovered queue job to resume
  without repeating completed steps.
- **Alternatives considered**: Keeping a worker job active while waiting for
  approval wastes concurrency and risks stalled-job recovery. Enqueuing without
  an outbox can lose or duplicate work across a crash.
- **Sources**: [BullMQ idempotent jobs](https://docs.bullmq.io/patterns/idempotent-jobs),
  [retries](https://docs.bullmq.io/guide/retrying-failing-jobs),
  [stalled jobs](https://docs.bullmq.io/guide/jobs/stalled),
  and [job IDs](https://docs.bullmq.io/guide/jobs/job-ids).

### Workflow builder, API, and tests

- **Decision**: The React Flow canvas is a client-side editor for a versioned
  graph definition; it is not the execution engine or a trust boundary.
  Serialize node IDs, approved node kinds, typed configuration, branch-labelled
  edges, and layout positions. Validate the graph on both client and server;
  only the server-validated graph can be saved or run. Use a directed acyclic
  graph with bounded nodes, no user-authored code, and explicit true/false
  condition edges.
- **API contract**: Keep endpoint schemas in shared Zod definitions and publish
  the versioned REST surface as OpenAPI. Use workspace-scoped endpoints,
  same-origin session cookies, stable error codes, optimistic workflow revision
  checks, and an `Idempotency-Key` for run creation.
- **Testing**: Vitest covers pure schemas, graph validation, state transitions,
  and tool policy. Supertest exercises the Express app and auth/error contract.
  Integration tests use separately provisioned non-production PostgreSQL,
  Redis, and Cloudinary resources. AI responses are deterministic fixtures
  in tests; a small opt-in evaluation set measures model output quality
  without making unit tests depend on a live provider.
- **Rationale**: React Flow models nodes and edges for interactive graph
  editing; Zod validates untrusted runtime values and infers TypeScript types.
  Vitest supports the TypeScript test workflow and Supertest exercises Node
  HTTP servers without requiring a separately launched listener.
- **Sources**: [React Flow quick start](https://reactflow.dev/learn),
  [Next.js rewrites](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites),
  [Zod](https://zod.dev/), [Vitest](https://vitest.dev/guide/),
  [Supertest](https://github.com/forwardemail/supertest#readme),
  and [npm workspaces](https://docs.npmjs.com/cli/using-npm/workspaces).

## Explicit Product Boundaries

- Support PDF, DOCX, and TXT files up to 4,000,000 bytes per request and 100
  native PDF pages; enforce any stricter Cloudinary account limit. The worker's
  larger parser capacity does not raise the Vercel request-body limit.
- Phase C handles complaint/FAQ analysis and creates drafts/reports only.
  Agents never send replies, connect to external customer systems, use open-web
  research, or run user/model-supplied code.
- Phase D implements team roles and invitations without adding email service;
  invitations are copyable, single-use, expiring links bound to email/role.
- Store only sanitized execution metadata in logs. Keep the current production
  OpenRouter privacy policy; free-model/strict-JSON compatibility with that
  policy is unverified until a permitted live test.
- No production availability or concurrency SLA is specified. Measure capacity
  against the new user-visible success criteria before setting deployment
  targets.
