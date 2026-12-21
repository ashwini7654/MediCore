import type {
  AppointmentRecord,
  EncounterRecord,
  InvoiceRecord,
  LabOrderRecord,
  ModuleKey,
  PatientRecord,
  PrescriptionRecord,
  Role,
  UserSession,
} from "./types";

export interface RoleMeta {
  role: Role;
  label: string;
  shortLabel: string;
  description: string;
  allowedModules: ModuleKey[];
}

export const ROLE_ORDER: Role[] = [
  "patient",
  "receptionist",
  "doctor",
  "nurse",
  "lab_technician",
  "billing_officer",
  "admin",
];

export const ROLE_METADATA: Record<Role, RoleMeta> = {
  patient: {
    role: "patient",
    label: "Patient",
    shortLabel: "Patient",
    description:
      "Personal appointments, active prescriptions, released lab results, and invoices.",
    allowedModules: [
      "workspace",
      "appointments",
      "clinical",
      "laboratory",
      "billing",
    ],
  },
  receptionist: {
    role: "receptionist",
    label: "Receptionist",
    shortLabel: "Reception",
    description:
      "Patient registration, scheduling queues, check-ins, and wait-list coordination.",
    allowedModules: ["workspace", "patients", "appointments"],
  },
  doctor: {
    role: "doctor",
    label: "Doctor",
    shortLabel: "Doctor",
    description:
      "Assigned patient encounters, diagnoses, prescriptions, and laboratory review.",
    allowedModules: [
      "workspace",
      "patients",
      "appointments",
      "clinical",
      "laboratory",
    ],
  },
  nurse: {
    role: "nurse",
    label: "Nurse",
    shortLabel: "Nurse",
    description:
      "Department care queue, encounter notes, active medications, and specimen tracking.",
    allowedModules: [
      "workspace",
      "patients",
      "appointments",
      "clinical",
      "laboratory",
    ],
  },
  lab_technician: {
    role: "lab_technician",
    label: "Laboratory Technician",
    shortLabel: "Lab",
    description:
      "Specimen intake, processing queues, and verified laboratory results.",
    allowedModules: ["workspace", "laboratory"],
  },
  billing_officer: {
    role: "billing_officer",
    label: "Billing Officer",
    shortLabel: "Billing",
    description:
      "Patient invoices, payment statuses, and overdue balance follow-up.",
    allowedModules: ["workspace", "billing"],
  },
  admin: {
    role: "admin",
    label: "Hospital Administrator",
    shortLabel: "Admin",
    description:
      "Departments, staff directory, consent oversight, billing summaries, and audit events.",
    allowedModules: [
      "workspace",
      "patients",
      "appointments",
      "billing",
      "admin",
    ],
  },
};

export const MODULE_NAV: { key: ModuleKey; label: string; href: string }[] = [
  { key: "workspace", label: "Overview", href: "/workspace" },
  { key: "patients", label: "Patients", href: "/patients" },
  { key: "appointments", label: "Appointments", href: "/appointments" },
  { key: "clinical", label: "Clinical", href: "/clinical" },
  { key: "laboratory", label: "Laboratory", href: "/laboratory" },
  { key: "billing", label: "Billing", href: "/billing" },
  { key: "admin", label: "Administration", href: "/admin" },
];

export const DEFAULT_SESSIONS: Record<Role, UserSession> = {
  patient: {
    userId: "PAT-1001",
    name: "Aarav Nair",
    role: "patient",
    department: "Outpatient",
    patientId: "PAT-1001",
  },
  receptionist: {
    userId: "STF-2001",
    name: "Priya Menon",
    role: "receptionist",
    department: "Front Desk",
  },
  doctor: {
    userId: "DOC-3001",
    name: "Dr. Elena Carter",
    role: "doctor",
    department: "Cardiology",
  },
  nurse: {
    userId: "NUR-4001",
    name: "Samira Khan",
    role: "nurse",
    department: "Cardiology",
  },
  lab_technician: {
    userId: "LAB-5001",
    name: "David Okafor",
    role: "lab_technician",
    department: "Clinical Laboratory",
  },
  billing_officer: {
    userId: "BIL-6001",
    name: "Hannah Brooks",
    role: "billing_officer",
    department: "Revenue Operations",
  },
  admin: {
    userId: "ADM-7001",
    name: "Rohan Kulkarni",
    role: "admin",
    department: "Hospital Operations",
  },
};

export function canAccessModule(role: Role, moduleKey: ModuleKey): boolean {
  return ROLE_METADATA[role].allowedModules.includes(moduleKey);
}

export function canViewClinicalDetails(role: Role): boolean {
  return role === "doctor" || role === "nurse" || role === "patient";
}

export function canViewLabResults(role: Role): boolean {
  return (
    role === "doctor" ||
    role === "nurse" ||
    role === "lab_technician" ||
    role === "patient"
  );
}

export function canViewBillingDetails(role: Role): boolean {
  return role === "billing_officer" || role === "admin" || role === "patient";
}

export function filterPatientsForSession(
  session: UserSession,
  patients: PatientRecord[]
): PatientRecord[] {
  switch (session.role) {
    case "patient":
      return patients.filter((p) => p.id === session.patientId);
    case "doctor":
      return patients.filter(
        (p) =>
          p.primaryDoctorId === session.userId && p.consentStatus !== "revoked"
      );
    case "nurse":
      return patients.filter(
        (p) => p.department === session.department && p.consentStatus !== "revoked"
      );
    case "receptionist":
    case "admin":
      return patients;
    case "lab_technician":
    case "billing_officer":
      return [];
  }
}

export function filterAppointmentsForSession(
  session: UserSession,
  appointments: AppointmentRecord[]
): AppointmentRecord[] {
  switch (session.role) {
    case "patient":
      return appointments.filter((a) => a.patientId === session.patientId);
    case "doctor":
      return appointments.filter((a) => a.doctorId === session.userId);
    case "nurse":
      return appointments.filter((a) => a.department === session.department);
    case "receptionist":
    case "admin":
      return appointments;
    case "lab_technician":
    case "billing_officer":
      return [];
  }
}

export function filterEncountersForSession(
  session: UserSession,
  encounters: EncounterRecord[],
  patients: PatientRecord[]
): EncounterRecord[] {
  const allowedPatientIds = new Set(
    filterPatientsForSession(session, patients).map((p) => p.id)
  );

  switch (session.role) {
    case "patient":
      return encounters.filter(
        (e) => e.patientId === session.patientId && e.status === "signed"
      );
    case "doctor":
      return encounters.filter(
        (e) => e.doctorId === session.userId && allowedPatientIds.has(e.patientId)
      );
    case "nurse":
      return encounters.filter(
        (e) =>
          e.department === session.department &&
          allowedPatientIds.has(e.patientId)
      );
    default:
      return [];
  }
}

export function filterPrescriptionsForSession(
  session: UserSession,
  prescriptions: PrescriptionRecord[],
  patients: PatientRecord[]
): PrescriptionRecord[] {
  const allowedPatientIds = new Set(
    filterPatientsForSession(session, patients).map((p) => p.id)
  );

  switch (session.role) {
    case "patient":
      return prescriptions.filter((rx) => rx.patientId === session.patientId);
    case "doctor":
      return prescriptions.filter(
        (rx) =>
          rx.doctorId === session.userId && allowedPatientIds.has(rx.patientId)
      );
    case "nurse":
      return prescriptions.filter((rx) => allowedPatientIds.has(rx.patientId));
    default:
      return [];
  }
}

export function filterLabOrdersForSession(
  session: UserSession,
  orders: LabOrderRecord[],
  patients: PatientRecord[]
): LabOrderRecord[] {
  switch (session.role) {
    case "patient":
      return orders.filter(
        (o) => o.patientId === session.patientId && o.specimenStatus === "final"
      );
    case "doctor": {
      const allowedPatientIds = new Set(
        filterPatientsForSession(session, patients).map((p) => p.id)
      );
      return orders.filter(
        (o) =>
          o.orderedByDoctorId === session.userId &&
          allowedPatientIds.has(o.patientId)
      );
    }
    case "nurse": {
      const allowedPatientIds = new Set(
        filterPatientsForSession(session, patients).map((p) => p.id)
      );
      return orders.filter((o) => allowedPatientIds.has(o.patientId));
    }
    case "lab_technician":
      return orders;
    default:
      return [];
  }
}

export function filterInvoicesForSession(
  session: UserSession,
  invoices: InvoiceRecord[]
): InvoiceRecord[] {
  switch (session.role) {
    case "patient":
      return invoices.filter((inv) => inv.patientId === session.patientId);
    case "billing_officer":
    case "admin":
      return invoices;
    default:
      return [];
  }
}

export function getAccessibleNav(role: Role) {
  return MODULE_NAV.filter((item) => canAccessModule(role, item.key));
}
