# FlowPilot AI

FlowPilot helps small-business support teams review customer complaints against
their FAQ. It produces findings, evidence-backed reply drafts, and a report for
human review. Replies are never sent by an agent. Existing visual workflows,
execution history, and report approvals remain available under **Advanced**.

## Local setup

### Requirements

- Node.js 24 LTS
- pnpm 12.24.0
- A disposable, non-production PostgreSQL database for the current branch
- Redis for BullMQ (a local Redis is convenient; a local worker still uses
  Redis commands and quota)
- A non-production Cloudinary account for file uploads
- OpenRouter credentials and a free model for live analysis; automated tests
  mock AI and do not prove live-model compatibility

### Install and configure

From the repository root:

```powershell
pnpm install --frozen-lockfile
Copy-Item .env.example .env
pnpm db:generate
```

Edit `.env` locally. Set `DATABASE_URL` to a least-privilege app user and
`MIGRATION_URL` to a separate migration owner, both for a disposable dev
database. Configure `REDIS_URL`, the `CLOUDINARY_*` keys,
`OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `JWT_ACCESS_SECRET`,
`JWT_REFRESH_SECRET`, and `APP_ORIGIN` for local development. Use
`COOKIE_SECURE=false` only for local HTTP. Never commit `.env` or paste secret
values into issues, chats, or logs.

The Phase A–D migrations are additive and currently unapplied. Review their SQL
and use only an isolated non-production database before running
`pnpm db:migrate:deploy`. Do not use `prisma db push` or `migrate reset`, and
never point these migration commands at production or a shared database.

Start the web app, API, and worker together:

```powershell
pnpm dev
```

This starts Next.js, Express, and the BullMQ worker. Press `Ctrl+C` to stop all
three. To keep the web/API terminals separate, run
`pnpm --filter @flowpilot/worker run dev` in its own terminal when you want the
worker processing jobs. The API readiness endpoint is `/api/v1/readyz`.
The development launcher selects distinct free ports, preferring web port 3000
and API port 3001. Override the preferred web port with `WEB_PORT` or the API
port with `API_PORT`; a local `APP_ORIGIN` and the web API proxy are adjusted
for the selected ports in child processes. The launcher binds the development
web app and API to loopback only and does not modify `.env`.

### Production-mode web demo

To compare the web app without Next.js development compilation, run the API and
worker in separate terminals, then start the production-built web app:

```powershell
pnpm --filter @flowpilot/api run dev
pnpm --filter @flowpilot/worker run dev
pnpm demo:web
```

`pnpm demo:web` builds the workspace before serving the web app with
`next start`. It uses port 3000 by default; set `PORT` to choose another web
port and `API_INTERNAL_URL` if the API is not at `http://localhost:3001`.
Use an isolated development database, Redis, and AI provider configuration.

## Team roles

| Role | Capabilities |
|---|---|
| Admin | Manage members, invitations, and workspace settings; prepare and review support analyses |
| Member | Upload files, run analyses, and edit reply drafts |
| Reviewer | Read findings and FAQ evidence; approve or reject drafts without editing them |

Authorization is enforced by the API, not just the UI. Removing a member
denies subsequent workspace requests. Invite links are single-use, expire,
match a normalized email and role, and are stored as hashes. FlowPilot does not
send invitation emails.

## Worker on/off

The deployed BullMQ worker is a Vercel daemon. These commands target the
**linked Production project**; do not run them for a demo unless you intend to
change Production worker capacity.

Turn it on for a demo and verify the daemon:

```sh
vercel daemons scale bullmq-worker iad1=1
vercel daemons inspect bullmq-worker
```

After the demo, scale it back to zero and verify:

```sh
vercel daemons scale bullmq-worker iad1=0
vercel daemons inspect bullmq-worker
```

With zero instances, queued work waits until a worker starts. The configured
daemon count remains one; `vercel daemons scale bullmq-worker --reset` restores
that configured count. A worker you run locally also connects to its configured
Redis and consumes Redis quota. Prefer a separate development Redis; do not
start a local worker against quota-limited Production Redis unintentionally.

The worker listens on five queues. With empty queues, the current 30-second
BullMQ wait interval is roughly 10 blocking job-poll requests per minute across
those workers, plus about 10 stalled-job checks per minute. This is a code-based
estimate, not a Redis measurement; provider billing may count blocking and
scripted commands differently. The outbox dispatcher checks PostgreSQL every
five seconds while running (about 12 idle database reads per minute), but only
publishes to Redis when it finds pending events. Active jobs, retries, and
connection housekeeping add traffic. Scaling the daemon to zero is the only
way to eliminate its Redis use while idle.

## Three-minute demo with synthetic data

Use a non-production environment with a compatible free model already
configured and a worker running. The built-in complaint and FAQ are synthetic;
do not upload real customer information to a demo.

1. **0:00–0:30** — Sign in, create or select a workspace, and open Home.
2. **0:30–1:00** — Choose **Try sample data**, then enter or keep the suggested
   goal. Wait for the sample files to finish validation.
3. **1:00–2:00** — Start the analysis. Review the plan and live progress; wait
   for findings, draft replies, and the report.
4. **2:00–3:00** — Open a reply, inspect its FAQ evidence and any unsupported
   claims, make an edit if appropriate, then approve or reject it. Confirm the
   UI says the reply was not sent. Stop the worker after the demo if it was
   enabled only for this run.

## Checks

```powershell
pnpm db:generate
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Use isolated credentials and services for integration tests. Unit and contract
tests mock AI; they do not prove that the configured OpenRouter model works
with production privacy settings. The A–D migrations have not been applied,
so database-backed RLS and hosted multi-workspace isolation are not verified.
Cloudinary lifecycle testing and the responsive/assistive-technology walkthrough
also require separate non-production/manual validation.

## Deployment

Vercel uses the existing `vercel.json`, `Dockerfile.api`, and
`Dockerfile.worker`: Next.js web, an Express API container, and a BullMQ worker
daemon. Inject credentials through environment-variable management; do not
copy `.env` into a build or deployment. Configure Preview independently from
Production, using only isolated non-production services and credentials.
