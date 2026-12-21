import {
  LlmProviderError,
  type LlmCompletionRequest,
  type LlmCompletionResult,
  type LlmProvider,
} from "../types.js";

interface OpenAiCompatibleOptions {
  baseUrl: string;
  apiKey: string;
}

interface ChatCompletionPayload {
  model?: string;
  choices?: Array<{ message?: { content?: string } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * Server-side adapter for hosted or local OpenAI-compatible chat completion APIs.
 * Keeps credentials strictly on the server and never exposes raw upstream errors.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  public readonly name = "openai_compatible";
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(options: OpenAiCompatibleOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResult> {
    if (!this.baseUrl) {
      throw new LlmProviderError(
        "PROVIDER_NOT_CONFIGURED",
        "LLM endpoint URL is not configured.",
        false
      );
    }

    const endpoint = `${this.baseUrl}/chat/completions`;
    let response: Response;

    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Correlation-Id": request.correlationId,
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: request.model,
          max_tokens: request.maxTokens,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: request.systemPrompt },
            { role: "user", content: request.userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(request.timeoutMs),
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === "TimeoutError";
      throw new LlmProviderError(
        isTimeout ? "PROVIDER_TIMEOUT" : "PROVIDER_UNREACHABLE",
        isTimeout
          ? "LLM provider request timed out."
          : "LLM provider could not be reached.",
        true
      );
    }

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      throw new LlmProviderError(
        `PROVIDER_HTTP_${response.status}`,
        "LLM provider returned an error response.",
        retryable
      );
    }

    const payload = (await response.json()) as ChatCompletionPayload;
    const content = payload.choices?.[0]?.message?.content;

    if (typeof content !== "string" || content.trim().length === 0) {
      throw new LlmProviderError(
        "PROVIDER_EMPTY_RESPONSE",
        "LLM provider returned an empty response.",
        false
      );
    }

    return {
      content,
      model: payload.model ?? request.model,
      promptTokens: payload.usage?.prompt_tokens ?? 0,
      completionTokens: payload.usage?.completion_tokens ?? 0,
    };
  }
}
