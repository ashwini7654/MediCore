import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { tooManyRequests } from "../core/errors.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";
import { asyncHandler, validateBody } from "../core/validate.js";
import {
  assertDataSourceAllowed,
  assertToolAllowed,
  ROLE_SOURCE_ALLOWLIST,
  ROLE_TOOL_ALLOWLIST,
  type ApprovalService,
  type SlidingWindowRateLimiter,
} from "../security/ai-guardrails.js";
import { PROMPT_TEMPLATES } from "./prompts.js";
import { completionInputSchema, type LlmOrchestrator } from "./service.js";

const toolCheckSchema = z.object({
  toolName: z.string().trim().min(2).max(64),
  sourceType: z.string().trim().min(2).max(64).optional(),
});

const proposeSchema = z.object({
  action: z.enum([
    "cancel_appointment",
    "void_invoice",
    "revoke_consent",
    "sign_encounter",
  ]),
  targetResourceId: z.string().trim().min(2).max(64),
  summary: z.string().trim().min(5).max(300),
});

const decisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  rationale: z.string().trim().min(3).max(240),
});

export function createAssistantRouter(
  store: HospitalStore,
  orchestrator: LlmOrchestrator,
  audit: AuditLog,
  rateLimiter: SlidingWindowRateLimiter,
  approvals: ApprovalService
) {
  const router = Router();

  router.get("/prompts", (_req, res) => {
    const actor = getActor(res);
    const available = PROMPT_TEMPLATES.filter((t) =>
      t.allowedRoles.includes(actor.role)
    ).map((t) => ({
      key: t.key,
      version: t.version,
      owner: t.owner,
      maxTokensCap: t.maxTokensCap,
      changeRationale: t.changeRationale,
    }));

    sendData(res, 200, {
      prompts: available,
      allowedTools: ROLE_TOOL_ALLOWLIST[actor.role],
      allowedSources: ROLE_SOURCE_ALLOWLIST[actor.role],
    });
  });

  router.post(
    "/complete",
    asyncHandler(async (req, res) => {
      const actor = getActor(res);
      if (!rateLimiter.check(`${actor.tenantId}:${actor.userId}`)) {
        throw tooManyRequests("Assistant request rate limit exceeded.");
      }

      const body = validateBody(completionInputSchema, req);
      const correlationId = getRequestId(res);
      const result = await orchestrator.execute(actor, correlationId, body);
      sendData(res, 200, result);
    })
  );

  router.post("/tools/authorize", (req, res) => {
    const actor = getActor(res);
    const body = validateBody(toolCheckSchema, req);
    assertToolAllowed(actor.role, body.toolName);
    if (body.sourceType) {
      assertDataSourceAllowed(actor.role, body.sourceType);
    }

    sendData(res, 200, {
      authorized: true,
      toolName: body.toolName,
      sourceType: body.sourceType ?? null,
    });
  });

  router.get("/proposals", requireRoles("receptionist", "doctor", "billing_officer", "patient", "admin"), (_req, res) => {
    sendData(res, 200, approvals.list());
  });

  router.post("/proposals", (req, res) => {
    const actor = getActor(res);
    const body = validateBody(proposeSchema, req);
    const proposal = approvals.propose(actor, getRequestId(res), audit, body);
    sendData(res, 201, proposal);
  });

  router.post("/proposals/:id/decision", (req, res) => {
    const actor = getActor(res);
    const body = validateBody(decisionSchema, req);
    const proposal = approvals.decide(
      actor,
      getRequestId(res),
      audit,
      req.params.id,
      body.decision,
      body.rationale
    );
    sendData(res, 200, proposal);
  });

  router.post("/proposals/:id/execute", (req, res) => {
    const actor = getActor(res);
    const proposal = approvals.execute(
      actor,
      getRequestId(res),
      audit,
      req.params.id
    );
    sendData(res, 200, proposal);
  });

  router.get("/requests", requireRoles("admin"), (req, res) => {
    const pagination = parsePagination(req);
    sendList(res, store.llmRequests, pagination);
  });

  return router;
}
