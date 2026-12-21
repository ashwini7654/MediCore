import type { AuditLog } from "../core/audit.js";
import type { ActorContext } from "../core/auth.js";
import { badRequest, conflict, notFound } from "../core/errors.js";
import {
  intervalsOverlap,
  type Appointment,
  type HospitalStore,
  type LabSpecimenStatus,
  type PrescriptionStatus,
} from "../core/store.js";

const PRESCRIPTION_TRANSITIONS: Record<PrescriptionStatus, PrescriptionStatus[]> = {
  active: ["hold", "completed"],
  hold: ["active", "completed"],
  completed: [],
};

const LAB_TRANSITIONS: Record<LabSpecimenStatus, LabSpecimenStatus[]> = {
  ordered: ["collected"],
  collected: ["processing"],
  processing: ["final"],
  final: [],
};

export function isValidTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function formatInTimeZone(isoTimestamp: string, timeZone: string): string {
  const date = new Date(isoTimestamp);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export interface BookAppointmentInput {
  patientId: string;
  doctorId: string;
  department: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  reason: string;
  waitlisted?: boolean;
  requireScheduleMatch?: boolean;
  idempotencyKey?: string;
}

/**
 * Concurrency-safe appointment scheduling and care lifecycle state machine.
 */
export class CareWorkflowEngine {
  private readonly store: HospitalStore;
  private readonly audit: AuditLog;
  private readonly providerLocks = new Map<string, Promise<unknown>>();
  private readonly idempotencyResults = new Map<string, Appointment>();

  constructor(store: HospitalStore, audit: AuditLog) {
    this.store = store;
    this.audit = audit;
  }

  private async withProviderLock<T>(
    doctorId: string,
    fn: () => Promise<T> | T
  ): Promise<T> {
    const previous = this.providerLocks.get(doctorId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current);
    this.providerLocks.set(doctorId, chained);

    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.providerLocks.get(doctorId) === chained) {
        this.providerLocks.delete(doctorId);
      }
    }
  }

  async bookAppointment(
    actor: ActorContext,
    requestId: string,
    input: BookAppointmentInput
  ): Promise<{ appointment: Appointment; localWindow: string; replayed: boolean }> {
    if (!isValidTimeZone(input.timeZone)) {
      throw badRequest(`Invalid IANA time zone: ${input.timeZone}`);
    }

    const startMs = Date.parse(input.startTime);
    const endMs = Date.parse(input.endTime);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      throw badRequest("Appointment endTime must be a valid timestamp after startTime.");
    }

    return this.withProviderLock(input.doctorId, () => {
      if (input.idempotencyKey) {
        const existing = this.idempotencyResults.get(input.idempotencyKey);
        if (existing) {
          return {
            appointment: existing,
            localWindow: `${formatInTimeZone(existing.startTime, input.timeZone)} - ${formatInTimeZone(existing.endTime, input.timeZone)}`,
            replayed: true,
          };
        }
      }

      const patient = this.store.patients.find((p) => p.id === input.patientId);
      if (!patient) {
        throw notFound("Patient record not found.");
      }

      if (input.requireScheduleMatch) {
        const fitsSchedule = this.store.schedules.some(
          (slot) =>
            slot.doctorId === input.doctorId &&
            slot.available &&
            Date.parse(slot.startTime) <= startMs &&
            Date.parse(slot.endTime) >= endMs
        );
        if (!fitsSchedule) {
          throw conflict("Requested slot falls outside provider availability.");
        }
      }

      if (!input.waitlisted) {
        const overlapping = this.store.appointments.some(
          (existing) =>
            existing.doctorId === input.doctorId &&
            existing.status !== "cancelled" &&
            existing.status !== "waitlisted" &&
            intervalsOverlap(
              existing.startTime,
              existing.endTime,
              input.startTime,
              input.endTime
            )
        );

        if (overlapping) {
          this.audit.record({
            requestId,
            actorId: actor.userId,
            actorRole: actor.role,
            action: "BOOK_APPOINTMENT",
            resourceType: "appointment",
            resourceId: input.doctorId,
            outcome: "denied",
            reason: "overlapping_slot",
          });
          throw conflict(
            "Provider already has an overlapping appointment in that time slot."
          );
        }
      }

      const appointment: Appointment = {
        id: this.store.nextId("APT"),
        patientId: input.patientId,
        doctorId: input.doctorId,
        department: input.department,
        startTime: input.startTime,
        endTime: input.endTime,
        reason: input.reason,
        status: input.waitlisted ? "waitlisted" : "scheduled",
        createdAt: new Date().toISOString(),
      };

      this.store.appointments.push(appointment);
      if (input.idempotencyKey) {
        this.idempotencyResults.set(input.idempotencyKey, appointment);
      }

      this.audit.record({
        requestId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "BOOK_APPOINTMENT",
        resourceType: "appointment",
        resourceId: appointment.id,
        outcome: "allowed",
      });

      return {
        appointment,
        localWindow: `${formatInTimeZone(appointment.startTime, input.timeZone)} - ${formatInTimeZone(appointment.endTime, input.timeZone)}`,
        replayed: false,
      };
    });
  }

  async cancelAndPromoteWaitlist(
    actor: ActorContext,
    requestId: string,
    appointmentId: string
  ): Promise<{ cancelled: Appointment; promoted: Appointment | null }> {
    const target = this.store.appointments.find((a) => a.id === appointmentId);
    if (!target) {
      throw notFound("Appointment not found.");
    }

    return this.withProviderLock(target.doctorId, () => {
      if (target.status === "completed" || target.status === "cancelled") {
        throw conflict(`Cannot cancel appointment in ${target.status} status.`);
      }

      target.status = "cancelled";
      this.audit.record({
        requestId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "CANCEL_APPOINTMENT",
        resourceType: "appointment",
        resourceId: target.id,
        outcome: "allowed",
      });

      const candidate = this.store.appointments
        .filter(
          (a) =>
            a.doctorId === target.doctorId &&
            a.status === "waitlisted" &&
            !this.store.appointments.some(
              (active) =>
                active.id !== a.id &&
                active.doctorId === a.doctorId &&
                active.status !== "cancelled" &&
                active.status !== "waitlisted" &&
                intervalsOverlap(
                  active.startTime,
                  active.endTime,
                  a.startTime,
                  a.endTime
                )
            )
        )
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];

      if (candidate) {
        candidate.status = "scheduled";
        this.audit.record({
          requestId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "PROMOTE_WAITLIST",
          resourceType: "appointment",
          resourceId: candidate.id,
          outcome: "allowed",
        });
      }

      return {
        cancelled: target,
        promoted: candidate ?? null,
      };
    });
  }

  transitionPrescription(
    actor: ActorContext,
    requestId: string,
    prescriptionId: string,
    nextStatus: PrescriptionStatus
  ) {
    const rx = this.store.prescriptions.find((p) => p.id === prescriptionId);
    if (!rx) {
      throw notFound("Prescription not found.");
    }

    if (!PRESCRIPTION_TRANSITIONS[rx.status].includes(nextStatus)) {
      throw conflict(
        `Cannot transition prescription from ${rx.status} to ${nextStatus}.`
      );
    }

    rx.status = nextStatus;
    this.audit.record({
      requestId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: "TRANSITION_PRESCRIPTION",
      resourceType: "prescription",
      resourceId: rx.id,
      outcome: "allowed",
    });

    return rx;
  }

  transitionLabOrder(
    actor: ActorContext,
    requestId: string,
    labOrderId: string,
    nextStatus: LabSpecimenStatus,
    result?: { resultValue?: string; unit?: string; referenceRange?: string }
  ) {
    const order = this.store.labOrders.find((o) => o.id === labOrderId);
    if (!order) {
      throw notFound("Lab order not found.");
    }

    if (!LAB_TRANSITIONS[order.specimenStatus].includes(nextStatus)) {
      throw conflict(
        `Cannot transition lab order from ${order.specimenStatus} to ${nextStatus}.`
      );
    }

    if (
      nextStatus === "final" &&
      (!result?.resultValue || !result?.unit || !result?.referenceRange)
    ) {
      throw badRequest(
        "Finalizing a lab order requires resultValue, unit, and referenceRange."
      );
    }

    order.specimenStatus = nextStatus;
    if (result?.resultValue !== undefined) order.resultValue = result.resultValue;
    if (result?.unit !== undefined) order.unit = result.unit;
    if (result?.referenceRange !== undefined) {
      order.referenceRange = result.referenceRange;
    }
    order.updatedAt = new Date().toISOString();

    this.audit.record({
      requestId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: "TRANSITION_LAB_ORDER",
      resourceType: "lab_order",
      resourceId: order.id,
      outcome: "allowed",
    });

    return order;
  }
}
