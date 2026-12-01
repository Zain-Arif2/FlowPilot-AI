import { z } from "zod";

export interface OpenRouterConfig {
  readonly apiKey: string;
  readonly model: string;
  readonly timeoutMs: number;
  readonly baseUrl?: string;
  readonly nodeEnv?: string | undefined;
  readonly allowNonZdr?: boolean;
  readonly allowDataCollectionFallback?: boolean;
  readonly onDataCollectionFallback?: () => void;
  readonly onRequestAttempt?: (attempt: OpenRouterRequestAttempt) => void;
}

export interface OpenRouterRequestContext {
  readonly executionId: string;
  readonly taskId: string;
  readonly agentId: string;
  readonly batchNumber: number;
}

export interface OpenRouterRequestAttempt {
  readonly schemaName: string;
  readonly attemptNumber: number;
  readonly dataCollection: "deny" | "allow";
  readonly zdr: boolean;
  readonly requireParameters: true;
  readonly httpStatus: number | null;
  readonly durationMs: number;
  readonly inputBytes: number;
  readonly timedOut: boolean;
  readonly safeReason: OpenRouterSafeReason | "OK";
  readonly requestContext?: OpenRouterRequestContext;
}

export type OpenRouterSafeReason =
  | OpenRouterProviderFailureReason
  | "REQUEST_TIMEOUT"
  | "NETWORK_ERROR"
  | "INVALID_PROVIDER_RESPONSE"
  | "INVALID_STRUCTURED_OUTPUT";

export interface StructuredRequest<T> {
  readonly schemaName: string;
  readonly jsonSchema: Record<string, unknown>;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly validator: z.ZodType<T>;
  readonly beforeRequest?: () => Promise<void>;
  readonly onDataCollectionFallback?: () => void;
  readonly requestContext?: OpenRouterRequestContext;
  readonly onRequestAttempt?: (attempt: OpenRouterRequestAttempt) => void;
}

export type OpenRouterProviderFailureReason =
  | "NO_ENDPOINTS_MATCHING_DATA_POLICY"
  | "INSUFFICIENT_CREDITS"
  | "AUTHENTICATION_REJECTED"
  | "STRUCTURED_OUTPUT_REJECTED"
  | "MODEL_REJECTED"
  | "RATE_LIMITED"
  | "PROVIDER_ERROR";

export class OpenRouterError extends Error {
  constructor(
    readonly code:
      | "PROVIDER_UNAVAILABLE"
      | "PROVIDER_RATE_LIMITED"
      | "PROVIDER_REJECTED_REQUEST"
      | "INVALID_PROVIDER_RESPONSE"
      | "INVALID_STRUCTURED_OUTPUT",
    readonly httpStatus?: number,
    readonly providerReason?: OpenRouterSafeReason,
  ) {
    super("The AI provider could not complete this request.");
    this.name = "OpenRouterError";
  }
}

export function parseOpenRouterAllowNonZdr(
  value: string | undefined,
  name = "OPENROUTER_ALLOW_NON_ZDR",
): boolean {
  if (value === undefined || value === "false") return false;
  if (value === "true") return true;
  throw new Error(`${name} must be either true or false.`);
}

export function assertOpenRouterPrivacySettings(input: {
  readonly model: string;
  readonly allowNonZdr: boolean;
  readonly allowDataCollectionFallback?: boolean | undefined;
  readonly nodeEnv?: string | undefined;
}): void {
  const allowDataCollectionFallback = input.allowDataCollectionFallback ?? false;
  if (
    (input.allowNonZdr || allowDataCollectionFallback) &&
    input.nodeEnv === "production"
  ) {
    throw new Error(
      "OpenRouter privacy exceptions are development-only and cannot be enabled in production.",
    );
  }
  if (
    (input.allowNonZdr || allowDataCollectionFallback) &&
    !input.model.endsWith(":free")
  ) {
    throw new Error(
      "OpenRouter privacy exceptions require OPENROUTER_MODEL to use a :free model.",
    );
  }
  if (allowDataCollectionFallback && !input.allowNonZdr) {
    throw new Error(
      "OPENROUTER_ALLOW_DATA_COLLECTION requires OPENROUTER_ALLOW_NON_ZDR=true.",
    );
  }
}

export function assertFreeOpenRouterModel(model: string): void {
  if (!model.endsWith(":free")) {
    throw new Error("OPENROUTER_MODEL must select a free model ending in :free.");
  }
}

async function classifyProviderFailure(
  response: Response,
): Promise<OpenRouterProviderFailureReason> {
  if (response.status === 429) return "RATE_LIMITED";

  let message = "";
  try {
    const body: unknown = await response.clone().json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "object" &&
      body.error !== null &&
      "message" in body.error &&
      typeof body.error.message === "string"
    ) {
      message = body.error.message.toLowerCase();
    }
  } catch {
    return "PROVIDER_ERROR";
  }

  if (message.includes("no endpoints") && message.includes("data policy")) {
    return "NO_ENDPOINTS_MATCHING_DATA_POLICY";
  }
  if (message.includes("credit") || message.includes("balance")) {
    return "INSUFFICIENT_CREDITS";
  }
  if (message.includes("key") || message.includes("auth")) {
    return "AUTHENTICATION_REJECTED";
  }
  if (message.includes("schema") || message.includes("response_format")) {
    return "STRUCTURED_OUTPUT_REJECTED";
  }
  if (message.includes("rate limit") || message.includes("too many requests")) {
    return "RATE_LIMITED";
  }
  if (message.includes("model")) return "MODEL_REJECTED";
  return "PROVIDER_ERROR";
}

const CompletionSchema = z
  .object({
    choices: z.array(
      z.object({
        message: z.object({ content: z.string().nullable() }).passthrough(),
      }),
    ),
  })
  .passthrough();

export function createOpenRouterAdapter(
  config: OpenRouterConfig,
  fetcher: typeof fetch = fetch,
) {
  const allowNonZdr = config.allowNonZdr ?? false;
  assertOpenRouterPrivacySettings({
    model: config.model,
    allowNonZdr,
    nodeEnv: config.nodeEnv,
    ...(config.allowDataCollectionFallback === undefined
      ? {}
      : { allowDataCollectionFallback: config.allowDataCollectionFallback }),
  });
  const endpoint = new URL(
    "/api/v1/chat/completions",
    config.baseUrl ?? "https://openrouter.ai",
  );
  let dataCollectionFallbackRequired = false;
  const canUseDataCollectionFallback =
    config.nodeEnv !== "production" &&
    allowNonZdr &&
    config.allowDataCollectionFallback === true;

  return {
    async requestStructuredOutput<T>(request: StructuredRequest<T>): Promise<T> {
      let attemptNumber = 0;
      let dataCollection: "deny" | "allow" = dataCollectionFallbackRequired
        ? "allow"
        : "deny";
      while (true) {
        await request.beforeRequest?.();
        const provider = {
          require_parameters: true as const,
          data_collection: dataCollection,
          zdr: !allowNonZdr,
        };
        const requestBody = JSON.stringify({
          model: config.model,
          messages: [
            { role: "system", content: request.systemPrompt },
            { role: "user", content: request.userPrompt },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: request.schemaName,
              strict: true,
              schema: request.jsonSchema,
            },
          },
          provider,
        });
        const inputBytes = new TextEncoder().encode(requestBody).byteLength;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
        const startedAt = performance.now();
        const baseAttempt = {
          schemaName: request.schemaName,
          attemptNumber: ++attemptNumber,
          dataCollection: provider.data_collection,
          zdr: provider.zdr,
          requireParameters: provider.require_parameters,
          inputBytes,
          ...(request.requestContext ? { requestContext: request.requestContext } : {}),
        };
        let httpStatus: number | null = null;
        let reported = false;
        const reportAttempt = (
          safeReason: OpenRouterSafeReason | "OK",
          timedOut = false,
        ) => {
          const attempt = {
            ...baseAttempt,
            httpStatus,
            durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
            timedOut,
            safeReason,
          };
          config.onRequestAttempt?.(attempt);
          request.onRequestAttempt?.(attempt);
          reported = true;
        };

        try {
          const response = await fetcher(endpoint, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              "Content-Type": "application/json",
            },
            body: requestBody,
            signal: controller.signal,
          });
          httpStatus = response.status;

          if (!response.ok) {
            const providerReason = await classifyProviderFailure(response);
            if (controller.signal.aborted) {
              reportAttempt("REQUEST_TIMEOUT", true);
              throw new OpenRouterError(
                "PROVIDER_UNAVAILABLE",
                response.status,
                "REQUEST_TIMEOUT",
              );
            }
            reportAttempt(providerReason);
            if (
              canUseDataCollectionFallback &&
              dataCollection === "deny" &&
              providerReason === "NO_ENDPOINTS_MATCHING_DATA_POLICY"
            ) {
              dataCollectionFallbackRequired = true;
              dataCollection = "allow";
              config.onDataCollectionFallback?.();
              request.onDataCollectionFallback?.();
              continue;
            }
            throw new OpenRouterError(
              response.status === 429
                ? "PROVIDER_RATE_LIMITED"
                : response.status >= 500
                  ? "PROVIDER_UNAVAILABLE"
                  : "PROVIDER_REJECTED_REQUEST",
              response.status,
              providerReason,
            );
          }

          let body: unknown;
          try {
            body = await response.json();
          } catch {
            const timedOut = controller.signal.aborted;
            const safeReason = timedOut
              ? "REQUEST_TIMEOUT"
              : "INVALID_PROVIDER_RESPONSE";
            reportAttempt(safeReason, timedOut);
            throw new OpenRouterError(
              timedOut ? "PROVIDER_UNAVAILABLE" : "INVALID_PROVIDER_RESPONSE",
              response.status,
              safeReason,
            );
          }
          const parsedResponse = CompletionSchema.safeParse(body);
          const content = parsedResponse.success
            ? parsedResponse.data.choices[0]?.message.content
            : null;
          if (!content) {
            reportAttempt("INVALID_PROVIDER_RESPONSE");
            throw new OpenRouterError(
              "INVALID_PROVIDER_RESPONSE",
              response.status,
              "INVALID_PROVIDER_RESPONSE",
            );
          }

          let structured: unknown;
          try {
            structured = JSON.parse(content) as unknown;
          } catch {
            reportAttempt("INVALID_STRUCTURED_OUTPUT");
            throw new OpenRouterError(
              "INVALID_STRUCTURED_OUTPUT",
              response.status,
              "INVALID_STRUCTURED_OUTPUT",
            );
          }
          const validated = request.validator.safeParse(structured);
          if (!validated.success) {
            reportAttempt("INVALID_STRUCTURED_OUTPUT");
            throw new OpenRouterError(
              "INVALID_STRUCTURED_OUTPUT",
              response.status,
              "INVALID_STRUCTURED_OUTPUT",
            );
          }
          reportAttempt("OK");
          return validated.data;
        } catch (error) {
          if (!reported) {
            const timedOut = controller.signal.aborted;
            const safeReason = timedOut ? "REQUEST_TIMEOUT" : "NETWORK_ERROR";
            reportAttempt(safeReason, timedOut);
            if (error instanceof OpenRouterError) throw error;
            throw new OpenRouterError("PROVIDER_UNAVAILABLE", undefined, safeReason);
          }
          if (error instanceof OpenRouterError) throw error;
          throw new OpenRouterError("PROVIDER_UNAVAILABLE");
        } finally {
          clearTimeout(timeout);
        }
      }
    },
  };
}
