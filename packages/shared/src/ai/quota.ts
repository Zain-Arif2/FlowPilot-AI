import { createHash } from "node:crypto";
import { OpenRouterError } from "./openrouter.js";
import { AGENT_LIMITS } from "../schemas/agents.js";
import { AiUsageTodaySchema, type AiUsageToday } from "../schemas/ai-usage.js";

export const OPENROUTER_CALL_LIMITS = {
  perMinute: 20,
  perUtcDay: 50,
} as const;

export type OpenRouterQuotaLimitScope = "perMinute" | "perUtcDay" | "perExecution";

export class OpenRouterQuotaLimitError extends OpenRouterError {
  constructor(readonly limitScope: OpenRouterQuotaLimitScope) {
    super("PROVIDER_RATE_LIMITED", 429, "RATE_LIMITED");
    this.name = "OpenRouterQuotaLimitError";
  }
}

const RESERVE_CALL_SCRIPT = `
local minuteCount = tonumber(redis.call('GET', KEYS[1]) or '0')
local dailyCount = tonumber(redis.call('GET', KEYS[2]) or '0')
local executionCount = tonumber(redis.call('GET', KEYS[3]) or '0')
if minuteCount >= tonumber(ARGV[1]) then
  return -1
end
if dailyCount >= tonumber(ARGV[2]) then
  return -2
end
if executionCount >= tonumber(ARGV[3]) then
  return -3
end
for index = 1, 3 do
  local count = redis.call('INCR', KEYS[index])
  if count == 1 then
    redis.call('EXPIRE', KEYS[index], tonumber(ARGV[index + 3]))
  end
end
return 1
`;

export interface QuotaRedisClient {
  eval(
    script: string,
    numberOfKeys: number,
    ...keysAndArguments: string[]
  ): Promise<unknown>;
  get(key: string): Promise<string | null>;
}

export interface OpenRouterQuotaOptions {
  readonly now?: () => Date;
  readonly perExecutionLimit?: number;
}

function quotaLimitError(result: number): OpenRouterQuotaLimitError {
  switch (result) {
    case -1:
      return new OpenRouterQuotaLimitError("perMinute");
    case -2:
      return new OpenRouterQuotaLimitError("perUtcDay");
    case -3:
      return new OpenRouterQuotaLimitError("perExecution");
    default:
      throw new Error("OPENROUTER_QUOTA_RESERVATION_FAILED");
  }
}

export function createOpenRouterQuota(
  redis: QuotaRedisClient,
  apiKey: string,
  options: OpenRouterQuotaOptions = {},
) {
  const providerKeyId = createHash("sha256")
    .update(apiKey, "utf8")
    .digest("hex")
    .slice(0, 20);
  const now = options.now ?? (() => new Date());
  const perExecutionLimit =
    options.perExecutionLimit ?? AGENT_LIMITS.maxAiCallsPerExecution;
  if (
    !Number.isSafeInteger(perExecutionLimit) ||
    perExecutionLimit < 1 ||
    perExecutionLimit > AGENT_LIMITS.maxAiCallsPerExecution
  ) {
    throw new RangeError(
      `OpenRouter per-execution limit must be from 1 to ${AGENT_LIMITS.maxAiCallsPerExecution}.`,
    );
  }

  return {
    async getToday(): Promise<AiUsageToday> {
      const current = now();
      const dayKey = current.toISOString().slice(0, 10);
      const counter = await redis.get(
        `flowpilot:openrouter:${providerKeyId}:day:${dayKey}`,
      );
      const callsUsed = counter === null ? 0 : Number(counter);
      if (!Number.isSafeInteger(callsUsed) || callsUsed < 0) {
        throw new Error("OPENROUTER_QUOTA_COUNTER_INVALID");
      }
      const resetsAt = new Date(
        Date.UTC(
          current.getUTCFullYear(),
          current.getUTCMonth(),
          current.getUTCDate() + 1,
        ),
      );
      return AiUsageTodaySchema.parse({
        callsUsed,
        callsRemaining: Math.max(0, OPENROUTER_CALL_LIMITS.perUtcDay - callsUsed),
        dailyLimit: OPENROUTER_CALL_LIMITS.perUtcDay,
        resetsAt: resetsAt.toISOString(),
      });
    },
    async reserve(executionId: string): Promise<void> {
      const current = now();
      const minuteKey = Math.floor(current.getTime() / 60_000);
      const dayKey = current.toISOString().slice(0, 10);
      const result = await redis.eval(
        RESERVE_CALL_SCRIPT,
        3,
        `flowpilot:openrouter:${providerKeyId}:minute:${minuteKey}`,
        `flowpilot:openrouter:${providerKeyId}:day:${dayKey}`,
        `flowpilot:openrouter:${providerKeyId}:execution:${executionId}`,
        String(OPENROUTER_CALL_LIMITS.perMinute),
        String(OPENROUTER_CALL_LIMITS.perUtcDay),
        String(perExecutionLimit),
        "120",
        "172800",
        "172800",
      );
      const reservationResult = Number(result);
      if (reservationResult !== 1) throw quotaLimitError(reservationResult);
    },
  };
}
