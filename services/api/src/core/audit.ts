import crypto from "node:crypto";
import type { Role } from "./auth.js";

export interface AuditEvent {
  id: string;
  requestId: string;
  actorId: string;
  actorRole: Role | "anonymous";
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: "allowed" | "denied";
  reason?: string;
  timestamp: string;
}

export interface AuditInput {
  requestId: string;
  actorId: string;
  actorRole: Role | "anonymous";
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: "allowed" | "denied";
  reason?: string;
}

/**
 * Records access and mutation metadata without storing sensitive clinical content or secrets.
 */
export class AuditLog {
  private readonly entries: AuditEvent[] = [];

  record(input: AuditInput): AuditEvent {
    const entry: AuditEvent = {
      id: `AUD-${crypto.randomUUID().slice(0, 8)}`,
      requestId: input.requestId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      outcome: input.outcome,
      reason: input.reason,
      timestamp: new Date().toISOString(),
    };
    this.entries.unshift(entry);
    return entry;
  }

  list(): AuditEvent[] {
    return [...this.entries];
  }
}
