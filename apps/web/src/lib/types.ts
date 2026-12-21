export type Role =
  | "patient"
  | "receptionist"
  | "doctor"
  | "nurse"
  | "lab_technician"
  | "billing_officer"
  | "admin";

export type ModuleKey =
  | "workspace"
  | "patients"
  | "appointments"
  | "clinical"
  | "laboratory"
  | "billing"
  | "admin";

export interface UserSession {
  userId: string;
  name: string;
  role: Role;
  department: string;
  patientId?: string;
}

export interface PatientRecord {
  id: string;
  mrn: string;
  fullName: string;
  dateOfBirth: string;
  phone: string;
  primaryDoctorId: string;
  department: string;
  consentStatus: "granted" | "restricted" | "revoked";
}

export type AppointmentStatus =
  | "scheduled"
  | "checked_in"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "waitlisted";

export interface AppointmentRecord {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  department: string;
  scheduledAt: string;
  reason: string;
  status: AppointmentStatus;
}

export interface EncounterRecord {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  department: string;
  encounterDate: string;
  diagnosisCode: string;
  diagnosisSummary: string;
  clinicalNote: string;
  status: "open" | "signed";
}

export interface PrescriptionRecord {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  medication: string;
  dosage: string;
  frequency: string;
  status: "active" | "completed" | "hold";
  prescribedAt: string;
}

export interface LabOrderRecord {
  id: string;
  patientId: string;
  patientName: string;
  orderedByDoctorId: string;
  testName: string;
  specimenStatus: "ordered" | "collected" | "processing" | "final";
  resultValue?: string;
  unit?: string;
  referenceRange?: string;
  orderedAt: string;
}

export interface InvoiceRecord {
  id: string;
  patientId: string;
  patientName: string;
  serviceCategory: string;
  amountUsd: number;
  status: "draft" | "issued" | "paid" | "overdue";
  dueDate: string;
}

export interface DepartmentRecord {
  id: string;
  name: string;
  leadName: string;
  activeStaff: number;
}

export interface StaffMember {
  id: string;
  name: string;
  role: Role;
  department: string;
  status: "active" | "on_leave";
}

export interface AuditEntry {
  id: string;
  actorName: string;
  actorRole: Role;
  action: string;
  resource: string;
  timestamp: string;
  outcome: "allowed" | "denied";
}

export interface AssistantCitation {
  id: string;
  resourceType:
    | "appointment"
    | "encounter"
    | "prescription"
    | "lab_order"
    | "invoice"
    | "patient";
  label: string;
  href: string;
}

export interface AssistantFeedback {
  rating: "helpful" | "needs_correction";
  correctionNote?: string;
  submittedAt: string;
}

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: "streaming" | "complete" | "cancelled" | "error";
  citations?: AssistantCitation[];
  errorMessage?: string;
  createdAt: string;
  feedback?: AssistantFeedback;
}
