import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import type { PostgresHandle } from "../src/db/client.js";
import type { RedisHandle } from "../src/db/redis.js";

function makeFakePostgres(status: "ok" | "error"): PostgresHandle {
  return {
    pool: {} as PostgresHandle["pool"],
    checkReady: vi.fn(async () => status),
    runMigrations: vi.fn(async () => []),
    close: vi.fn(async () => {}),
  };
}

function makeFakeRedis(status: "ok" | "error"): RedisHandle {
  return {
    client: {} as RedisHandle["client"],
    checkReady: vi.fn(async () => status),
    revokeJti: vi.fn(async () => {}),
    isJtiRevoked: vi.fn(async () => false),
    close: vi.fn(async () => {}),
  };
}

describe("Readiness dependency checks", () => {
  it("returns 200 when postgres and redis are healthy", async () => {
    const app = createApp(loadEnv({ NODE_ENV: "test" }), {
      postgres: makeFakePostgres("ok"),
      redis: makeFakeRedis("ok"),
    });

    const res = await request(app).get("/ready");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ready");
    expect(res.body.checks).toEqual({
      process: "ok",
      postgres: "ok",
      redis: "ok",
    });
  });

  it("returns 503 when postgres or redis is unhealthy", async () => {
    const app = createApp(loadEnv({ NODE_ENV: "test" }), {
      postgres: makeFakePostgres("error"),
      redis: makeFakeRedis("ok"),
    });

    const res = await request(app).get("/ready");
    expect(res.status).toBe(503);
    expect(res.body.status).toBe("not_ready");
    expect(res.body.checks.postgres).toBe("error");
    expect(res.body.checks.redis).toBe("ok");
  });
});
