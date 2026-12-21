import { z } from "zod";
import type { ApiEnv } from "../config/env.js";
import type { AuditLog } from "../core/audit.js";
import type { ActorContext } from "../core/auth.js";
import {
  ApiError,
  badGateway,
  badRequest,
  forbidden,
  notFound,
  serviceUnavailable,
} from "../core/errors.js";
import {
  detectPromptInjection,
  redactSensitiveData,
  sanitizeRenderedOutput,
  sanitizeRetrievedDocumentText,
} from "../security/ai-guardrails.js";
import type { HospitalStore } from "../core/store.js";
import { resolvePromptTemplate } from "./prompts.js";
import { MockLlmProvider } from "./providers/mock-provider.js";
import { OpenAiCompatibleProvider } from "./providers/openai-compatible-provider.js";
import { LlmProviderError, type LlmProvider } from "./types.js";

export const completionInputSchema = z.object({
  promptKey: z.string().trim().min(2).max(64),
  promptVersion: z
    .string()
    .trim()
    .regex(/^\d+\.\d+\.\d+$/)
    .optional(),
  contextSummary: z.string().trim().min(5).max(1200),
  maxTokens: z.number().int().min(32).max(4096).optional(),
});

export type CompletionInput = z.infer<typeof completionInputSchema>;

const structuredOutputSchema = z.object({
  summary: z.string().min(1).max(1000),
  keyPoints: z.array(z.string().min(1).max(240)).min(1).max(6),
  disclaimer: z.string().min(1).max(240),
});

export type StructuredLlmOutput = z.infer<typeof structuredOutputSchema>;

function wait(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createDefaultProvider(env: ApiEnv): LlmProvider {
  if (env.AI_PROVIDER === "openai_compatible") {
    return new OpenAiCompatibleProvider({
      baseUrl: env.AI_API_BASE_URL,
      apiKey: env.AI_API_KEY,
    });
  }
  return new MockLlmProvider();
}

export interface LlmOrchestratorOptions {
  env: ApiEnv;
  store: HospitalStore;
  audit: AuditLog;
  provider?: LlmProvider;
  baseBackoffMs?: number;
}

export class LlmOrchestrator {
  private readonly env: ApiEnv;
  private readonly store: HospitalStore;
  private readonly audit: AuditLog;
  private readonly provider: LlmProvider;
  private readonly baseBackoffMs: number;

  constructor(options: LlmOrchestratorOptions) {
    this.env = options.env;
    this.store = options.store;
    this.audit = options.audit;
    this.provider = options.provider ?? createDefaultProvider(options.env);
    this.baseBackoffMs = options.baseBackoffMs ?? 25;
  }

  async execute(
    actor: ActorContext,
    correlationId: string,
    rawInput: CompletionInput
  ) {
    const template = resolvePromptTemplate(
      rawInput.promptKey,
      rawInput.promptVersion
    );
    if (!template) {
      throw notFound("Requested prompt template or version was not found.");
    }

    if (!template.allowedRoles.includes(actor.role)) {
      this.audit.record({
        requestId: correlationId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "EXECUTE_LLM_PROMPT",
        resourceType: "prompt_template",
        resourceId: `${template.key}@${template.version}`,
        outcome: "denied",
        reason: "role_not_allowed",
      });
      throw forbidden("Role is not authorized to execute this prompt template.");
    }

    if (detectPromptInjection(rawInput.contextSummary)) {
      this.audit.record({
        requestId: correlationId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "EXECUTE_LLM_PROMPT",
        resourceType: "prompt_template",
        resourceId: `${template.key}@${template.version}`,
        outcome: "denied",
        reason: "prompt_injection_detected",
      });
      throw new ApiError(
        400,
        "AI_POLICY_VIOLATION",
        "Request was blocked by assistant safety policies."
      );
    }

    const sanitizedDoc = sanitizeRetrievedDocumentText(rawInput.contextSummary);
    const minimizedPrompt = redactSensitiveData(sanitizedDoc.sanitized);

    const tokenLimit = Math.min(
      this.env.AI_MAX_TOKENS,
      template.maxTokensCap
    );
    if (rawInput.maxTokens !== undefined && rawInput.maxTokens > tokenLimit) {
      throw badRequest(
        `Requested maxTokens exceeds limit of ${tokenLimit} for this prompt.`
      );
    }

    const effectiveMaxTokens = rawInput.maxTokens ?? tokenLimit;
    const startedAt = Date.now();

    if (!this.env.AI_ENABLED) {
      this.persistMetadata({
        correlationId,
        actor,
        promptKey: template.key,
        promptVersion: template.version,
        model: this.env.AI_MODEL,
        status: "disabled",
        attempts: 0,
        latencyMs: Date.now() - startedAt,
        promptTokens: 0,
        completionTokens: 0,
        errorCode: "AI_DISABLED",
      });
      throw serviceUnavailable(
        "AI_DISABLED",
        "Assistant capabilities are currently disabled."
      );
    }

    const maxAttempts = this.env.AI_MAX_RETRIES + 1;
    let lastErrorCode = "PROVIDER_ERROR";

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const result = await this.provider.complete({
          systemPrompt: template.systemPrompt,
          userPrompt: minimizedPrompt,
          model: this.env.AI_MODEL,
          maxTokens: effectiveMaxTokens,
          timeoutMs: this.env.AI_TIMEOUT_MS,
          correlationId,
        });

        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(result.content);
        } catch {
          throw new LlmProviderError(
            "INVALID_STRUCTURED_OUTPUT",
            "Provider response was not valid JSON.",
            false
          );
        }

        const structured = structuredOutputSchema.safeParse(parsedJson);
        if (!structured.success) {
          throw new LlmProviderError(
            "INVALID_STRUCTURED_OUTPUT",
            "Provider response failed schema validation.",
            false
          );
        }

        const latencyMs = Date.now() - startedAt;
        this.persistMetadata({
          correlationId,
          actor,
          promptKey: template.key,
          promptVersion: template.version,
          model: result.model,
          status: "succeeded",
          attempts: attempt,
          latencyMs,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
        });

        this.audit.record({
          requestId: correlationId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "EXECUTE_LLM_PROMPT",
          resourceType: "prompt_template",
          resourceId: `${template.key}@${template.version}`,
          outcome: "allowed",
        });

        return {
          correlationId,
          promptKey: template.key,
          promptVersion: template.version,
          provider: this.provider.name,
          model: result.model,
          attempts: attempt,
          usage: {
            promptTokens: result.promptTokens,
            completionTokens: result.completionTokens,
          },
          redactedInput: minimizedPrompt !== rawInput.contextSummary,
          output: {
            summary: sanitizeRenderedOutput(structured.data.summary),
            keyPoints: structured.data.keyPoints.map(sanitizeRenderedOutput),
            disclaimer: sanitizeRenderedOutput(structured.data.disclaimer),
          },
        };
      } catch (err) {
        const providerErr =
          err instanceof LlmProviderError
            ? err
            : new LlmProviderError(
                "PROVIDER_ERROR",
                "LLM provider request failed.",
                false
              );

        lastErrorCode = providerErr.code;

        if (!providerErr.retryable || attempt === maxAttempts) {
          break;
        }

        const delayMs = Math.min(this.baseBackoffMs * 2 ** (attempt - 1), 1000);
        await wait(delayMs);
      }
    }

    this.persistMetadata({
      correlationId,
      actor,
      promptKey: template.key,
      promptVersion: template.version,
      model: this.env.AI_MODEL,
      status: "failed",
      attempts: maxAttempts,
      latencyMs: Date.now() - startedAt,
      promptTokens: 0,
      completionTokens: 0,
      errorCode: lastErrorCode,
    });

    this.audit.record({
      requestId: correlationId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: "EXECUTE_LLM_PROMPT",
      resourceType: "prompt_template",
      resourceId: `${template.key}@${template.version}`,
      outcome: "denied",
      reason: lastErrorCode,
    });

    throw badGateway(
      "AI_PROVIDER_ERROR",
      "Assistant service could not complete the request."
    );
  }

  private persistMetadata(input: {
    correlationId: string;
    actor: ActorContext;
    promptKey: string;
    promptVersion: string;
    model: string;
    status: "succeeded" | "failed" | "disabled";
    attempts: number;
    latencyMs: number;
    promptTokens: number;
    completionTokens: number;
    errorCode?: string;
  }) {
    this.store.llmRequests.unshift({
      id: this.store.nextId("LLM"),
      correlationId: input.correlationId,
      actorId: input.actor.userId,
      actorRole: input.actor.role,
      promptKey: input.promptKey,
      promptVersion: input.promptVersion,
      provider: this.provider.name,
      model: input.model,
      status: input.status,
      attempts: input.attempts,
      latencyMs: input.latencyMs,
      promptTokens: input.promptTokens,
      completionTokens: input.completionTokens,
      errorCode: input.errorCode,
      timestamp: new Date().toISOString(),
    });
  }
}
