"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AccessGuard } from "@/components/access-guard";
import { AppShell } from "@/components/app-shell";
import { BookAppointmentModal } from "@/components/appointments/book-appointment-modal";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast-provider";
import {
  Drawer,
  EmptyState,
  PageCard,
  SkeletonTable,
  StatusBadge,
} from "@/components/ui/primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useAppointmentsQuery } from "@/lib/queries";
import type { AppointmentStatus } from "@/lib/types";

interface ApiAppointment {
  id: string;
  patientId: string;
  doctorId: string;
  department: string;
  startTime: string;
  endTime: string;
  reason: string;
  status: AppointmentStatus;
}

function statusTone(status: AppointmentStatus) {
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

function AppointmentsContent() {
  const { session, accessToken, isAuthenticated } = useSession();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [bookingOpen, setBookingOpen] = useState(false);
  const [selected, setSelected] = useState<{
    id: string;
    patientLabel: string;
    doctorLabel: string;
    department: string;
    windowLabel: string;
    reason: string;
    status: AppointmentStatus;
  } | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const liveQuery = useQuery({
    queryKey: ["live-appointments", accessToken],
    queryFn: () =>
      apiFetch<{ data: ApiAppointment[] }>("/api/v1/appointments?limit=50", {
        accessToken,
      }),
    enabled: isAuthenticated && Boolean(accessToken),
  });

  const fallbackQuery = useAppointmentsQuery(session);

  const rows = isAuthenticated
    ? (liveQuery.data?.data ?? []).map((apt) => ({
        id: apt.id,
        patientLabel: apt.patientId,
        doctorLabel: apt.doctorId,
        department: apt.department,
        windowLabel: `${new Date(apt.startTime).toISOString().slice(0, 16).replace("T", " ")} UTC`,
        reason: apt.reason,
        status: apt.status,
      }))
    : (fallbackQuery.data ?? []).map((apt) => ({
        id: apt.id,
        patientLabel: apt.patientName,
        doctorLabel: apt.doctorName,
        department: apt.department,
        windowLabel: apt.scheduledAt,
        reason: apt.reason,
        status: apt.status,
      }));

  const isLoading = isAuthenticated ? liveQuery.isLoading : fallbackQuery.isLoading;

  const filtered = rows.filter((row) => {
    const matchesStatus = statusFilter === "all" || row.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      row.patientLabel.toLowerCase().includes(q) ||
      row.doctorLabel.toLowerCase().includes(q) ||
      row.reason.toLowerCase().includes(q) ||
      row.department.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const canBook =
    session.role === "patient" ||
    session.role === "receptionist" ||
    session.role === "doctor" ||
    session.role === "admin";

  const handleCancel = async () => {
    if (!selected || !accessToken) return;
    setCancelling(true);
    try {
      await apiFetch(`/api/v1/workflows/appointments/${selected.id}/cancel`, {
        method: "POST",
        accessToken,
      });
      await queryClient.invalidateQueries({ queryKey: ["live-appointments"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      notify({
        title: "Appointment cancelled",
        description: `${selected.id} updated and waitlist checked.`,
        tone: "info",
      });
      setSelected(null);
    } catch (err) {
      notify({
        title: "Cancellation failed",
        description:
          err instanceof ApiClientError ? err.message : "Could not cancel.",
        tone: "error",
      });
    } finally {
      setCancelling(false);
    }
  };

  return (
    <>
      <PageCard
        title="Appointment Schedule"
        description={
          isAuthenticated
            ? "Live appointments fetched from /api/v1/appointments."
            : "Sign in to create or cancel appointments against the live backend."
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search appointments..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-brand-700 focus:outline-none"
            />
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-brand-700 focus:outline-none"
            >
              <option value="all">All statuses</option>
              <option value="scheduled">Scheduled</option>
              <option value="checked_in">Checked in</option>
              <option value="completed">Completed</option>
              <option value="waitlisted">Waitlisted</option>
              <option value="cancelled">Cancelled</option>
            </select>
            {canBook && isAuthenticated ? (
              <button
                type="button"
                onClick={() => setBookingOpen(true)}
                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
              >
                + Book
              </button>
            ) : null}
          </div>
        }
      >
        {isLoading ? (
          <SkeletonTable />
        ) : filtered.length === 0 ? (
          <EmptyState message="No appointments matched your current filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 pr-4 font-medium">Patient</th>
                  <th className="py-2 pr-4 font-medium">Provider</th>
                  <th className="py-2 pr-4 font-medium">Department</th>
                  <th className="py-2 pr-4 font-medium">Reason</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelected(row)}
                    className="cursor-pointer transition-colors hover:bg-slate-50"
                  >
                    <td className="py-3 pr-4 text-xs text-slate-600">
                      {row.windowLabel}
                    </td>
                    <td className="py-3 pr-4 font-medium text-slate-900">
                      {row.patientLabel}
                    </td>
                    <td className="py-3 pr-4 text-slate-700">
                      {row.doctorLabel}
                    </td>
                    <td className="py-3 pr-4 text-slate-600">
                      {row.department}
                    </td>
                    <td className="py-3 pr-4 text-slate-600">{row.reason}</td>
                    <td className="py-3">
                      <StatusBadge
                        label={row.status}
                        tone={statusTone(row.status)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageCard>

      <BookAppointmentModal
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        providers={[
          { id: "DOC-3001", name: "Dr. Elena Carter", department: "Cardiology" },
          {
            id: "DOC-3002",
            name: "Dr. Noah Kim",
            department: "Internal Medicine",
          },
        ]}
      />

      <Drawer
        open={Boolean(selected)}
        title={selected?.patientLabel ?? "Appointment"}
        subtitle={selected ? `${selected.id} · ${selected.department}` : undefined}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <div className="space-y-4 text-sm">
            <StatusBadge
              label={selected.status}
              tone={statusTone(selected.status)}
            />
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">
                Scheduled
              </p>
              <p className="mt-1 text-slate-800">{selected.windowLabel}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">
                Provider
              </p>
              <p className="mt-1 text-slate-800">{selected.doctorLabel}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">
                Reason
              </p>
              <p className="mt-1 text-slate-700">{selected.reason}</p>
            </div>
            {isAuthenticated &&
            selected.status !== "cancelled" &&
            selected.status !== "completed" ? (
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleCancel()}
                className="mt-4 w-full rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
              >
                {cancelling ? "Cancelling..." : "Cancel Appointment"}
              </button>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </>
  );
}

export default function AppointmentsPage() {
  return (
    <AppShell
      title="Appointments"
      subtitle="Scheduling queue, live booking, cancellations, and wait-list status"
    >
      <AccessGuard moduleKey="appointments">
        <AppointmentsContent />
      </AccessGuard>
    </AppShell>
  );
}
