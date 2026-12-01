# FlowPilot AI

## Running the worker for a demo

The production BullMQ worker is a Vercel Daemon in region `iad1`. From the
linked Vercel project, start one worker before a demo:

```sh
vercel daemons scale bullmq-worker iad1=1
vercel daemons inspect bullmq-worker
```

After the demo, stop it to avoid idle Redis usage:

```sh
vercel daemons scale bullmq-worker iad1=0
vercel daemons inspect bullmq-worker
```

Daemon scaling commands target Production and take effect asynchronously.
With zero instances, queued jobs remain unprocessed until the worker is started
again. The deployed configuration remains at one instance; use Vercel's
`vercel daemons scale bullmq-worker --reset` to restore that configured count.

A worker you run locally also connects to the Redis URL in its environment and
uses the same Redis command quota. Use a separate development Redis instance
when possible; do not start a local worker against a quota-limited production
Redis unless that usage is intentional.

## Production-mode web demo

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
