import type {
  LlmCompletionRequest,
  LlmCompletionResult,
  LlmProvider,
} from "../types.js";

/**
 * Deterministic local provider used for tests and offline development.
 */
export class MockLlmProvider implements LlmProvider {
  public readonly name = "mock";

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResult> {
    const snippet = request.userPrompt.trim().slice(0, 120);
    const payload = {
      summary: `Processed request (${snippet.length} chars) under ${request.model}.`,
      keyPoints: [
        "Grounded strictly in caller-provided authorized context.",
        "Deterministic local response generated without external calls.",
      ],
      disclaimer:
        "Operational summary only; does not replace clinical or billing review.",
    };

    const content = JSON.stringify(payload);
    const promptTokens = Math.max(12, Math.ceil(request.userPrompt.length / 4));
    const completionTokens = Math.max(20, Math.ceil(content.length / 4));

    return {
      content,
      model: request.model,
      promptTokens: Math.min(promptTokens, request.maxTokens),
      completionTokens: Math.min(completionTokens, request.maxTokens),
    };
  }
}
