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
      const overLimitIndex = current.findIndex(
        (count, index) => count >= Number(limits[index]),
      );
      if (overLimitIndex >= 0) {
        return -(overLimitIndex + 1);
      }
      for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
      return 1;
    },
    async get(key) {
      keysSeen.push(key);
      const count = counts.get(key);
      return count === undefined ? null : String(count);
    },
  };
  return { client, keysSeen };
}

describe("shared OpenRouter quota", () => {
  it("enforces provider-key minute/day limits and a twelve-call execution cap", async () => {
    const { client, keysSeen } = createRedisCounter();
    let now = new Date("2026-01-01T12:00:00.000Z");
    const apiQuota = createOpenRouterQuota(client, "test-provider-key", {
      now: () => now,
    });
    const workerQuota = createOpenRouterQuota(client, "minute-provider-key", {
      now: () => now,
    });

    for (let call = 0; call < 12; call += 1) {
      await apiQuota.reserve("same-execution");
    }
    await expect(apiQuota.reserve("same-execution")).rejects.toMatchObject({
      code: "PROVIDER_RATE_LIMITED",
      httpStatus: 429,
      limitScope: "perExecution",
    });
    for (let call = 0; call < 20; call += 1) {
      await workerQuota.reserve(`minute-one-${call}`);
    }
    await expect(workerQuota.reserve("minute-one-over")).rejects.toMatchObject({
      code: "PROVIDER_RATE_LIMITED",
      limitScope: "perMinute",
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
      limitScope: "perUtcDay",
    });
    expect(OPENROUTER_CALL_LIMITS).toEqual({ perMinute: 20, perUtcDay: 50 });
    expect(keysSeen.every((key) => !key.includes("test-provider-key"))).toBe(true);
  });

  it("reads today's shared counter and reports the next UTC midnight", async () => {
    const { client } = createRedisCounter();
    const quota = createOpenRouterQuota(client, "test-provider-key", {
      now: () => new Date("2026-03-08T23:59:30.000Z"),
    });

    await quota.reserve("first-execution");
    await quota.reserve("second-execution");

    await expect(quota.getToday()).resolves.toEqual({
      callsUsed: 2,
      callsRemaining: 48,
      dailyLimit: 50,
      resetsAt: "2026-03-09T00:00:00.000Z",
    });
  });

  it("stops immediately on HTTP 429 after reserving one outbound request", async () => {
    const beforeRequest = vi.fn(async () => {});
    let requests = 0;
    const adapter = createOpenRouterAdapter(
      { apiKey: "test-key", model: "test/model:free", timeoutMs: 1_000 },
      async () => {
        requests += 1;
        return new Response(null, {
          status: 429,
          headers: { "retry-after": "0" },
        });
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
    ).rejects.toMatchObject({ code: "PROVIDER_RATE_LIMITED", httpStatus: 429 });

    expect(requests).toBe(1);
    expect(beforeRequest).toHaveBeenCalledTimes(1);
  });

  it("remembers a local deny-policy 404 and sends allow on later requests", async () => {
    const providerSettings: Array<Record<string, unknown>> = [];
    const attempts: Array<{
      readonly httpStatus: number | null;
      readonly durationMs: number;
      readonly inputBytes: number;
      readonly timedOut: boolean;
      readonly safeReason: string;
    }> = [];
    const success = () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    const adapter = createOpenRouterAdapter(
      {
        apiKey: "test-key",
        model: "test/model:free",
        timeoutMs: 1_000,
        nodeEnv: "development",
        allowNonZdr: true,
        allowDataCollectionFallback: true,
        onRequestAttempt: (attempt) => attempts.push(attempt),
      },
      async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as {
          readonly provider: Record<string, unknown>;
        };
        providerSettings.push(body.provider);
        if (providerSettings.length === 1) {
          return new Response(
            JSON.stringify({
              error: { message: "No endpoints match your data policy." },
            }),
            { status: 404 },
          );
        }
        return success();
      },
    );
    const request = {
      schemaName: "quota_test",
      jsonSchema: { type: "object" },
      systemPrompt: "Return JSON.",
      userPrompt: "Test.",
      validator: z.object({ ok: z.boolean() }),
    };

    await expect(adapter.requestStructuredOutput(request)).resolves.toEqual({
      ok: true,
    });
    await expect(adapter.requestStructuredOutput(request)).resolves.toEqual({
      ok: true,
    });

    expect(providerSettings.map((provider) => provider.data_collection)).toEqual([
      "deny",
      "allow",
      "allow",
    ]);
    expect(
      providerSettings.every(
        (provider) => provider.zdr === false && provider.require_parameters === true,
      ),
    ).toBe(true);
    expect(attempts[0]).toMatchObject({
      httpStatus: 404,
      safeReason: "NO_ENDPOINTS_MATCHING_DATA_POLICY",
      timedOut: false,
    });
    expect(attempts.every((attempt) => attempt.inputBytes > 0)).toBe(true);
    expect(attempts.every((attempt) => attempt.durationMs >= 0)).toBe(true);
  });

  it("does not use a privacy fallback when it is disabled or production is configured", async () => {
    const settings: Array<Record<string, unknown>> = [];
    const adapter = createOpenRouterAdapter(
      {
        apiKey: "test-key",
        model: "test/model:free",
        timeoutMs: 1_000,
        nodeEnv: "development",
      },
      async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as {
          readonly provider: Record<string, unknown>;
        };
        settings.push(body.provider);
        return new Response(
          JSON.stringify({
            error: { message: "No endpoints match your data policy." },
          }),
          { status: 404 },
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
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });
    expect(settings).toHaveLength(1);
    expect(settings[0]).toMatchObject({
      data_collection: "deny",
      zdr: true,
      require_parameters: true,
    });

    expect(() =>
      createOpenRouterAdapter({
        apiKey: "test-key",
        model: "test/model:free",
        timeoutMs: 1_000,
        nodeEnv: "production",
        allowNonZdr: true,
        allowDataCollectionFallback: true,
      }),
    ).toThrow(/production/i);
  });

  it("records per-request timeout duration and safe failure reason", async () => {
    const attempts: unknown[] = [];
    const adapter = createOpenRouterAdapter(
      {
        apiKey: "test-key",
        model: "test/model:free",
        timeoutMs: 20,
        onRequestAttempt: (attempt) => attempts.push(attempt),
      },
      async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        }),
    );

    await expect(
      adapter.requestStructuredOutput({
        schemaName: "timeout_test",
        jsonSchema: { type: "object" },
        systemPrompt: "Return JSON.",
        userPrompt: "Test.",
        validator: z.object({ ok: z.boolean() }),
      }),
    ).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
      providerReason: "REQUEST_TIMEOUT",
    });
    expect(attempts).toEqual([
      expect.objectContaining({
        httpStatus: null,
        inputBytes: expect.any(Number),
        durationMs: expect.any(Number),
        timedOut: true,
        safeReason: "REQUEST_TIMEOUT",
      }),
    ]);
  });
});
