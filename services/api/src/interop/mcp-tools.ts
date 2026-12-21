import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import type { ActorContext, Role } from "../core/auth.js";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../core/errors.js";
import type { HospitalStore } from "../core/store.js";
import { buildSyntheticFhirBundle, fhirBundleSchema } from "./fhir.js";
import type { SandboxNotificationService } from "./notifications.js";

const UNSAFE_EXEC_PATTERN =
  /(\bSELECT\b|\bDROP\s+TABLE\b|\bDELETE\s+FROM\b|\brm\s+-rf\b|\bcurl\b|\bwget\b|https?:\/\/|file:\/\/|\|\||&&|;\s*sh\b)/i;

function assertNoUnsafeExecution(args: unknown): void {
  const serialized = JSON.stringify(args ?? {});
  if (UNSAFE_EXEC_PATTERN.test(serialized)) {
    throw new ApiError(
      400,
      "UNSAFE_TOOL_ARGUMENT",
      "Tool arguments may not contain arbitrary URLs, SQL, or shell directives."
    );
  }
}

export interface McpToolDescriptor {
  name: string;
  description: string;
  mode: "read" | "write";
  allowedRoles: Role[];
  timeoutMs: number;
  requiresApproval: boolean;
  compensatingTool?: string;
  inputJsonSchema: Record<string, unknown>;
}

const readBundleInputSchema = z.object({
  patientId: z.string().trim().min(2).max(64),
});

const sendReminderInputSchema = z.object({
  channel: z.enum(["email", "sms"]),
  recipient: z.string().trim().min(5).max(120),
  referenceId: z.string().trim().min(2).max(64),
  message: z.string().trim().min(5).max(240),
  idempotencyKey: z.string().trim().min(4).max(128),
  approved: z.boolean().default(false),
});

const sendReminderOutputSchema = z.object({
  notificationId: z.string(),
  status: z.enum(["sent", "failed", "cancelled"]),
  replayed: z.boolean(),
  compensatingAction: z.object({
    tool: z.string(),
    notificationId: z.string(),
  }),
});

const cancelReminderInputSchema = z.object({
  notificationId: z.string().trim().min(2).max(64),
  approved: z.boolean().default(false),
});

const cancelReminderOutputSchema = z.object({
  notificationId: z.string(),
  status: z.literal("cancelled"),
});

export const MCP_TOOL_REGISTRY: McpToolDescriptor[] = [
  {
    name: "fhir_read_patient_bundle",
    description:
      "Read a schema-validated synthetic FHIR R4 Bundle for an authorized patient.",
    mode: "read",
    allowedRoles: ["patient", "doctor", "nurse", "admin"],
    timeoutMs: 2000,
    requiresApproval: false,
    inputJsonSchema: {
      type: "object",
      required: ["patientId"],
      additionalProperties: false,
      properties: {
        patientId: { type: "string", minLength: 2, maxLength: 64 },
      },
    },
  },
  {
    name: "notification_send_appointment_reminder",
    description:
      "Send a sandbox email or SMS appointment reminder with explicit approval and idempotency.",
    mode: "write",
    allowedRoles: ["receptionist", "doctor", "admin"],
    timeoutMs: 3000,
    requiresApproval: true,
    compensatingTool: "notification_cancel_reminder",
    inputJsonSchema: {
      type: "object",
      required: ["channel", "recipient", "referenceId", "message", "idempotencyKey"],
      additionalProperties: false,
      properties: {
        channel: { type: "string", enum: ["email", "sms"] },
        recipient: { type: "string", minLength: 5, maxLength: 120 },
        referenceId: { type: "string", minLength: 2, maxLength: 64 },
        message: { type: "string", minLength: 5, maxLength: 240 },
        idempotencyKey: { type: "string", minLength: 4, maxLength: 128 },
        approved: { type: "boolean" },
      },
    },
  },
  {
    name: "notification_cancel_reminder",
    description:
      "Compensating action that cancels a previously issued sandbox notification record.",
    mode: "write",
    allowedRoles: ["receptionist", "doctor", "admin"],
    timeoutMs: 2000,
    requiresApproval: true,
    inputJsonSchema: {
      type: "object",
      required: ["notificationId"],
      additionalProperties: false,
      properties: {
        notificationId: { type: "string", minLength: 2, maxLength: 64 },
        approved: { type: "boolean" },
      },
    },
  },
];

export class McpToolAdapter {
  private readonly store: HospitalStore;
  private readonly audit: AuditLog;
  private readonly notifications: SandboxNotificationService;

  constructor(
    store: HospitalStore,
    audit: AuditLog,
    notifications: SandboxNotificationService
  ) {
    this.store = store;
    this.audit = audit;
    this.notifications = notifications;
  }

  listForRole(role: Role): McpToolDescriptor[] {
    return MCP_TOOL_REGISTRY.filter((tool) => tool.allowedRoles.includes(role));
  }

  async invoke(
    actor: ActorContext,
    requestId: string,
    toolName: string,
    rawArgs: unknown
  ) {
    const descriptor = MCP_TOOL_REGISTRY.find((t) => t.name === toolName);
    if (!descriptor) {
      throw notFound(`Tool '${toolName}' is not registered.`);
    }

    if (!descriptor.allowedRoles.includes(actor.role)) {
      this.audit.record({
        requestId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: `MCP_INVOKE_${toolName.toUpperCase()}`,
        resourceType: "mcp_tool",
        resourceId: toolName,
        outcome: "denied",
        reason: "role_not_allowed",
      });
      throw forbidden(`Role '${actor.role}' may not invoke '${toolName}'.`);
    }

    assertNoUnsafeExecution(rawArgs);

    const executeWithTimeout = async () => {
      if (toolName === "fhir_read_patient_bundle") {
        const args = readBundleInputSchema.parse(rawArgs);
        if (actor.role === "patient" && args.patientId !== actor.patientId) {
          throw forbidden("Patients may only read their own FHIR bundle.");
        }
        const patient = this.store.patients.find((p) => p.id === args.patientId);
        if (!patient) {
          throw notFound("Patient record not found.");
        }
        if (
          (actor.role === "doctor" || actor.role === "nurse") &&
          patient.consentStatus === "revoked"
        ) {
          throw forbidden("Patient consent has been revoked.");
        }
        const bundle = buildSyntheticFhirBundle(
          this.store,
          patient.id,
          actor.role !== "admin"
        );
        // Validate output contract before returning to model
        return fhirBundleSchema.parse(bundle);
      }

      if (toolName === "notification_send_appointment_reminder") {
        const args = sendReminderInputSchema.parse(rawArgs);
        if (!args.approved) {
          this.audit.record({
            requestId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: "MCP_WRITE_UNAPPROVED",
            resourceType: "mcp_tool",
            resourceId: toolName,
            outcome: "denied",
            reason: "explicit_approval_required",
          });
          throw conflict(
            "Explicit user approval is required before executing write tool."
          );
        }
        const sent = await this.notifications.send(actor, requestId, this.audit, {
          channel: args.channel,
          recipient: args.recipient,
          template: "appointment_reminder",
          referenceId: args.referenceId,
          message: args.message,
          idempotencyKey: args.idempotencyKey,
        });
        return sendReminderOutputSchema.parse({
          notificationId: sent.record.id,
          status: sent.record.status,
          replayed: sent.replayed,
          compensatingAction: {
            tool: "notification_cancel_reminder",
            notificationId: sent.record.id,
          },
        });
      }

      if (toolName === "notification_cancel_reminder") {
        const args = cancelReminderInputSchema.parse(rawArgs);
        if (!args.approved) {
          throw conflict(
            "Explicit user approval is required before executing compensating write tool."
          );
        }
        const cancelled = this.notifications.cancel(
          actor,
          requestId,
          this.audit,
          args.notificationId
        );
        return cancelReminderOutputSchema.parse({
          notificationId: cancelled.id,
          status: cancelled.status,
        });
      }

      throw badRequest("Unsupported tool invocation.");
    };

    try {
      const output = await Promise.race([
        executeWithTimeout(),
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new ApiError(504, "TOOL_TIMEOUT", "Tool invocation timed out.")
              ),
            descriptor.timeoutMs
          )
        ),
      ]);

      this.audit.record({
        requestId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: `MCP_INVOKE_${toolName.toUpperCase()}`,
        resourceType: "mcp_tool",
        resourceId: toolName,
        outcome: "allowed",
      });

      return {
        tool: toolName,
        mode: descriptor.mode,
        output,
      };
    } catch (err) {
      if (err instanceof z.ZodError) {
        throw badRequest(
          "Invalid tool arguments.",
          err.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          }))
        );
      }
      throw err;
    }
  }
}
