import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { createOpenRouterQuota } from "@flowpilot/shared/ai/quota";
import { buildRedisClientOptions } from "@flowpilot/shared/redis";

const nonProductionConfirmation =
  "I_CONFIRM_THESE_ARE_DISPOSABLE_NON_PRODUCTION_SERVICES";
const redisUrl = process.env.FLOWPILOT_TEST_REDIS_URL;
if (
  process.env.FLOWPILOT_TEST_CONFIRM_NON_PRODUCTION !== nonProductionConfirmation ||
  !redisUrl
) {
  throw new Error(
    `Agent quota integration tests require FLOWPILOT_TEST_CONFIRM_NON_PRODUCTION=${nonProductionConfirmation} and FLOWPILOT_TEST_REDIS_URL.`,
  );
}

const redis = new Redis(redisUrl, buildRedisClientOptions(redisUrl, "rate-limit"));
const apiKey = `quota-integration-${randomUUID()}`;
const providerKeyId = createHash("sha256")
  .update(apiKey, "utf8")
  .digest("hex")
  .slice(0, 20);
const executionIds: string[] = [];
const minuteKeys = new Set<string>();
let currentTime = new Date("2026-01-01T12:00:00.000Z");
const quota = createOpenRouterQuota(redis, apiKey, {
  now: () => currentTime,
  perExecutionLimit: 1,
});

beforeAll(async () => {
  await redis.ping();
});

afterAll(async () => {
  const dayKey = `flowpilot:openrouter:${providerKeyId}:day:2026-01-01`;
  await redis.del(
    dayKey,
    ...minuteKeys,
    ...executionIds.map(
      (id) => `flowpilot:openrouter:${providerKeyId}:execution:${id}`,
    ),
  );
  await redis.quit();
});

describe("Redis-backed OpenRouter quota", () => {
  it("atomically enforces 20 requests per minute and 50 per UTC day", async () => {
    async function reserveBatch(count: number, label: string): Promise<void> {
      for (let call = 0; call < count; call += 1) {
        const executionId = `${label}-${randomUUID()}`;
        executionIds.push(executionId);
        minuteKeys.add(
          `flowpilot:openrouter:${providerKeyId}:minute:${Math.floor(
            currentTime.getTime() / 60_000,
          )}`,
        );
        await quota.reserve(executionId);
      }
    }

    await reserveBatch(20, "minute-one");
    const overMinuteExecution = randomUUID();
    executionIds.push(overMinuteExecution);
    await expect(quota.reserve(overMinuteExecution)).rejects.toMatchObject({
      code: "PROVIDER_RATE_LIMITED",
      httpStatus: 429,
    });

    currentTime = new Date(currentTime.getTime() + 60_000);
    await reserveBatch(20, "minute-two");
    currentTime = new Date(currentTime.getTime() + 60_000);
    await reserveBatch(10, "minute-three");
    const overDayExecution = randomUUID();
    executionIds.push(overDayExecution);
    await expect(quota.reserve(overDayExecution)).rejects.toMatchObject({
      code: "PROVIDER_RATE_LIMITED",
      httpStatus: 429,
    });
  });
});
