import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createOpenRouterAdapter } from "@flowpilot/shared/ai/openrouter";
import {
  OPENROUTER_CALL_LIMITS,
  createOpenRouterQuota,
  type QuotaRedisClient,
} from "@flowpilot/shared/ai/quota";

function createRedisCounter() {
  const counts = new Map<string, number>();
  const keysSeen: string[] = [];
  const client: QuotaRedisClient = {
    async eval(_script, numberOfKeys, ...keysAndArguments) {
      const keys = keysAndArguments.slice(0, numberOfKeys);
      const limits = keysAndArguments.slice(numberOfKeys, numberOfKeys + 3);
      keysSeen.push(...keys);
      const current = keys.map((key) => counts.get(key) ?? 0);
      if (current.some((count, index) => count >= Number(limits[index]))) {
        return 0;
      }
      for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
      return 1;
    },
  };
  return { client, keysSeen };
}

describe("shared OpenRouter quota", () => {
  it("enforces provider-key minute/day limits and a five-call execution cap", async () => {
    const { client, keysSeen } = createRedisCounter();
    let now = new Date("2026-01-01T12:00:00.000Z");
    const apiQuota = createOpenRouterQuota(client, "test-provider-key", {
      now: () => now,
    });
    const workerQuota = createOpenRouterQuota(client, "test-provider-key", {
      now: () => now,
    });

    for (let call = 0; call < 5; call += 1) {
      await apiQuota.reserve("same-execution");
    }
    await expect(apiQuota.reserve("same-execution")).rejects.toMatchObject({
      code: "PROVIDER_RATE_LIMITED",
      httpStatus: 429,
    });
    for (let call = 0; call < 15; call += 1) {
      await workerQuota.reserve(`minute-one-${call}`);
    }
    await expect(workerQuota.reserve("minute-one-over")).rejects.toMatchObject({
      code: "PROVIDER_RATE_LIMITED",
    });

    now = new Date(now.getTime() + 60_000);
    for (let call = 0; call < 20; call += 1) {
      await workerQuota.reserve(`minute-two-${call}`);
    }
    now = new Date(now.getTime() + 60_000);
    for (let call = 0; call < 10; call += 1) {
      await workerQuota.reserve(`minute-three-${call}`);
    }
    await expect(workerQuota.reserve("day-over")).rejects.toMatchObject({
      code: "PROVIDER_RATE_LIMITED",
    });
    expect(OPENROUTER_CALL_LIMITS).toEqual({ perMinute: 20, perUtcDay: 50 });
    expect(keysSeen.every((key) => !key.includes("test-provider-key"))).toBe(true);
  });

  it("reserves quota before every bounded provider attempt, including a 429 retry", async () => {
    const beforeRequest = vi.fn(async () => {});
    let requests = 0;
    const adapter = createOpenRouterAdapter(
      { apiKey: "test-key", model: "test/model:free", timeoutMs: 1_000 },
      async () => {
        requests += 1;
        if (requests === 1) {
          return new Response(null, {
            status: 429,
            headers: { "retry-after": "0" },
          });
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    );

    await expect(
      adapter.requestStructuredOutput({
        schemaName: "quota_test",
        jsonSchema: { type: "object" },
        systemPrompt: "Return JSON.",
        userPrompt: "Test.",
        validator: z.object({ ok: z.boolean() }),
        beforeRequest,
      }),
    ).resolves.toEqual({ ok: true });

    expect(requests).toBe(2);
    expect(beforeRequest).toHaveBeenCalledTimes(2);
  });
});
