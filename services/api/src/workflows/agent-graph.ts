import crypto from "node:crypto";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import type { ActorContext, Role } from "../core/auth.js";
import { ApiError, conflict, forbidden, notFound } from "../core/errors.js";
import { intervalsOverlap, type HospitalStore } from "../core/store.js";
import { isValidTimeZone, type CareWorkflowEngine } from "./engine.js";

export type WorkflowNode =
  | "validate_input"
  | "check_availability"
  | "await_approval"
  | "execute_action"
  | "completed"
  | "escalated"
  | "failed";

export type WorkflowStatus =
  | "running"
  | "waiting_approval"
  | "completed"
  | "escalated"
  | "failed";

export const startBookingWorkflowSchema = z.object({
  patientId: z.string().trim().min(2).max(64),
  doctorId: z.string().trim().min(2).max(64),
  department: z.string().trim().min(2).max(64),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  timeZone: z.string().trim().min(1).max(64).default("UTC"),
  reason: z.string().trim().min(2).max(240),
  idempotencyKey: z.string().trim().min(4).max(128),
  maxSteps: z.number().int().min(1).max(12).default(6),
});

export type StartBookingWorkflowInput = z.infer<
  typeof startBookingWorkflowSchema
>;

export interface WorkflowCheckpoint {
  runId: string;
  currentNode: WorkflowNode;
  status: WorkflowStatus;
  stepsExecuted: number;
  maxSteps: number;
  initiatorId: string;
  initiatorRole: Role;
  input: StartBookingWorkflowInput;
  availabilityChecked: boolean;
  slotAvailable: boolean;
  approved: boolean;
  approverId?: string;
  approverRole?: Role;
  decisionRationale?: string;
  createdAppointmentId?: string;
  escalationReason?: string;
  errorCode?: string;
  history: Array<{ node: WorkflowNode; note: string; timestamp: string }>;
  updatedAt: string;
}

const INITIATOR_ROLES: Role[] = ["patient", "receptionist", "doctor", "admin"];
const APPROVER_ROLES: Role[] = ["receptionist", "doctor", "admin"];

/**
 * Bounded stateful agentic workflow with explicit typed state, conditional
 * transitions, least-privilege tool validation, persisted checkpoints, human
 * approval before consequential booking writes, and idempotent execution.
 */
export class CareWorkflowGraph {
  private readonly store: HospitalStore;
  private readonly audit: AuditLog;
  private readonly engine: CareWorkflowEngine;
  private readonly checkpoints = new Map<string, WorkflowCheckpoint>();
  private readonly runsByIdempotency = new Map<string, string>();

  constructor(
    store: HospitalStore,
    audit: AuditLog,
    engine: CareWorkflowEngine
  ) {
    this.store = store;
    this.audit = audit;
    this.engine = engine;
  }

  private pushHistory(
    cp: WorkflowCheckpoint,
    node: WorkflowNode,
    note: string
  ) {
    const now = new Date().toISOString();
    cp.currentNode = node;
    cp.updatedAt = now;
    cp.history.push({ node, note, timestamp: now });
  }

  private checkIterationBound(cp: WorkflowCheckpoint): boolean {
    cp.stepsExecuted += 1;
    if (cp.stepsExecuted > cp.maxSteps) {
      cp.status = "escalated";
      cp.escalationReason = "max_iterations_exceeded";
      this.pushHistory(cp, "escalated", "Iteration bound exceeded; escalated.");
      return false;
    }
    return true;
  }

  getCheckpoint(runId: string): WorkflowCheckpoint {
    const cp = this.checkpoints.get(runId);
    if (!cp) {
      throw notFound("Workflow run not found.");
    }
    return cp;
  }

  async start(
    actor: ActorContext,
    requestId: string,
    rawInput: StartBookingWorkflowInput
  ): Promise<{ checkpoint: WorkflowCheckpoint; replayed: boolean }> {
    if (!INITIATOR_ROLES.includes(actor.role)) {
      throw forbidden("Role is not permitted to start booking workflows.");
    }

    const existingRunId = this.runsByIdempotency.get(rawInput.idempotencyKey);
    if (existingRunId) {
      return {
        checkpoint: this.getCheckpoint(existingRunId),
        replayed: true,
      };
    }

    const now = new Date().toISOString();
    const runId = `WFR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const cp: WorkflowCheckpoint = {
      runId,
      currentNode: "validate_input",
      status: "running",
      stepsExecuted: 0,
      maxSteps: rawInput.maxSteps,
      initiatorId: actor.userId,
      initiatorRole: actor.role,
      input: rawInput,
      availabilityChecked: false,
      slotAvailable: false,
      approved: false,
      history: [{ node: "validate_input", note: "Workflow started.", timestamp: now }],
      updatedAt: now,
    };

    this.checkpoints.set(runId, cp);
    this.runsByIdempotency.set(rawInput.idempotencyKey, runId);

    // Node 1: validate_input
    if (!this.checkIterationBound(cp)) {
      return { checkpoint: cp, replayed: false };
    }
    if (
      !isValidTimeZone(rawInput.timeZone) ||
      Date.parse(rawInput.endTime) <= Date.parse(rawInput.startTime)
    ) {
      cp.status = "failed";
      cp.errorCode = "INVALID_SLOT_PARAMETERS";
      this.pushHistory(cp, "failed", "Invalid time zone or interval.");
      return { checkpoint: cp, replayed: false };
    }

    const patient = this.store.patients.find((p) => p.id === rawInput.patientId);
    if (!patient) {
      cp.status = "failed";
      cp.errorCode = "PATIENT_NOT_FOUND";
      this.pushHistory(cp, "failed", "Target patient record not found.");
      return { checkpoint: cp, replayed: false };
    }

    // Node 2: check_availability (read-only least-privilege check)
    if (!this.checkIterationBound(cp)) {
      return { checkpoint: cp, replayed: false };
    }
    const overlaps = this.store.appointments.some(
      (existing) =>
        existing.doctorId === rawInput.doctorId &&
        existing.status !== "cancelled" &&
        existing.status !== "waitlisted" &&
        intervalsOverlap(
          existing.startTime,
          existing.endTime,
          rawInput.startTime,
          rawInput.endTime
        )
    );
    cp.availabilityChecked = true;
    cp.slotAvailable = !overlaps;
    this.pushHistory(
      cp,
      "check_availability",
      cp.slotAvailable
        ? "Requested slot is available."
        : "Conflict detected; escalating for manual scheduling."
    );

    if (!cp.slotAvailable) {
      cp.status = "escalated";
      cp.escalationReason = "slot_conflict";
      this.pushHistory(cp, "escalated", "Escalated due to overlapping booking.");
      return { checkpoint: cp, replayed: false };
    }

    // Node 3: pause at await_approval before consequential booking write
    if (!this.checkIterationBound(cp)) {
      return { checkpoint: cp, replayed: false };
    }
    cp.status = "waiting_approval";
    this.pushHistory(
      cp,
      "await_approval",
      "Awaiting human approval prior to creating appointment."
    );

    this.audit.record({
      requestId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: "AGENT_WORKFLOW_PAUSED_FOR_APPROVAL",
      resourceType: "workflow_run",
      resourceId: cp.runId,
      outcome: "allowed",
    });

    return { checkpoint: cp, replayed: false };
  }

  async decideAndResume(
    actor: ActorContext,
    requestId: string,
    runId: string,
    decision: "approved" | "rejected",
    rationale: string
  ): Promise<{ checkpoint: WorkflowCheckpoint; replayed: boolean }> {
    const cp = this.getCheckpoint(runId);

    if (!APPROVER_ROLES.includes(actor.role)) {
      this.audit.record({
        requestId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "AGENT_WORKFLOW_APPROVAL",
        resourceType: "workflow_run",
        resourceId: cp.runId,
        outcome: "denied",
        reason: "unauthorized_approver",
      });
      throw forbidden("Role is not authorized to approve booking workflows.");
    }

    // Idempotent replay when already completed
    if (cp.status === "completed") {
      return { checkpoint: cp, replayed: true };
    }

    if (cp.status !== "waiting_approval") {
      throw conflict(`Workflow cannot be resumed from status '${cp.status}'.`);
    }

    cp.approverId = actor.userId;
    cp.approverRole = actor.role;
    cp.decisionRationale = rationale;

    if (decision === "rejected") {
      cp.approved = false;
      cp.status = "escalated";
      cp.escalationReason = "approval_rejected";
      this.pushHistory(cp, "escalated", "Human reviewer rejected booking.");
      return { checkpoint: cp, replayed: false };
    }

    cp.approved = true;
    if (!this.checkIterationBound(cp)) {
      return { checkpoint: cp, replayed: false };
    }

    // Node 4: execute_action (idempotent booking via engine)
    try {
      const result = await this.engine.bookAppointment(actor, requestId, {
        ...cp.input,
        waitlisted: false,
      });
      cp.createdAppointmentId = result.appointment.id;
      cp.status = "completed";
      this.pushHistory(
        cp,
        "completed",
        `Appointment ${result.appointment.id} booked idempotently.`
      );
      return { checkpoint: cp, replayed: result.replayed };
    } catch (err) {
      cp.status = "escalated";
      cp.escalationReason =
        err instanceof ApiError ? err.code : "EXECUTION_ERROR";
      this.pushHistory(cp, "escalated", "Booking execution conflicted; escalated.");
      return { checkpoint: cp, replayed: false };
    }
  }
}
