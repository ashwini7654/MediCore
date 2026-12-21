import { Router } from "express";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { forbidden, notFound } from "../core/errors.js";
import { getRequestId, sendData } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";
import { asyncHandler, validateBody } from "../core/validate.js";
import {
  buildSyntheticFhirBundle,
  type FhirExchangeClient,
} from "./fhir.js";
import type { McpToolAdapter } from "./mcp-tools.js";
import {
  notificationInputSchema,
  type SandboxNotificationService,
} from "./notifications.js";

export function createInteropRouter(
  store: HospitalStore,
  audit: AuditLog,
  fhirClient: FhirExchangeClient,
  notifications: SandboxNotificationService,
  mcpAdapter: McpToolAdapter
) {
  const router = Router();

  router.get(
    "/fhir/Patient/:id/bundle",
    requireRoles("patient", "doctor", "nurse", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const patientId = String(req.params.id);
      const patient = store.patients.find((p) => p.id === patientId);

      if (!patient) {
        throw notFound("Patient record not found.");
      }
      if (actor.role === "patient" && patient.id !== actor.patientId) {
        throw forbidden("Patients may only export their own FHIR bundle.");
      }
      if (
        (actor.role === "doctor" || actor.role === "nurse") &&
        patient.consentStatus === "revoked"
      ) {
        throw forbidden("Patient consent has been revoked.");
      }

      const bundle = buildSyntheticFhirBundle(
        store,
        patient.id,
        actor.role !== "admin"
      );

      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "FHIR_EXPORT_BUNDLE",
        resourceType: "fhir_bundle",
        resourceId: patient.id,
        outcome: "allowed",
      });

      sendData(res, 200, bundle);
    }
  );

  router.post(
    "/fhir/resources",
    requireRoles("receptionist", "doctor", "lab_technician", "admin"),
    asyncHandler(async (req, res) => {
      const actor = getActor(res);
      const idempotencyKey = req.header("idempotency-key") ?? undefined;
      const result = await fhirClient.importResource(req.body, {
        idempotencyKey,
      });

      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "FHIR_IMPORT_RESOURCE",
        resourceType: "fhir_resource",
        resourceId: result.record.remoteId,
        outcome: "allowed",
      });

      sendData(res, result.replayed ? 200 : 201, result);
    })
  );

  router.get(
    "/notifications",
    requireRoles("receptionist", "doctor", "admin"),
    (_req, res) => {
      sendData(res, 200, notifications.list());
    }
  );

  router.post(
    "/notifications",
    requireRoles("receptionist", "doctor", "admin"),
    asyncHandler(async (req, res) => {
      const actor = getActor(res);
      const body = validateBody(notificationInputSchema, req);
      const result = await notifications.send(
        actor,
        getRequestId(res),
        audit,
        body
      );
      sendData(res, result.replayed ? 200 : 201, result);
    })
  );

  router.post(
    "/notifications/:id/cancel",
    requireRoles("receptionist", "doctor", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const cancelled = notifications.cancel(
        actor,
        getRequestId(res),
        audit,
        String(req.params.id)
      );
      sendData(res, 200, cancelled);
    }
  );

  router.get("/mcp/tools", (_req, res) => {
    const actor = getActor(res);
    sendData(res, 200, mcpAdapter.listForRole(actor.role));
  });

  router.post(
    "/mcp/tools/:toolName/invoke",
    asyncHandler(async (req, res) => {
      const actor = getActor(res);
      const result = await mcpAdapter.invoke(
        actor,
        getRequestId(res),
        String(req.params.toolName),
        req.body
      );
      sendData(res, 200, result);
    })
  );

  return router;
}
