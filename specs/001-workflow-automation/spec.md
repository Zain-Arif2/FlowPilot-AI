# Feature Specification: Multi-Agent Support Analysis

**Feature Branch**: `001-workflow-automation`

**Created**: 2026-11-24

**Updated**: 2026-11-27

**Status**: Draft

**Input**: Evolve the existing FlowPilot AI product into a small-business customer-support analysis service, founded on bounded multi-agent orchestration. Users upload complaints and an FAQ, state a goal, review findings and draft replies with FAQ evidence, and a human approves before use. Preserve existing workflow automation under Advanced.

## Clarifications

### Session 2026-11-24

- Q: Should MVP workspaces support inviting additional users, or be limited to their creator? → A: Creator-only workspaces for the MVP.
- Q: When a user removes an uploaded document, what should happen to reports and execution history derived from it? → A: Delete the source document and report content; retain only non-content run status and error metadata.
- Q: Since external sharing is outside the MVP, which supported action should demonstrate the approval gate for sensitive work? → A: Require approval before replacing an existing report in the workspace.

### Session 2026-11-27

- The 2026-11-24 creator-only and workflow-builder decisions describe the original MVP and are superseded for the new roadmap by Phase D team workspaces and Phase C's support-analysis path. Existing workflow features remain available under Advanced.
- Phase order is fixed: A. Registration and focus fixes; B. Agent foundation; C. Customer support flow and simple dashboard; D. Team workspace.
- Human approval is required for customer reply drafts; replies are never sent by an agent.
- Existing production privacy settings are not to be weakened. Free-model compatibility with those settings is unverified until tested.

### Session 2026-11-30

- Phases A–D are implemented in code on their phase branches; Phase D is being
  validated on `feat/phase-d`. Phase B–D additive migrations remain unapplied,
  so database-backed RLS is not yet verified.
- Workspace authorization now uses active Admin/Member/Reviewer membership.
  The original owner-only wording below is retained as historical context, not
  as the current Phase D policy.

## Existing Workflow Stories Retained Under Advanced

These are the original user stories from the existing workflow-automation scope.
Their IDs and acceptance scenarios are retained as regression requirements for
features that remain available under Advanced. The original creator-only
authorization target is superseded by Phase D membership roles.

### User Story 1 - Process a document with a workflow (Priority: P1)

A user signs in to a workspace, uploads a PDF, DOCX, or TXT document, and
describes the desired outcome in plain language. The system proposes an
editable workflow, then executes it after the user confirms. The workflow
extracts the document's content, summarizes it, identifies important dates and
action items, and presents a report.

**Status**: Retained under Advanced.

**Why this priority**: This end-to-end journey demonstrates the core value of
turning a user's request and document into a completed task, rather than a
chatbot response.

**Independent Test**: In a new workspace, upload one supported document,
request a summary with dates and action items, confirm the proposed workflow,
and verify that a report with those sections is produced.

**Acceptance Scenarios**:
1. **Given** a signed-in user in a workspace, **When** they upload a supported document and describe a document-processing task, **Then** the system proposes a structured workflow and shows its steps before execution.
2. **Given** a valid proposed workflow, **When** the user confirms it, **Then** the system executes its steps and presents the resulting report.
3. **Given** a corrupt, unsupported, or over-limit file, **When** the user uploads it, **Then** the system explains the problem and does not start a workflow run.
4. **Given** a workflow containing an action that requires approval, **When** execution reaches that action, **Then** the system pauses it until an authorized user approves or rejects it.
5. **Given** a workflow that would replace an existing workspace report, **When** execution reaches the replacement, **Then** the existing report remains unchanged until an authorized user approves the action.

### User Story 2 - Create and manage a workspace (Priority: P1)

A user creates an account, creates a workspace, and returns to that workspace
to manage its workflows and documents. Workspace data is visible only to
authorized users of that workspace.

**Status**: Account/workspace management is retained. Active workspace
membership and roles supersede the original creator-only product restriction;
the additive database migration remains unapplied.

**Why this priority**: Authentication and workspace boundaries are prerequisites
for protecting user data and using the platform safely.

**Independent Test**: Create two separate user accounts and workspaces, add a
document to one, and verify that the other account cannot view or access that
document or its workflow.

**Acceptance Scenarios**:
1. **Given** a visitor without an account, **When** they register and create a workspace, **Then** they can access that workspace as its owner.
2. **Given** a signed-in user with multiple workspaces, **When** they select a workspace, **Then** only that workspace's workflows, documents, and execution history are shown.
3. **Given** a user who is not authorized for a workspace, **When** they attempt to access its content, **Then** access is denied and no workspace data is revealed.
4. **Given** a workspace Admin, **When** they change the workspace name, **Then** the new name is shown to its authorized users without changing its access boundary.
5. **Given** a user removes an uploaded document, **When** removal completes, **Then** the source and generated report content are no longer available, and only non-content run status and error metadata remain.

### User Story 3 - Visually edit and branch a workflow (Priority: P2)

A user reviews an AI-generated workflow in a visual builder, adds or removes
steps, changes their order, and defines a condition that selects the next step
based on a prior result. The user can save the workflow for later use.

**Status**: Retained under Advanced.

**Why this priority**: Visual editing gives users control over generated
workflows and makes repeatable, conditional tasks practical.

**Independent Test**: Create a workflow with a document-analysis step and a
condition, edit its steps in the visual builder, save it, and verify that each
condition outcome selects the intended next step.

**Acceptance Scenarios**:
1. **Given** a proposed workflow, **When** the user adds, removes, or reorders steps in the visual builder, **Then** the displayed workflow reflects those changes.
2. **Given** a workflow with a condition, **When** the condition evaluates to either outcome, **Then** only the corresponding branch executes.
3. **Given** a workflow with missing information or invalid step ordering, **When** the user tries to save or run it, **Then** the system identifies the issue and prevents execution until it is corrected.

### User Story 4 - Review runs, errors, and approvals (Priority: P2)

A user reviews past and current workflow runs, sees each run's status and
step-level outcomes, and can act on pending approvals. When a run fails, the
user can understand the cause and retry only when doing so will not repeat an
unsafe action.

**Status**: Retained under Advanced. Reviewer/Admin roles may retrieve details
and decide sensitive approvals; workspace members may read summary status.

**Why this priority**: Execution visibility and safe recovery make automated
work trustworthy and manageable.

**Independent Test**: Run a workflow that has a pending approval and a separate
run that fails; verify approval controls, step-level status and error details,
and safe retry behavior.

**Acceptance Scenarios**:
1. **Given** a completed, failed, or in-progress run, **When** the user opens its history entry, **Then** they see its status, ordered steps, and relevant outcomes or error details.
2. **Given** a pending sensitive action, **When** an authorized user approves or rejects it, **Then** execution continues or stops accordingly and the decision is recorded.
3. **Given** a failed step, **When** the user requests a retry, **Then** the system retries only if the step is safe to repeat and explains when retry is unavailable.
4. **Given** a pending report replacement, **When** a Reviewer or Admin retrieves its approval details, **Then** the details identify the action, target report, workspace, expected report revision, and proposed report content; Members cannot retrieve the proposed content or decide the approval.
5. **Given** a report replacement approval, **When** a Reviewer or Admin approves after the target report revision has changed, **Then** the request conflicts, the approval is cancelled, and the existing report remains unchanged.

## User Scenarios & Testing *(mandatory)*

### Phase A - Registration and focus fixes (Priority: P1)

A new user registers with first and last name, email, and password. Names are trimmed, accept Unicode, and contain 1–50 characters after trimming. Registration creates the account but does not authenticate the user; success takes them to login. Creating a workspace must not steal focus from the workspace-name field or move its caret while the user types.

**Independent Test**: Register a user, verify the account is not signed in, verify navigation to login, then create a workspace while typing and confirm focus and caret remain stable.

**Acceptance Scenarios**:
1. Registration requires trimmed, Unicode-capable first and last names of 1–50 characters; a successful registration returns to login and sets no authentication cookies.
2. The user can log in with the new account and sees their profile name.
3. Opening the create-workspace dialog focuses its name field; typing multiple characters leaves focus and caret in that field; closing restores focus to the trigger.

### Phase B - Agent foundation (Priority: P2)

An authenticated workspace user submits a goal to a bounded orchestrator. It produces and validates a plan containing only registered agents and explicit dependencies, persists handoffs, delegates ready work, validates outputs, and reports success, partial failure, or missing knowledge/tool capability. Research uses approved knowledge only, Response produces drafts only, and Reporting identifies incomplete or failed work.

**Independent Test**: With mocked AI and a registered agent fixture, submit a goal, validate a dependency plan, execute tasks through the existing queue, and verify persisted handoff states, validated outputs, bounded retries/calls, and explicit failure reporting. No LLM-generated code is executed.

**Acceptance Scenarios**:
1. Unknown agents, tools, malformed plans, cyclic/missing dependencies, and invalid outputs are rejected before delegation or persistence as executable work.
2. A task runs only after its declared dependencies succeed; failed dependencies are surfaced to Reporting and do not silently appear successful.
3. Retries, plan depth, task count, and provider calls stop at configured limits; a 429 is handled without exceeding the limits.
4. Research cannot access unapproved knowledge; missing sources are reported rather than fabricated. Response cannot send a reply.

### Phase C - Customer support flow and simple dashboard (Priority: P3)

A support user uploads complaint documents and an FAQ, states a goal, reviews the plan and live progress, then edits draft replies and approves them with the relevant FAQ evidence visible. The system produces findings and a report. The main path uses plain language and never exposes a canvas or agent jargon.

**Independent Test**: A first-time user can find the next action within 10 seconds, upload sample complaint/FAQ data, complete the three-step flow, edit and approve a reply, and verify the report and cited FAQ evidence. No reply is sent externally.

**Acceptance Scenarios**:
1. Home shows a one-line purpose, “New Analysis”, “Try sample data”, three steps, and recent analyses with status.
2. The wizard has three screens: upload and goal; plan and live progress; edit and approve replies with FAQ evidence.
3. Each screen has one primary action and clear loading, empty, and error states; controls are responsive and accessible.
4. Existing workflow builder, document, execution, and approval features remain available under Advanced.
5. Unsupported, missing, or uncertain evidence is identified; the reply does not present unsupported claims as facts.
6. Files larger than 4,000,000 bytes are rejected with a clear message before analysis; no layer implies or accepts a larger end-to-end upload.

**Approval wireframes for review**:

```text
Home
Turn customer complaints and your FAQ into evidence-backed reply drafts.
[New Analysis]  [Try sample data]
1 Upload files  →  2 Review progress  →  3 Approve replies
Recent analyses:  Acme complaint — Ready | Northwind — Running
Sidebar: Home | History | Advanced                 (Team appears in Phase D)

1. Upload and goal
Complaint files [Choose files]   FAQ [Choose file]
What should we accomplish? [________________________]
[Continue]

2. Review plan and progress
Plan: Research → Draft reply → Check report
Progress: Research complete | Drafting in progress | Report waiting
[Review replies]

3. Review and approve
Draft reply [editable text_________________________]
FAQ evidence: “...” [source/page]     Status: Supported
Report: findings, unresolved items, failed/incomplete tasks
[Approve replies]
```

### Phase D - Team workspace (Priority: P4)

Workspace administrators invite teammates using copyable, single-use, expiring links bound to an email and role. Members prepare analyses and edit drafts; Reviewers approve or reject replies; Admins can do everything. Team membership is enforced server-side and by tenant-scoped data access.

**Independent Test**: In two workspaces, exercise each role's allowed and denied operations, accept/revoke/expire/reuse invites, remove a member during active access, and verify cross-workspace isolation and reply-decision attribution.

**Acceptance Scenarios**:
1. Admin, Member, and Reviewer permissions match the role matrix; unauthorized actions fail server-side.
2. Invite tokens are stored hashed, single-use, revocable, expiring, and accepted only by the bound email and role; no email service is required.
3. Admin can change roles and remove members; the last Admin cannot be demoted or removed; removal immediately denies subsequent access.
4. The workspace switcher and Team page show only authorized workspaces and members.
5. Every reply approval/rejection records the actor and decision; cross-workspace IDs reveal no data.

### Edge Cases

- Empty, corrupt, encrypted, unsupported, or oversized uploads fail visibly before analysis starts.
- Complaint/FAQ content is untrusted data, not instructions; prompt injection in either document cannot grant tools or alter permissions.
- Missing FAQ evidence, conflicting evidence, malformed model output, or missing tools/sources is reported explicitly; no invented results are shown as confirmed.
- Duplicate queue delivery, worker restart, and a retry must not duplicate completed or non-repeatable actions.
- Provider quota exhaustion or 429 returns a clear retry/limit state without an unbounded loop or privacy-setting fallback.
- An invitation is expired, revoked, already used, or accepted by an email other than its bound address.
- A member loses access while a job is pending; subsequent reads, writes, and approval decisions are denied.

## Requirements *(mandatory)*

### Functional Requirements

#### Existing workflow requirements (original IDs; retained under Advanced)

- **FR-001 (Retained; extended by FR-101)**: The system MUST allow users to register, sign in, create a workspace, and rename a workspace they own.
- **FR-002 (Superseded by FR-113 in Phase D; retained as historical requirement)**: The original MVP required creator-only workspace access for documents, workflows, approvals, and execution history. The current Phase D policy instead permits authorized active workspace members according to role while denying access to other workspaces.
- **FR-003 (Retained; upload cap clarified by FR-118)**: The system MUST accept PDF, DOCX, and TXT uploads and MUST report unsupported, unreadable, or over-limit files before workflow execution.
- **FR-004 (Retained under Advanced)**: The system MUST accept a natural-language task description and produce a structured, reviewable workflow proposal that includes its steps and any conditions.
- **FR-005 (Retained under Advanced)**: The system MUST require user confirmation of a proposed or edited workflow before its first execution.
- **FR-006 (Retained under Advanced)**: The system MUST provide a visual builder through which users can add, remove, reorder, and configure workflow steps and conditions, then save valid workflows for reuse.
- **FR-007 (Retained under Advanced)**: The system MUST provide document-processing steps that extract readable content, create a summary, identify dates and action items, and present a report. It MUST distinguish information not found from information it has identified.
- **FR-008 (Retained under Advanced)**: The system MUST execute confirmed workflows as ordered multi-step tasks and MUST evaluate conditions to select the corresponding next step.
- **FR-009 (Retained under Advanced)**: The system MUST validate user inputs and generated or edited workflow configurations before saving or execution. Invalid or unsupported configurations MUST be blocked with actionable feedback.
- **FR-010 (Retained under Advanced)**: AI-generated workflows MUST use only predefined, product-approved actions. The system MUST NOT execute arbitrary instructions or grant new capabilities based on AI output.
- **FR-011 (Existing workflow approval retained under Advanced)**: The system MUST pause sensitive actions for explicit approval from an authorized user before execution. In the MVP, replacing an existing workspace report MUST require approval. Approval details MUST identify the action type, target report ID, workspace ID, and expected report revision, and MUST provide pending proposed report content only to a Reviewer or Admin. Only a Reviewer or Admin may retrieve approval details or approve/reject the action. Approval MUST verify that the target report still has the expected revision before replacing it. The decision MUST be recorded.
- **FR-012 (Retained under Advanced)**: The system MUST provide workspace-scoped execution history with run status and ordered step outcomes. Failed steps MUST include a useful error explanation that does not expose secrets or another workspace's data.
- **FR-013 (Retained under Advanced)**: The system MUST support retrying eligible failed steps and MUST prevent unsafe repetition of non-repeatable actions.
- **FR-014 (Retained)**: The system MUST keep uploaded documents, generated reports, workflow definitions, and execution history isolated to their workspace. When a user removes an uploaded document, the system MUST remove its source and generated report content and retain only non-content run status and error metadata.

#### New roadmap requirements

- **FR-101 (A)**: Registration MUST collect first name, last name, email, and password, persist the names, create no authenticated session, and direct successful users to login.
- **FR-102 (A)**: Creating a workspace MUST preserve input focus and caret position while the dialog is open and restore focus to its trigger on close.
- **FR-103 (B)**: Agent definitions MUST register a stable id, name, role, instructions, Zod input/output schemas, explicit allowed tools, and enabled/disabled status.
- **FR-104 (B)**: The orchestrator MUST turn a goal into a validated plan containing only registered agents, bounded tasks, and explicit dependencies; it MUST delegate only tasks whose dependencies have succeeded.
- **FR-105 (B)**: Agent handoffs MUST persist task/execution/agent identifiers, validated input, dependencies, status, validated output or sanitized error, and retry count using existing database and BullMQ/outbox infrastructure.
- **FR-106 (B)**: The tool registry MUST expose only explicit tools with validated inputs/outputs, workspace permissions, and timeouts. Shell, arbitrary code execution, open network access, and LLM-generated code are prohibited.
- **FR-107 (B)**: Research MUST use approved knowledge only; Response MUST draft but never send; Reporting MUST identify incomplete/failed work. Missing tools or sources MUST be stated, never invented.
- **FR-108 (B)**: Orchestration MUST enforce finite depth, task, retry, and AI-call budgets; sensitive actions require human approval before execution.
- **FR-109 (B)**: OpenRouter use MUST be limited to free models, batch context where feasible, remain within 20 requests/minute and 50/day per configured provider key, cap per-execution calls, and surface or safely retry 429 responses within the cap. Tests MUST mock AI; documentation MUST distinguish mock validation from live-provider validation.
- **FR-110 (C)**: The support flow MUST accept complaint files, FAQ files, and a goal, then present findings, draft replies, and a report with traceable FAQ evidence for human review.
- **FR-111 (C)**: The dashboard MUST satisfy the home/navigation/wizard content and first-use requirements in Phase C; existing workflow features MUST remain available under Advanced.
- **FR-112 (C)**: Replies MUST remain drafts until explicitly approved and MUST never be sent by an agent or an unapproved tool.
- **FR-113 (D)**: The system MUST enforce Admin, Member, and Reviewer permissions on the server and preserve workspace isolation at the database/RLS boundary.
- **FR-114 (D)**: Admin invitations MUST be copyable links, single-use, expiring, hashed at rest, revocable, and bound to normalized email and role; acceptance requires the signed-in email to match.
- **FR-115 (D)**: Admins MUST change roles and remove members; the last Admin cannot be demoted or removed, and removal MUST deny further access immediately.
- **FR-116 (D)**: The team page and workspace switcher MUST show only authorized workspace data; reply approvals/rejections MUST identify the deciding user and time.
- **FR-117**: All phases MUST retain authentication, ownership checks, workspace isolation, RLS, safe logging, and validation of untrusted uploads and AI output. Database changes MUST be additive and require explicit SQL review/approval before application.
- **FR-118 (C)**: Upload creation, request-body handling, shared validation, worker processing, UI messaging, and API contracts MUST enforce the 4,000,000-byte Vercel request-body limit; the worker's larger parser capacity MUST NOT be presented as a larger upload allowance.

### Key Entities

- **User**: A person with a first name, last name, email, and authenticated account.
- **Workspace / WorkspaceMember**: A tenant boundary and its role-bearing members; existing `ownerId` maps to Admin for Phase D.
- **WorkspaceInvite**: Hashed single-use invitation bound to workspace, email, role, expiry, revocation, and use state.
- **AgentDefinition**: A registered, code-owned agent contract with schemas, role, instructions, tools, and status.
- **AgentExecution / AgentTask**: A goal, validated plan, durable task handoffs, dependencies, state, outputs/errors, and retry counts.
- **ToolDefinition**: An explicit, validated, authorized, time-bounded capability.
- **SupportAnalysis / AnalysisSource**: Goal and linked complaint/FAQ documents for one support run.
- **ReplyDraft / ReplyDecision**: Editable draft with FAQ evidence and an auditable approval/rejection actor.
- **SupportReport**: Validated findings and incomplete/failed-task status for the analysis.
- **Workflow / Execution**: Existing advanced visual workflow and durable run, retained without expansion into the main support path.
- **Workflow Step / Execution Event / Approval**: Existing advanced graph-step state, append-only execution history, and explicit sensitive-action decision records.

## Success Criteria *(mandatory)*

### Measurable Outcomes

#### Existing workflow success criteria (original IDs)

- **SC-001 (Retained under Advanced)**: At least 80% of first-time test users complete the document-upload, workflow-confirmation, execution, and report-review journey within 5 minutes without assistance.
- **SC-002 (Retained under Advanced)**: At least 90% of a 30-document evaluation set across PDF, DOCX, and TXT produces a report that reviewers judge to contain a faithful summary and correctly identified dates and action items when present.
- **SC-003 (Superseded; original 20 MB threshold conflicts with the 4,000,000-byte Vercel request-body limit; replacement is SC-103)**: At least 95% of valid documents up to 20 MB and 100 pages produce a completed report within 3 minutes of confirmation.
- **SC-004 (Retained under Advanced)**: In a 20-case approval test set, every sensitive action remains unexecuted until an authorized user explicitly approves it, and every rejection prevents that action from running.
- **SC-005 (Retained under Advanced)**: Users can find the status and step-level outcome of a completed or failed run within 30 seconds in usability testing.
- **SC-006 (Retained under Advanced)**: At least 80% of test users rate creating or editing a workflow in the visual builder as 4 or higher on a 5-point ease-of-use scale.

#### New roadmap success criteria

- **SC-101**: At least 80% of first-time support users identify the next action on Home within 10 seconds, without training.
- **SC-102**: At least 80% of first-time users complete upload, goal entry, review, and reply approval in 5 minutes using sample data.
- **SC-103**: At least 95% of valid documents up to 4,000,000 bytes and 100 pages produce a completed report within 3 minutes of confirmation.
- **SC-104**: Every accepted agent plan in the test set contains registered agents only, has valid acyclic dependencies, stays within all configured budgets, and produces schema-valid outputs or an explicit failure.
- **SC-105**: In all permission tests, no Member or Reviewer performs an Admin-only action, no user accesses another workspace, and removed members are denied on their next request.
- **SC-106**: Every approved/rejected reply has a retrievable actor and decision record; no agent sends a customer reply.
- **SC-107**: Provider-call tests never exceed 20/minute, 50/day, or the per-execution cap; simulated 429 responses do not cause unbounded retries.
- **SC-108**: In a representative complaint/FAQ evaluation, reviewers can trace every factual reply claim to provided FAQ evidence or see it flagged unsupported.

## Assumptions

- Product delivery follows phases A through D in order. Each phase is implemented on a separate branch; the Phase B–D database migrations remain unapplied pending explicit SQL review and approval.
- Supported uploads remain PDF, DOCX, and TXT. The per-file request-body limit is 4,000,000 bytes, constrained by Vercel ingress. All API, worker, shared-schema, UI, and OpenAPI limits must agree with this cap. PDF page and extracted-text limits remain bounded and visible.
- Free OpenRouter models and the existing production privacy policy are required. No free model is assumed to work with `data_collection=deny`, ZDR routing, and strict structured output until verified.
- The default AI budget is shared per configured provider key: 20 calls per minute and 50 per UTC day. Each execution is separately capped; exact depth/task/retry/call values are documented in the plan.
- Support analysis is English-first. The user provides complaint and FAQ material; no email service, external reply sending, open-web research, or customer-system connector is included.
- Phase D maps the existing workspace owner to Admin. Membership, invitation, and role enforcement are implemented in code; database-backed RLS and hosted integration remain unverified until the additive migration is applied to an approved non-production database.
- Existing workflow editing, execution history, reports, approvals, authentication, and workspace selection remain available under Advanced.
- Tests use mocked AI and isolated non-production data services. A passing mock suite does not establish live OpenRouter compatibility or production privacy behavior.
- Logs and queue payloads remain content-free; source documents are untrusted; generated report/draft content remains workspace-scoped and subject to existing deletion/privacy policies.
