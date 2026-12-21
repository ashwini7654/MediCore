import { Router } from "express";
import { getActor, requireRoles } from "../core/auth.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";
import { asyncHandler, validateBody } from "../core/validate.js";
import { PROMPT_TEMPLATES } from "./prompts.js";
import { completionInputSchema, type LlmOrchestrator } from "./service.js";

export function createAssistantRouter(
  store: HospitalStore,
  orchestrator: LlmOrchestrator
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

    sendData(res, 200, available);
  });

  router.post(
    "/complete",
    asyncHandler(async (req, res) => {
      const actor = getActor(res);
      const body = validateBody(completionInputSchema, req);
      const correlationId = getRequestId(res);
      const result = await orchestrator.execute(actor, correlationId, body);
      sendData(res, 200, result);
    })
  );

  router.get("/requests", requireRoles("admin"), (req, res) => {
    const pagination = parsePagination(req);
    sendList(res, store.llmRequests, pagination);
  });

  return router;
}
