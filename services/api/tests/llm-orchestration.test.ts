import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { LlmProviderError, type LlmProvider } from "../src/llm/types.js";

function actorHeaders(
  role: string,
  userId: string,
  department = "Cardiology"
) {
  return {
    "x-actor-role": role,
    "x-actor-id": userId,
    "x-actor-department": department,
  };
}

describe("LLM orchestration layer", () => {
  it("executes versioned prompts with deterministic mock provider and stores metadata only", async () => {
    const env = loadEnv({
      NODE_ENV: "test",
      AI_ENABLED: "true",
      AI_PROVIDER: "mock",
      AI_MODEL: "medicore-mock-v1",
      AI_MAX_TOKENS: "512",
    });
    const app = createApp(env);
    const doctor = actorHeaders("doctor", "DOC-3001");
    const admin = actorHeaders("admin", "ADM-7001", "Operations");

    const promptsRes = await request(app)
      .get("/api/v1/assistant/prompts")
      .set(doctor);
    expect(promptsRes.status).toBe(200);
    expect(
      promptsRes.body.data.prompts.some(
        (p: { key: string; version: string }) =>
          p.key === "clinical_summary" && p.version === "1.0.0"
      )
    ).toBe(true);
    expect(Array.isArray(promptsRes.body.data.allowedTools)).toBe(true);

    const sensitivePhrase = "SYNTHETIC_PATIENT_SECRET_MARKER";
    const completeRes = await request(app)
      .post("/api/v1/assistant/complete")
      .set(doctor)
      .set("X-Request-Id", "corr-llm-success-1")
      .send({
        promptKey: "clinical_summary",
        promptVersion: "1.0.0",
        contextSummary: `Summarize visit notes containing ${sensitivePhrase}`,
        maxTokens: 256,
      });

    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.correlationId).toBe("corr-llm-success-1");
    expect(completeRes.body.data.provider).toBe("mock");
    expect(completeRes.body.data.output.summary).toBeTruthy();
    expect(completeRes.body.data.output.keyPoints.length).toBeGreaterThan(0);

    const metaRes = await request(app)
      .get("/api/v1/assistant/requests")
      .set(admin);
    expect(metaRes.status).toBe(200);
    expect(metaRes.body.data[0].correlationId).toBe("corr-llm-success-1");
    expect(metaRes.body.data[0].status).toBe("succeeded");
    expect(JSON.stringify(metaRes.body.data[0])).not.toContain(sensitivePhrase);
  });

  it("enforces role permissions and token limits per prompt template", async () => {
    const env = loadEnv({
      NODE_ENV: "test",
      AI_ENABLED: "true",
      AI_PROVIDER: "mock",
      AI_MAX_TOKENS: "512",
    });
    const app = createApp(env);
    const billing = actorHeaders("billing_officer", "BIL-6001", "Revenue");
    const doctor = actorHeaders("doctor", "DOC-3001");

    const forbiddenRes = await request(app)
      .post("/api/v1/assistant/complete")
      .set(billing)
      .send({
        promptKey: "clinical_summary",
        contextSummary: "Attempt unauthorized clinical prompt",
      });
    expect(forbiddenRes.status).toBe(403);

    const tokenLimitRes = await request(app)
      .post("/api/v1/assistant/complete")
      .set(doctor)
      .send({
        promptKey: "appointment_brief",
        contextSummary: "Check token cap validation",
        maxTokens: 999,
      });
    expect(tokenLimitRes.status).toBe(400);
    expect(tokenLimitRes.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("retries transient provider failures with bounded backoff and recovers", async () => {
    const completeMock = vi
      .fn<LlmProvider["complete"]>()
      .mockRejectedValueOnce(
        new LlmProviderError("PROVIDER_HTTP_503", "Temporary outage", true)
      )
      .mockResolvedValueOnce({
        content: JSON.stringify({
          summary: "Recovered after retry.",
          keyPoints: ["Second attempt succeeded."],
          disclaimer: "Operational summary only.",
        }),
        model: "test-model",
        promptTokens: 30,
        completionTokens: 25,
      });

    const flakyProvider: LlmProvider = {
      name: "flaky",
      complete: completeMock,
    };

    const env = loadEnv({
      NODE_ENV: "test",
      AI_ENABLED: "true",
      AI_MAX_RETRIES: "2",
    });
    const app = createApp(env, {
      llmProvider: flakyProvider,
      llmBaseBackoffMs: 1,
    });

    const res = await request(app)
      .post("/api/v1/assistant/complete")
      .set(actorHeaders("doctor", "DOC-3001"))
      .send({
        promptKey: "clinical_summary",
        contextSummary: "Test retry recovery path",
      });

    expect(res.status).toBe(200);
    expect(res.body.data.attempts).toBe(2);
    expect(completeMock).toHaveBeenCalledTimes(2);
  });

  it("returns safe 502 error when retries are exhausted without leaking upstream secrets", async () => {
    const completeMock = vi
      .fn<LlmProvider["complete"]>()
      .mockRejectedValue(
        new LlmProviderError(
          "PROVIDER_HTTP_502",
          "Upstream error with sk-fake-secret-key",
          true
        )
      );

    const env = loadEnv({
      NODE_ENV: "test",
      AI_ENABLED: "true",
      AI_MAX_RETRIES: "1",
    });
    const app = createApp(env, {
      llmProvider: { name: "failing", complete: completeMock },
      llmBaseBackoffMs: 1,
    });

    const res = await request(app)
      .post("/api/v1/assistant/complete")
      .set(actorHeaders("doctor", "DOC-3001"))
      .set("X-Request-Id", "corr-llm-fail-1")
      .send({
        promptKey: "clinical_summary",
        contextSummary: "Trigger provider failure",
      });

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("AI_PROVIDER_ERROR");
    expect(res.body.error.requestId).toBe("corr-llm-fail-1");
    expect(JSON.stringify(res.body)).not.toContain("sk-fake-secret-key");
    expect(completeMock).toHaveBeenCalledTimes(2);
  });

  it("fails gracefully with 503 when AI is disabled while core APIs stay healthy", async () => {
    const env = loadEnv({
      NODE_ENV: "test",
      AI_ENABLED: "false",
    });
    const app = createApp(env);

    const aiRes = await request(app)
      .post("/api/v1/assistant/complete")
      .set(actorHeaders("doctor", "DOC-3001"))
      .send({
        promptKey: "clinical_summary",
        contextSummary: "AI disabled test request",
      });
    expect(aiRes.status).toBe(503);
    expect(aiRes.body.error.code).toBe("AI_DISABLED");

    const coreRes = await request(app)
      .get("/api/v1/patients")
      .set(actorHeaders("doctor", "DOC-3001"));
    expect(coreRes.status).toBe(200);
  });
});
