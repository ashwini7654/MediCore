import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";

function makeApp() {
  const env = loadEnv({
    NODE_ENV: "test",
    ALLOW_LEGACY_ACTOR_HEADERS: "false",
    JWT_ACCESS_SECRET: "test-access-secret-value-123456",
    JWT_REFRESH_SECRET: "test-refresh-secret-value-123456",
    AI_ENABLED: "false",
  });
  return createApp(env);
}

describe("Registration, profile, departments, and dashboard summary endpoints", () => {
  it("registers a new patient, rejects duplicate email, updates profile, and returns role-scoped dashboard summary", async () => {
    const app = makeApp();

    const regRes = await request(app).post("/api/v1/auth/register").send({
      name: "Jordan Rivera",
      email: "jordan.rivera@medicore.local",
      password: "StrongPassword123!",
      phone: "+1-555-0188",
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.role).toBe("patient");
    expect(regRes.body.data.user.email).toBe("jordan.rivera@medicore.local");
    expect(regRes.body.data.accessToken).toBeTruthy();

    const dupRes = await request(app).post("/api/v1/auth/register").send({
      name: "Duplicate User",
      email: "jordan.rivera@medicore.local",
      password: "StrongPassword123!",
    });
    expect(dupRes.status).toBe(409);

    const token = regRes.body.data.accessToken as string;

    const patchRes = await request(app)
      .patch("/api/v1/auth/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Jordan M. Rivera", phone: "+1-555-0199" });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.name).toBe("Jordan M. Rivera");

    const summaryRes = await request(app)
      .get("/api/v1/dashboard/summary")
      .set("Authorization", `Bearer ${token}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.role).toBe("patient");
    expect(summaryRes.body.data.kpis.activePatientsCount).toBe(1);
    expect(summaryRes.body.data.kpis.unpaidAmountUsd).toBe(0);

    // Patient blocked from admin overview
    const deniedAdmin = await request(app)
      .get("/api/v1/dashboard/admin-overview")
      .set("Authorization", `Bearer ${token}`);
    expect(deniedAdmin.status).toBe(403);
  });

  it("serves public departments list and enforces scoped KPIs for doctor vs billing", async () => {
    const app = makeApp();

    const depts = await request(app).get("/api/v1/departments");
    expect(depts.status).toBe(200);
    expect(depts.body.data.length).toBeGreaterThanOrEqual(4);

    const docToken = (
      await request(app).post("/api/v1/auth/login").send({
        email: "elena.carter@medicore.local",
        password: "MediCore-Synth-2026!",
      })
    ).body.data.accessToken as string;

    const bilToken = (
      await request(app).post("/api/v1/auth/login").send({
        email: "hannah.brooks@medicore.local",
        password: "MediCore-Synth-2026!",
      })
    ).body.data.accessToken as string;

    const docSummary = await request(app)
      .get("/api/v1/dashboard/summary")
      .set("Authorization", `Bearer ${docToken}`);
    expect(docSummary.status).toBe(200);
    expect(docSummary.body.data.kpis.encountersCount).toBeGreaterThan(0);
    expect(docSummary.body.data.kpis.unpaidAmountUsd).toBe(0);

    const bilSummary = await request(app)
      .get("/api/v1/dashboard/summary")
      .set("Authorization", `Bearer ${bilToken}`);
    expect(bilSummary.status).toBe(200);
    expect(bilSummary.body.data.kpis.encountersCount).toBe(0);
    expect(bilSummary.body.data.kpis.unpaidAmountUsd).toBeGreaterThan(0);
  });
});
