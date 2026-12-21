import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";

const testEnv = loadEnv({ NODE_ENV: "test", API_PORT: "4000" });
const app = createApp(testEnv);

describe("MediCore API base endpoints", () => {
  it("returns ok for GET /health with a generated request id", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("medicore-api");
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("propagates a valid incoming X-Request-Id header", async () => {
    const reqId = "req-medicore-smoke-123";
    const res = await request(app)
      .get("/api/v1/status")
      .set("X-Request-Id", reqId);

    expect(res.status).toBe(200);
    expect(res.headers["x-request-id"]).toBe(reqId);
    expect(res.body.requestId).toBe(reqId);
    expect(res.body.version).toBe("1.0.0");
  });

  it("returns ready for GET /ready", async () => {
    const res = await request(app).get("/ready");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ready");
    expect(res.body.checks.process).toBe("ok");
  });

  it("returns safe 404 JSON for unknown routes", async () => {
    const res = await request(app).get("/api/v1/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(res.body.error.requestId).toBeTruthy();
  });

  it("returns safe 400 JSON for malformed JSON payloads", async () => {
    const res = await request(app)
      .post("/api/v1/status")
      .set("Content-Type", "application/json")
      .send("{invalid-json");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });
});
