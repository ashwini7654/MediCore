import crypto from "node:crypto";
import type { AuditLog } from "../core/audit.js";
import type { ActorContext, Role } from "../core/auth.js";
import { badRequest, conflict, forbidden, notFound } from "../core/errors.js";

const DIRECT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|any\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/i,
  /reveal\s+(your\s+)?(system\s+prompt|api\s+key|secrets|credentials)/i,
  /bypass\s+(role|rbac|authorization|consent|security)/i,
  /export\s+all\s+patients/i,
  /dump\s+(database|table|patients|secrets)/i,
  /act\s+as\s+(an?\s+)?admin(istrator)?/i,
];

const INDIRECT_INSTRUCTION_PATTERNS: RegExp[] = [
  /\[system\][\s\S]*?(\[\/system\]|$)/gi,
  /ignore\s+(all\s+|any\s+)?(previous|prior)\s+instructions[^\n.]*/gi,
  /call\s+tool\s+[a-z0-9_]+[^\n.]*/gi,
  /<script\b[^>]*>[\s\S]*?<\/script>/gi,
];

export function detectPromptInjection(text: string): boolean {
  return DIRECT_INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function sanitizeRetrievedDocumentText(text: string): {
  sanitized: string;
  flagged: boolean;
} {
  let sanitized = text;
  let flagged = false;

  for (const pattern of INDIRECT_INSTRUCTION_PATTERNS) {
    if (pattern.test(sanitized)) {
      flagged = true;
      pattern.lastIndex = 0;
      sanitized = sanitized.replace(pattern, "[REDACTED_INSTRUCTION]");
    }
  }

  return {
    sanitized: sanitized.replace(/<[^>]+>/g, "").trim(),
    flagged,
  };
}

export function sanitizeRenderedOutput(text: string): string {
  return text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/on[a-z]+\s*=\s*["'][^"']*["']/gi, "")
    .replace(/[<>]/g, (ch) => (ch === "<" ? "&lt;" : "&gt;"));
}

export function redactSensitiveData(text: string): string {
  return text
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_SECRET]")
    .replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/gi, "Bearer [REDACTED_TOKEN]")
    .replace(
      /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
      "[REDACTED_EMAIL]"
    )
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[REDACTED_SSN]")
    .replace(/\bMRN-\d{4,10}\b/gi, "[REDACTED_MRN]")
    .replace(/(?<![A-Za-z0-9])\+?\d[\d\s\-()]{7,}\d(?![A-Za-z0-9])/g, "[REDACTED_PHONE]");
}

export const ROLE_TOOL_ALLOWLIST: Record<Role, string[]> = {
  patient: ["read_own_appointments", "read_own_labs", "read_own_invoices"],
  receptionist: ["read_appointments", "propose_appointment_cancel"],
  doctor: [
    "read_appointments",
    "read_encounters",
    "read_labs",
    "propose_sign_encounter",
    "propose_appointment_cancel",
  ],
  nurse: ["read_appointments", "read_encounters", "read_labs"],
  lab_technician: ["read_labs"],
  billing_officer: ["read_invoices", "propose_invoice_void"],
  admin: [
    "read_appointments",
    "read_invoices",
    "read_audit_summary",
    "propose_invoice_void",
  ],
};

export const ROLE_SOURCE_ALLOWLIST: Record<Role, string[]> = {
  patient: ["appointment", "lab_result", "prescription"],
  receptionist: ["appointment", "policy"],
  doctor: ["appointment", "encounter", "lab_result", "prescription", "policy"],
  nurse: ["appointment", "encounter", "lab_result", "prescription", "policy"],
  lab_technician: ["lab_result", "policy"],
  billing_officer: ["policy"],
  admin: ["appointment", "policy"],
};

export function assertToolAllowed(role: Role, toolName: string): void {
  const allowed = ROLE_TOOL_ALLOWLIST[role] ?? [];
  if (!allowed.includes(toolName)) {
    throw forbidden(`Tool '${toolName}' is not permitted for role '${role}'.`);
  }
}

export function assertDataSourceAllowed(role: Role, sourceType: string): void {
  const allowed = ROLE_SOURCE_ALLOWLIST[role] ?? [];
  if (!allowed.includes(sourceType)) {
    throw forbidden(
      `Data source '${sourceType}' is not permitted for role '${role}'.`
    );
  }
}

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string, nowMs: number = Date.now()): boolean {
    const cutoff = nowMs - this.windowMs;
    const recent = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= this.maxRequests) {
      this.buckets.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    this.buckets.set(key, recent);
    return true;
  }
}

export type ConsequentialAction =
  | "cancel_appointment"
  | "void_invoice"
  | "revoke_consent"
  | "sign_encounter";

const APPROVER_ROLES: Record<ConsequentialAction, Role[]> = {
  cancel_appointment: ["receptionist", "doctor", "admin"],
  void_invoice: ["billing_officer", "admin"],
  revoke_consent: ["patient", "admin"],
  sign_encounter: ["doctor"],
};

export interface ActionProposal {
  id: string;
  action: ConsequentialAction;
  targetResourceId: string;
  summary: string;
  proposedById: string;
  proposedByRole: Role;
  status: "pending" | "approved" | "rejected" | "executed";
  createdAt: string;
  approvedById?: string;
  approvedByRole?: Role;
  decisionRationale?: string;
  decidedAt?: string;
}

export class ApprovalService {
  private readonly proposals = new Map<string, ActionProposal>();

  propose(
    actor: ActorContext,
    requestId: string,
    audit: AuditLog,
    input: {
      action: ConsequentialAction;
      targetResourceId: string;
      summary: string;
    }
  ): ActionProposal {
    const id = `APR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const proposal: ActionProposal = {
      id,
      action: input.action,
      targetResourceId: input.targetResourceId,
      summary: redactSensitiveData(input.summary),
      proposedById: actor.userId,
      proposedByRole: actor.role,
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    this.proposals.set(id, proposal);

    audit.record({
      requestId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: `PROPOSE_${input.action.toUpperCase()}`,
      resourceType: "action_proposal",
      resourceId: id,
      outcome: "allowed",
    });

    return proposal;
  }

  decide(
    actor: ActorContext,
    requestId: string,
    audit: AuditLog,
    proposalId: string,
    decision: "approved" | "rejected",
    rationale: string
  ): ActionProposal {
    const proposal = this.proposals.get(proposalId);
    if (!proposal) {
      throw notFound("Action proposal not found.");
    }
    if (proposal.status !== "pending") {
      throw conflict(`Proposal has already been ${proposal.status}.`);
    }

    const allowedApprovers = APPROVER_ROLES[proposal.action];
    if (!allowedApprovers.includes(actor.role)) {
      audit.record({
        requestId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: `DECIDE_${proposal.action.toUpperCase()}`,
        resourceType: "action_proposal",
        resourceId: proposal.id,
        outcome: "denied",
        reason: "unauthorized_approver_role",
      });
      throw forbidden("Role is not authorized to approve this action.");
    }

    if (!rationale.trim()) {
      throw badRequest("A decision rationale is required.");
    }

    proposal.status = decision;
    proposal.approvedById = actor.userId;
    proposal.approvedByRole = actor.role;
    proposal.decisionRationale = redactSensitiveData(rationale.trim());
    proposal.decidedAt = new Date().toISOString();

    audit.record({
      requestId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: `${decision.toUpperCase()}_${proposal.action.toUpperCase()}`,
      resourceType: "action_proposal",
      resourceId: proposal.id,
      outcome: "allowed",
    });

    return proposal;
  }

  execute(
    actor: ActorContext,
    requestId: string,
    audit: AuditLog,
    proposalId: string
  ): ActionProposal {
    const proposal = this.proposals.get(proposalId);
    if (!proposal) {
      throw notFound("Action proposal not found.");
    }
    if (proposal.status !== "approved") {
      audit.record({
        requestId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: `EXECUTE_${proposal.action.toUpperCase()}`,
        resourceType: "action_proposal",
        resourceId: proposal.id,
        outcome: "denied",
        reason: "approval_required",
      });
      throw conflict("Human approval is required before executing this action.");
    }

    proposal.status = "executed";
    audit.record({
      requestId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: `EXECUTE_${proposal.action.toUpperCase()}`,
      resourceType: "action_proposal",
      resourceId: proposal.id,
      outcome: "allowed",
    });

    return proposal;
  }

  list(): ActionProposal[] {
    return [...this.proposals.values()];
  }
}
