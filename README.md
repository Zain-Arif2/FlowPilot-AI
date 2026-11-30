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
