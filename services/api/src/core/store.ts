import crypto from "node:crypto";

export type ConsentStatus = "granted" | "restricted" | "revoked";
export type AppointmentStatus =
  | "scheduled"
  | "checked_in"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "waitlisted";
export type EncounterStatus = "open" | "signed";
export type PrescriptionStatus = "active" | "completed" | "hold";
export type LabSpecimenStatus =
  | "ordered"
  | "collected"
  | "processing"
  | "final";
export type InvoiceStatus = "draft" | "issued" | "paid" | "overdue";

export interface Patient {
  id: string;
  mrn: string;
  fullName: string;
  dateOfBirth: string;
  phone: string;
  primaryDoctorId: string;
  department: string;
  consentStatus: ConsentStatus;
  createdAt: string;
}

export interface ProviderSchedule {
  id: string;
  doctorId: string;
  doctorName: string;
  department: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  available: boolean;
}

export interface Appointment {
  id: string;
  patientId: string;
  doctorId: string;
  department: string;
  startTime: string;
  endTime: string;
  reason: string;
  status: AppointmentStatus;
  createdAt: string;
}

export interface Encounter {
  id: string;
  patientId: string;
  doctorId: string;
  department: string;
  encounterDate: string;
  diagnosisCode: string;
  diagnosisSummary: string;
  clinicalNote: string;
  status: EncounterStatus;
  createdAt: string;
  signedAt?: string;
}

export interface Prescription {
  id: string;
  patientId: string;
  doctorId: string;
  encounterId?: string;
  medication: string;
  dosage: string;
  frequency: string;
  status: PrescriptionStatus;
  prescribedAt: string;
}

export interface LabOrder {
  id: string;
  patientId: string;
  orderedByDoctorId: string;
  testName: string;
  specimenStatus: LabSpecimenStatus;
  resultValue?: string;
  unit?: string;
  referenceRange?: string;
  orderedAt: string;
  updatedAt: string;
}

export interface Invoice {
  id: string;
  patientId: string;
  serviceCategory: string;
  amountUsd: number;
  status: InvoiceStatus;
  dueDate: string;
  createdAt: string;
}

export interface ConsentRecord {
  patientId: string;
  status: ConsentStatus;
  scope: string[];
  updatedBy: string;
  updatedAt: string;
}

export interface LlmRequestMetadata {
  id: string;
  correlationId: string;
  actorId: string;
  actorRole: string;
  promptKey: string;
  promptVersion: string;
  provider: string;
  model: string;
  status: "succeeded" | "failed" | "disabled";
  attempts: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  errorCode?: string;
  timestamp: string;
}

export interface HospitalStore {
  patients: Patient[];
  schedules: ProviderSchedule[];
  appointments: Appointment[];
  encounters: Encounter[];
  prescriptions: Prescription[];
  labOrders: LabOrder[];
  invoices: Invoice[];
  consents: ConsentRecord[];
  llmRequests: LlmRequestMetadata[];
  nextId: (prefix: string) => string;
}

export function intervalsOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  const startA = Date.parse(aStart);
  const endA = Date.parse(aEnd);
  const startB = Date.parse(bStart);
  const endB = Date.parse(bEnd);
  return startA < endB && startB < endA;
}

export function createSeedStore(): HospitalStore {
  const patients: Patient[] = [
    {
      id: "PAT-1001",
      mrn: "MRN-40281",
      fullName: "Aarav Nair",
      dateOfBirth: "1989-04-12",
      phone: "+1-555-0101",
      primaryDoctorId: "DOC-3001",
      department: "Cardiology",
      consentStatus: "granted",
      createdAt: "2026-10-01T08:00:00.000Z",
    },
    {
      id: "PAT-1002",
      mrn: "MRN-40282",
      fullName: "Maya Patel",
      dateOfBirth: "1974-09-23",
      phone: "+1-555-0102",
      primaryDoctorId: "DOC-3001",
      department: "Cardiology",
      consentStatus: "granted",
      createdAt: "2026-10-05T09:15:00.000Z",
    },
    {
      id: "PAT-1003",
      mrn: "MRN-40283",
      fullName: "Liam Foster",
      dateOfBirth: "1995-01-30",
      phone: "+1-555-0103",
      primaryDoctorId: "DOC-3002",
      department: "Internal Medicine",
      consentStatus: "restricted",
      createdAt: "2026-10-12T10:30:00.000Z",
    },
    {
      id: "PAT-1004",
      mrn: "MRN-40284",
      fullName: "Chloe Martinez",
      dateOfBirth: "1982-11-08",
      phone: "+1-555-0104",
      primaryDoctorId: "DOC-3001",
      department: "Cardiology",
      consentStatus: "revoked",
      createdAt: "2026-10-20T11:00:00.000Z",
    },
  ];

  return {
    patients,
    schedules: [
      {
        id: "SCH-101",
        doctorId: "DOC-3001",
        doctorName: "Dr. Elena Carter",
        department: "Cardiology",
        startTime: "2026-12-22T09:00:00.000Z",
        endTime: "2026-12-22T12:00:00.000Z",
        timeZone: "UTC",
        available: true,
      },
      {
        id: "SCH-102",
        doctorId: "DOC-3002",
        doctorName: "Dr. Noah Kim",
        department: "Internal Medicine",
        startTime: "2026-12-22T10:00:00.000Z",
        endTime: "2026-12-22T14:00:00.000Z",
        timeZone: "UTC",
        available: true,
      },
    ],
    appointments: [
      {
        id: "APT-501",
        patientId: "PAT-1001",
        doctorId: "DOC-3001",
        department: "Cardiology",
        startTime: "2026-12-22T09:30:00.000Z",
        endTime: "2026-12-22T10:00:00.000Z",
        reason: "Follow-up blood pressure review",
        status: "checked_in",
        createdAt: "2026-12-15T10:00:00.000Z",
      },
      {
        id: "APT-502",
        patientId: "PAT-1002",
        doctorId: "DOC-3001",
        department: "Cardiology",
        startTime: "2026-12-22T10:15:00.000Z",
        endTime: "2026-12-22T10:45:00.000Z",
        reason: "Lipid panel consultation",
        status: "scheduled",
        createdAt: "2026-12-16T11:30:00.000Z",
      },
    ],
    encounters: [
      {
        id: "ENC-701",
        patientId: "PAT-1001",
        doctorId: "DOC-3001",
        department: "Cardiology",
        encounterDate: "2026-12-08",
        diagnosisCode: "I10",
        diagnosisSummary: "Essential hypertension, improving",
        clinicalNote: "Home readings stable; continue current regimen.",
        status: "signed",
        createdAt: "2026-12-08T14:00:00.000Z",
        signedAt: "2026-12-08T15:00:00.000Z",
      },
      {
        id: "ENC-702",
        patientId: "PAT-1002",
        doctorId: "DOC-3001",
        department: "Cardiology",
        encounterDate: "2026-12-19",
        diagnosisCode: "E78.5",
        diagnosisSummary: "Mixed dyslipidemia under review",
        clinicalNote: "Awaiting repeat lipid panel prior to adjustment.",
        status: "open",
        createdAt: "2026-12-19T13:00:00.000Z",
      },
    ],
    prescriptions: [
      {
        id: "RX-801",
        patientId: "PAT-1001",
        doctorId: "DOC-3001",
        encounterId: "ENC-701",
        medication: "Lisinopril",
        dosage: "10 mg",
        frequency: "Once daily",
        status: "active",
        prescribedAt: "2026-12-08T14:30:00.000Z",
      },
    ],
    labOrders: [
      {
        id: "LAB-901",
        patientId: "PAT-1001",
        orderedByDoctorId: "DOC-3001",
        testName: "Basic Metabolic Panel",
        specimenStatus: "final",
        resultValue: "4.2",
        unit: "mmol/L",
        referenceRange: "3.5 - 5.1",
        orderedAt: "2026-12-08T14:20:00.000Z",
        updatedAt: "2026-12-09T09:00:00.000Z",
      },
      {
        id: "LAB-902",
        patientId: "PAT-1002",
        orderedByDoctorId: "DOC-3001",
        testName: "Lipid Panel",
        specimenStatus: "processing",
        orderedAt: "2026-12-19T13:15:00.000Z",
        updatedAt: "2026-12-20T08:00:00.000Z",
      },
    ],
    invoices: [
      {
        id: "INV-301",
        patientId: "PAT-1001",
        serviceCategory: "Outpatient Cardiology Consult",
        amountUsd: 180,
        status: "issued",
        dueDate: "2027-01-08",
        createdAt: "2026-12-08T16:00:00.000Z",
      },
      {
        id: "INV-302",
        patientId: "PAT-1002",
        serviceCategory: "Diagnostic Laboratory Panel",
        amountUsd: 95,
        status: "overdue",
        dueDate: "2026-12-12",
        createdAt: "2026-11-28T16:00:00.000Z",
      },
    ],
    consents: patients.map((p) => ({
      patientId: p.id,
      status: p.consentStatus,
      scope:
        p.consentStatus === "granted"
          ? ["clinical_care", "laboratory", "billing"]
          : p.consentStatus === "restricted"
            ? ["primary_care_only"]
            : [],
      updatedBy: p.id,
      updatedAt: p.createdAt,
    })),
    llmRequests: [],
    nextId: (prefix: string) =>
      `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
  };
}
