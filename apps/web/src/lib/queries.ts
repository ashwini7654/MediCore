"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "./api-client";
import { getStoredAccessToken } from "./auth-client";
import {
  APPOINTMENTS,
  AUDIT_ENTRIES,
  DEPARTMENTS,
  ENCOUNTERS,
  INVOICES,
  LAB_ORDERS,
  PATIENTS,
  PRESCRIPTIONS,
  STAFF,
} from "./data";
import { webEnv } from "./env";
import {
  canAccessModule,
  filterAppointmentsForSession,
  filterEncountersForSession,
  filterInvoicesForSession,
  filterLabOrdersForSession,
  filterPatientsForSession,
  filterPrescriptionsForSession,
} from "./permissions";
import type { PatientRecord, UserSession } from "./types";

function buildAuthHeaders(session: UserSession) {
  const token = getStoredAccessToken();
  if (token) {
    return { accessToken: token };
  }
  return {
    headers: {
      "x-actor-id": session.userId,
      "x-actor-role": session.role,
      "x-actor-department": session.department,
    },
  };
}

export function usePatientsQuery(session: UserSession) {
  return useQuery({
    queryKey: ["patients", session.role, session.userId],
    queryFn: async () => {
      if (webEnv.useLiveApi) {
        const res = await apiFetch<{ data: PatientRecord[] }>(
          "/api/v1/patients",
          buildAuthHeaders(session)
        );
        return res.data;
      }
      return filterPatientsForSession(session, PATIENTS);
    },
    enabled: canAccessModule(session.role, "patients"),
  });
}

export function useAppointmentsQuery(session: UserSession) {
  return useQuery({
    queryKey: ["appointments", session.role, session.userId],
    queryFn: () => filterAppointmentsForSession(session, APPOINTMENTS),
    enabled: canAccessModule(session.role, "appointments"),
  });
}

export function useClinicalQuery(session: UserSession) {
  return useQuery({
    queryKey: ["clinical", session.role, session.userId],
    queryFn: () => ({
      encounters: filterEncountersForSession(session, ENCOUNTERS, PATIENTS),
      prescriptions: filterPrescriptionsForSession(
        session,
        PRESCRIPTIONS,
        PATIENTS
      ),
    }),
    enabled: canAccessModule(session.role, "clinical"),
  });
}

export function useLabOrdersQuery(session: UserSession) {
  return useQuery({
    queryKey: ["laboratory", session.role, session.userId],
    queryFn: () => filterLabOrdersForSession(session, LAB_ORDERS, PATIENTS),
    enabled: canAccessModule(session.role, "laboratory"),
  });
}

export function useInvoicesQuery(session: UserSession) {
  return useQuery({
    queryKey: ["billing", session.role, session.userId],
    queryFn: () => filterInvoicesForSession(session, INVOICES),
    enabled: canAccessModule(session.role, "billing"),
  });
}

export function useAdminOverviewQuery(session: UserSession) {
  return useQuery({
    queryKey: ["admin", session.role, session.userId],
    queryFn: () => ({
      departments: DEPARTMENTS,
      staff: STAFF,
      auditEntries: AUDIT_ENTRIES,
      revokedConsents: PATIENTS.filter((p) => p.consentStatus !== "granted"),
    }),
    enabled: canAccessModule(session.role, "admin"),
  });
}

export function useRoleSummaryQuery(session: UserSession) {
  return useQuery({
    queryKey: ["summary", session.role, session.userId],
    queryFn: () => ({
      patients: filterPatientsForSession(session, PATIENTS),
      appointments: filterAppointmentsForSession(session, APPOINTMENTS),
      encounters: filterEncountersForSession(session, ENCOUNTERS, PATIENTS),
      prescriptions: filterPrescriptionsForSession(
        session,
        PRESCRIPTIONS,
        PATIENTS
      ),
      labOrders: filterLabOrdersForSession(session, LAB_ORDERS, PATIENTS),
      invoices: filterInvoicesForSession(session, INVOICES),
      departments: session.role === "admin" ? DEPARTMENTS : [],
      staff: session.role === "admin" ? STAFF : [],
      auditEntries: session.role === "admin" ? AUDIT_ENTRIES : [],
    }),
  });
}
