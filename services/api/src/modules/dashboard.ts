import { Router } from "express";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles, type Role } from "../core/auth.js";
import { getRequestId, sendData } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";

const PROVIDER_NAMES: Record<string, string> = {
  "DOC-3001": "Dr. Elena Carter",
  "DOC-3002": "Dr. Noah Kim",
};

interface DepartmentSummary {
  id: string;
  name: string;
  leadName: string;
  description: string;
  providers: Array<{ doctorId: string; doctorName: string; nextWindow: string | null }>;
  activeAppointments: number;
}

const DEPARTMENT_DESCRIPTIONS: Record<string, string> = {
  Cardiology:
    "Preventive and outpatient cardiac care, blood pressure management, and lipid monitoring.",
  "Internal Medicine":
    "Comprehensive adult primary care, wellness examinations, and chronic care coordination.",
  "Clinical Laboratory":
    "Specimen intake, chemistry and hematology testing, and verified reference-range reporting.",
  "Revenue Operations":
    "Transparent billing statements, payment status tracking, and account support.",
};

function resolvePatientName(store: HospitalStore, patientId: string): string {
  return store.patients.find((p) => p.id === patientId)?.fullName ?? patientId;
}

function resolveDoctorName(store: HospitalStore, doctorId: string): string {
  const schedule = store.schedules.find((s) => s.doctorId === doctorId);
  return schedule?.doctorName ?? PROVIDER_NAMES[doctorId] ?? doctorId;
}

export function createDepartmentsRouter(store: HospitalStore) {
  const router = Router();

  router.get("/", (_req, res) => {
    const names = new Set<string>([
      ...store.schedules.map((s) => s.department),
      "Clinical Laboratory",
      "Revenue Operations",
    ]);

    const items: DepartmentSummary[] = [...names].sort().map((name, idx) => {
      const deptSchedules = store.schedules.filter((s) => s.department === name);
      const uniqueProviders = new Map<string, { doctorId: string; doctorName: string; nextWindow: string | null }>();
      for (const s of deptSchedules) {
        if (!uniqueProviders.has(s.doctorId)) {
          uniqueProviders.set(s.doctorId, {
            doctorId: s.doctorId,
            doctorName: s.doctorName,
            nextWindow: s.startTime,
          });
        }
      }

      return {
        id: `DEP-0${idx + 1}`,
        name,
        leadName:
          deptSchedules[0]?.doctorName ??
          (name === "Clinical Laboratory"
            ? "David Okafor"
            : name === "Revenue Operations"
              ? "Hannah Brooks"
              : "Operations Lead"),
        description:
          DEPARTMENT_DESCRIPTIONS[name] ??
          "Hospital department supporting patient care operations.",
        providers: [...uniqueProviders.values()],
        activeAppointments: store.appointments.filter(
          (a) => a.department === name && a.status !== "cancelled"
        ).length,
      };
    });

    sendData(res, 200, items);
  });

  return router;
}

export function createDashboardRouter(store: HospitalStore, audit: AuditLog) {
  const router = Router();

  router.get("/summary", (_req, res) => {
    const actor = getActor(res);
    const role: Role = actor.role;

    const visiblePatients = store.patients.filter((p) => {
      if (role === "patient") return p.id === actor.patientId;
      if (role === "doctor") {
        return p.primaryDoctorId === actor.userId && p.consentStatus !== "revoked";
      }
      if (role === "nurse") {
        return p.department === actor.department && p.consentStatus !== "revoked";
      }
      if (role === "receptionist" || role === "admin") return true;
      return false;
    });

    const visibleAppointments = store.appointments.filter((a) => {
      if (role === "patient") return a.patientId === actor.patientId;
      if (role === "doctor") return a.doctorId === actor.userId;
      if (role === "nurse") return a.department === actor.department;
      if (role === "receptionist" || role === "admin") return true;
      return false;
    });

    const visibleLabs = store.labOrders.filter((o) => {
      if (role === "patient") {
        return o.patientId === actor.patientId && o.specimenStatus === "final";
      }
      if (role === "lab_technician") return true;
      if (role === "doctor") return o.orderedByDoctorId === actor.userId;
      if (role === "nurse") {
        const patient = store.patients.find((p) => p.id === o.patientId);
        return patient?.department === actor.department && patient.consentStatus !== "revoked";
      }
      return false;
    });

    const visibleInvoices = store.invoices.filter((inv) => {
      if (role === "patient") return inv.patientId === actor.patientId;
      if (role === "billing_officer" || role === "admin") return true;
      return false;
    });

    const visibleEncounters = store.encounters.filter((enc) => {
      const patient = store.patients.find((p) => p.id === enc.patientId);
      if (!patient) return false;
      if (role === "patient") {
        return enc.patientId === actor.patientId && enc.status === "signed";
      }
      if (patient.consentStatus === "revoked") return false;
      if (role === "doctor") return enc.doctorId === actor.userId;
      if (role === "nurse") return enc.department === actor.department;
      return false;
    });

    const pendingLabs = visibleLabs.filter((o) => o.specimenStatus !== "final").length;
    const unpaidAmountUsd = visibleInvoices
      .filter((inv) => inv.status === "issued" || inv.status === "overdue")
      .reduce((sum, inv) => sum + inv.amountUsd, 0);
    const overdueCount = visibleInvoices.filter((inv) => inv.status === "overdue").length;

    const upcomingAppointments = visibleAppointments
      .slice()
      .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))
      .slice(0, 8)
      .map((apt) => ({
        ...apt,
        patientName: resolvePatientName(store, apt.patientId),
        doctorName: resolveDoctorName(store, apt.doctorId),
      }));

    const notifications: Array<{ id: string; title: string; detail: string; tone: "info" | "warning" }> = [];
    if (pendingLabs > 0 && role !== "billing_officer" && role !== "receptionist") {
      notifications.push({
        id: "ntf-pending-labs",
        title: `${pendingLabs} pending lab order${pendingLabs > 1 ? "s" : ""}`,
        detail: "Laboratory items awaiting final verification.",
        tone: "info",
      });
    }
    if (overdueCount > 0 && (role === "billing_officer" || role === "admin" || role === "patient")) {
      notifications.push({
        id: "ntf-overdue-inv",
        title: `${overdueCount} overdue invoice${overdueCount > 1 ? "s" : ""}`,
        detail: "Review billing balances and payment status.",
        tone: "warning",
      });
    }
    if (upcomingAppointments.length > 0) {
      notifications.push({
        id: "ntf-next-apt",
        title: `${upcomingAppointments.length} upcoming appointment${upcomingAppointments.length > 1 ? "s" : ""}`,
        detail: `Next: ${upcomingAppointments[0].patientName} (${upcomingAppointments[0].department})`,
        tone: "info",
      });
    }

    const recentActivity = audit
      .list()
      .filter((entry) => role === "admin" || entry.actorId === actor.userId)
      .slice(0, 8)
      .map((entry) => ({
        id: entry.id,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        outcome: entry.outcome,
        timestamp: entry.timestamp,
      }));

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "READ_DASHBOARD_SUMMARY",
      resourceType: "dashboard",
      resourceId: role,
      outcome: "allowed",
    });

    sendData(res, 200, {
      role,
      kpis: {
        appointmentsCount: visibleAppointments.filter((a) => a.status !== "cancelled").length,
        activePatientsCount: visiblePatients.length,
        pendingLabsCount: pendingLabs,
        unpaidAmountUsd,
        encountersCount: visibleEncounters.length,
        overdueInvoicesCount: overdueCount,
      },
      upcomingAppointments,
      recentActivity,
      notifications,
      providers: Object.entries(PROVIDER_NAMES).map(([id, name]) => ({
        id,
        name,
        department: id === "DOC-3001" ? "Cardiology" : "Internal Medicine",
      })),
    });
  });

  router.get("/admin-overview", requireRoles("admin"), (_req, res) => {
    const departments = [...new Set(store.schedules.map((s) => s.department))].map(
      (name, idx) => ({
        id: `DEP-0${idx + 1}`,
        name,
        leadName:
          store.schedules.find((s) => s.department === name)?.doctorName ??
          "Lead Provider",
        activeAppointments: store.appointments.filter((a) => a.department === name)
          .length,
      })
    );

    const consentExceptions = store.patients
      .filter((p) => p.consentStatus !== "granted")
      .map((p) => ({
        id: p.id,
        mrn: p.mrn,
        fullName: p.fullName,
        department: p.department,
        consentStatus: p.consentStatus,
      }));

    sendData(res, 200, {
      departments,
      consentExceptions,
      auditEntries: audit.list().slice(0, 20),
      totalPatients: store.patients.length,
      totalAppointments: store.appointments.length,
    });
  });

  return router;
}
