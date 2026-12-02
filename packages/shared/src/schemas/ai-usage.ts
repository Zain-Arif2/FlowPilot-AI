import { z } from "zod";

export const AiUsageTodaySchema = z
  .object({
    callsUsed: z.number().int().nonnegative(),
    callsRemaining: z.number().int().nonnegative(),
    dailyLimit: z.number().int().positive(),
    resetsAt: z.string().datetime(),
  })
  .strict();

export type AiUsageToday = z.infer<typeof AiUsageTodaySchema>;
