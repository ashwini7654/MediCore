"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { AppShell } from "@/components/app-shell";
import { BookAppointmentModal } from "@/components/appointments/book-appointment-modal";
import { useSession } from "@/components/session-context";
import {
  Drawer,
  EmptyState,
  MetricCard,
  PageCard,
  SkeletonCard,
  SkeletonTable,
  StatusBadge,
} from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api-client";
import { ROLE_METADATA } from "@/lib/permissions";

interface SummaryAppointment {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  department: string;
  startTime: string;
  endTime: string;
  reason: string;
  status: string;
}

interface DashboardSummaryResponse {
  data: {
    role: string;
    kpis: {
      appointmentsCount: number;
      activePatientsCount: number;
      pendingLabsCount: number;
      unpaidAmountUsd: number;
      encountersCount: number;
      overdueInvoicesCount: number;
    };
    upcomingAppointments: SummaryAppointment[];
    recentActivity: Array<{
      id: string;
      action: string;
      resourceType: string;
      resourceId: string;
      outcome: "allowed" | "denied";
      timestamp: string;
    }>;
    notifications: Array<{
      id: string;
      title: string;
      detail: string;
      tone: "info" | "warning";
    }>;
    providers: Array<{ id: string; name: string; department: string }>;
  };
}

function statusTone(status: string) {
  switch (status) {
    case "checked_in":
    case "in_progress":
      return "teal";
    case "completed":
      return "green";
    case "scheduled":
      return "blue";
    case "waitlisted":
      return "amber";
    case "cancelled":
      return "red";
    default:
      return "slate";
  }
}

export default function DashboardPage() {
  const { accessToken, isAuthenticated, session, authReady } = useSession();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [bookingOpen, setBookingOpen] = useState(false);
  const [selectedApt, setSelectedApt] = useState<SummaryAppointment | null>(
    null
  );

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["dashboard-summary", accessToken],
    queryFn: () =>
      apiFetch<DashboardSummaryResponse>("/api/v1/dashboard/summary", {
        accessToken,
      }),
    enabled: isAuthenticated && Boolean(accessToken),
  });

  if (!authReady) {
    return (
      <AppShell title="Dashboard">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </AppShell>
    );
  }

  if (!isAuthenticated) {
    return (
      <AppShell
        title="Dashboard Overview"
        subtitle="Sign in to view live API-backed metrics and appointments"
      >
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            Authentication required
          </h2>
          <p className="mt-2 max-w-xl text-sm text-slate-600">
            The live dashboard pulls role-scoped KPIs, upcoming appointments,
            and audit activity from the MediCore API using a verified JWT
            session.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/login"
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Sign In
            </Link>
            <Link
              href="/signup"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Create Account
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  const summary = data?.data;
  const filteredAppointments = (summary?.upcomingAppointments ?? []).filter(
    (apt) => {
      const matchesStatus =
        statusFilter === "all" || apt.status === statusFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        apt.patientName.toLowerCase().includes(q) ||
        apt.doctorName.toLowerCase().includes(q) ||
        apt.reason.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    }
  );

  const canBook =
    session.role === "patient" ||
    session.role === "receptionist" ||
    session.role === "doctor" ||
    session.role === "admin";

  return (
    <AppShell
      title={`${ROLE_METADATA[session.role].label} Dashboard`}
      subtitle="Live operational metrics synced from the MediCore API"
    >
      <div className="space-y-6">
        {/* KPI Row */}
        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : isError || !summary ? (
          <div className="rounded-xl border border-red-200 bg-white p-6">
            <EmptyState
              title="Could not load dashboard metrics"
              message="Verify the MediCore API service is running on port 4000."
              action={
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-medium text-white"
                >
                  Retry
                </button>
              }
            />
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Active Appointments"
                value={summary.kpis.appointmentsCount}
                hint="Scheduled & active slots"
                accent="brand"
              />
              <MetricCard
                label="Authorized Patients"
                value={summary.kpis.activePatientsCount}
                hint="Consent-scoped records"
                accent="teal"
              />
              <MetricCard
                label="Pending Lab Results"
                value={summary.kpis.pendingLabsCount}
                hint="Awaiting final verification"
                accent="slate"
              />
              <MetricCard
                label="Unpaid Balance"
                value={`$${summary.kpis.unpaidAmountUsd}`}
                hint={
                  summary.kpis.overdueInvoicesCount > 0
                    ? `${summary.kpis.overdueInvoicesCount} overdue`
                    : "Current standing"
                }
                accent={summary.kpis.overdueInvoicesCount > 0 ? "amber" : "teal"}
              />
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap items-center gap-2.5">
              {canBook ? (
                <button
                  type="button"
                  onClick={() => setBookingOpen(true)}
                  className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-800"
                >
                  + Book Appointment
                </button>
              ) : null}
              <Link
                href="/departments"
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                View Departments
              </Link>
              <Link
                href="/settings"
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Account Settings
              </Link>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              {/* Upcoming Appointments Table */}
              <div className="lg:col-span-2">
                <PageCard
                  title="Upcoming Appointments"
                  description="Click any row to inspect scheduling details."
                  action={
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search..."
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-brand-700 focus:outline-none"
                      />
                      <select
                        aria-label="Filter appointment status"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-brand-700 focus:outline-none"
                      >
                        <option value="all">All statuses</option>
                        <option value="scheduled">Scheduled</option>
                        <option value="checked_in">Checked in</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                        <option value="waitlisted">Waitlisted</option>
                      </select>
                    </div>
                  }
                >
                  {isLoading ? (
                    <SkeletonTable />
                  ) : filteredAppointments.length === 0 ? (
                    <EmptyState message="No appointments match the current filter." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                          <tr>
                            <th className="py-2 pr-4 font-medium">Patient</th>
                            <th className="py-2 pr-4 font-medium">Provider</th>
                            <th className="py-2 pr-4 font-medium">Time</th>
                            <th className="py-2 font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredAppointments.map((apt) => (
                            <tr
                              key={apt.id}
                              onClick={() => setSelectedApt(apt)}
                              className="cursor-pointer transition-colors hover:bg-slate-50"
                            >
                              <td className="py-3 pr-4 font-medium text-slate-900">
                                {apt.patientName}
                              </td>
                              <td className="py-3 pr-4 text-slate-600">
                                {apt.doctorName}
                              </td>
                              <td className="py-3 pr-4 text-xs text-slate-500">
                                {new Date(apt.startTime).toISOString().slice(0, 16).replace("T", " ")} UTC
                              </td>
                              <td className="py-3">
                                <StatusBadge
                                  label={apt.status}
                                  tone={statusTone(apt.status)}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PageCard>
              </div>

              {/* Recent Activity & Alerts */}
              <div className="space-y-6">
                <PageCard title="Notifications">
                  {summary.notifications.length === 0 ? (
                    <EmptyState message="No active alerts." />
                  ) : (
                    <ul className="space-y-3">
                      {summary.notifications.map((ntf) => (
                        <li
                          key={ntf.id}
                          className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs"
                        >
                          <p className="font-semibold text-slate-900">
                            {ntf.title}
                          </p>
                          <p className="mt-0.5 text-slate-600">{ntf.detail}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </PageCard>

                <PageCard title="Recent Activity">
                  {summary.recentActivity.length === 0 ? (
                    <EmptyState message="No recent activity recorded." />
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {summary.recentActivity.map((act) => (
                        <li
                          key={act.id}
                          className="flex items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-mono font-medium text-slate-800">
                              {act.action}
                            </p>
                            <p className="truncate text-slate-500">
                              {act.resourceType} · {act.resourceId}
                            </p>
                          </div>
                          <StatusBadge
                            label={act.outcome}
                            tone={act.outcome === "allowed" ? "green" : "red"}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </PageCard>
              </div>
            </div>

            <BookAppointmentModal
              open={bookingOpen}
              onClose={() => setBookingOpen(false)}
              providers={summary.providers}
            />
          </>
        )}
      </div>

      <Drawer
        open={Boolean(selectedApt)}
        title={selectedApt?.patientName ?? "Appointment Details"}
        subtitle={selectedApt ? `${selectedApt.id} · ${selectedApt.department}` : undefined}
        onClose={() => setSelectedApt(null)}
      >
        {selectedApt ? (
          <dl className="space-y-4 text-sm">
            <div>
              <dt className="text-xs font-medium uppercase text-slate-500">
                Status
              </dt>
              <dd className="mt-1">
                <StatusBadge
                  label={selectedApt.status}
                  tone={statusTone(selectedApt.status)}
                />
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase text-slate-500">
                Provider
              </dt>
              <dd className="mt-1 text-slate-900">{selectedApt.doctorName}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase text-slate-500">
                Window (UTC)
              </dt>
              <dd className="mt-1 text-slate-700">
                {new Date(selectedApt.startTime).toISOString().slice(0, 16).replace("T", " ")} –{" "}
                {new Date(selectedApt.endTime).toISOString().slice(11, 16)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase text-slate-500">
                Reason
              </dt>
              <dd className="mt-1 text-slate-700">{selectedApt.reason}</dd>
            </div>
          </dl>
        ) : null}
      </Drawer>
    </AppShell>
  );
}
