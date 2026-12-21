import { describe, expect, it } from "vitest";
import { buildGroundedReply } from "@/lib/assistant";
import {
  APPOINTMENTS,
  ENCOUNTERS,
  INVOICES,
  LAB_ORDERS,
  PATIENTS,
  PRESCRIPTIONS,
} from "@/lib/data";
import {
  canAccessModule,
  DEFAULT_SESSIONS,
  filterAppointmentsForSession,
  filterEncountersForSession,
  filterInvoicesForSession,
  filterLabOrdersForSession,
  filterPatientsForSession,
  filterPrescriptionsForSession,
} from "@/lib/permissions";

describe("Role permissions and record scoping", () => {
  it("excludes revoked-consent patients from doctor encounters and prescriptions", () => {
    const doctor = DEFAULT_SESSIONS.doctor;
    const patients = filterPatientsForSession(doctor, PATIENTS);
    const encounters = filterEncountersForSession(doctor, ENCOUNTERS, PATIENTS);
    const prescriptions = filterPrescriptionsForSession(
      doctor,
      PRESCRIPTIONS,
      PATIENTS
    );

    expect(patients.some((p) => p.id === "PAT-1004")).toBe(false);
    expect(encounters.some((e) => e.patientId === "PAT-1004")).toBe(false);
    expect(encounters.some((e) => e.patientId === "PAT-1003")).toBe(false);
    expect(prescriptions.every((rx) => rx.doctorId === doctor.userId)).toBe(
      true
    );
  });

  it("restricts patient role strictly to own records and finalized labs", () => {
    const patient = DEFAULT_SESSIONS.patient;
    const patients = filterPatientsForSession(patient, PATIENTS);
    const appointments = filterAppointmentsForSession(patient, APPOINTMENTS);
    const labs = filterLabOrdersForSession(patient, LAB_ORDERS, PATIENTS);
    const invoices = filterInvoicesForSession(patient, INVOICES);

    expect(patients.map((p) => p.id)).toEqual([patient.patientId]);
    expect(appointments.every((a) => a.patientId === patient.patientId)).toBe(
      true
    );
    expect(labs.every((o) => o.patientId === patient.patientId)).toBe(true);
    expect(labs.every((o) => o.specimenStatus === "final")).toBe(true);
    expect(invoices.every((inv) => inv.patientId === patient.patientId)).toBe(
      true
    );
  });

  it("prevents billing officers and receptionists from reading clinical records", () => {
    const billing = DEFAULT_SESSIONS.billing_officer;
    const receptionist = DEFAULT_SESSIONS.receptionist;

    expect(canAccessModule("billing_officer", "clinical")).toBe(false);
    expect(canAccessModule("billing_officer", "laboratory")).toBe(false);
    expect(canAccessModule("receptionist", "clinical")).toBe(false);
    expect(canAccessModule("receptionist", "billing")).toBe(false);

    expect(filterEncountersForSession(billing, ENCOUNTERS, PATIENTS)).toEqual(
      []
    );
    expect(
      filterPrescriptionsForSession(receptionist, PRESCRIPTIONS, PATIENTS)
    ).toEqual([]);
  });

  it("prevents lab technicians from accessing billing or clinical encounters", () => {
    const lab = DEFAULT_SESSIONS.lab_technician;

    expect(canAccessModule("lab_technician", "billing")).toBe(false);
    expect(canAccessModule("lab_technician", "clinical")).toBe(false);
    expect(filterInvoicesForSession(lab, INVOICES)).toEqual([]);
    expect(filterEncountersForSession(lab, ENCOUNTERS, PATIENTS)).toEqual([]);
    expect(filterLabOrdersForSession(lab, LAB_ORDERS, PATIENTS).length).toBe(
      LAB_ORDERS.length
    );
  });

  it("returns zero unauthorized citations when billing asks about clinical diagnoses", () => {
    const reply = buildGroundedReply(
      "Show me patient diagnoses and encounters",
      DEFAULT_SESSIONS.billing_officer
    );

    expect(reply.citations).toEqual([]);
    expect(reply.text.toLowerCase()).toContain("does not have access");
    expect(reply.text).not.toContain("I10");
    expect(reply.text).not.toContain("hypertension");
  });
});
