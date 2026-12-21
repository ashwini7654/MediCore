"use client";

import { AccessGuard } from "@/components/access-guard";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/components/session-context";
import { EmptyState, PageCard, StatusBadge } from "@/components/ui/primitives";
import { useAppointmentsQuery } from "@/lib/queries";
import type { AppointmentStatus } from "@/lib/types";

function statusTone(status: AppointmentStatus) {
  switch (status) {
    case "checked_in":
    case "in_progress":
      return "blue";
    case "completed":
      return "green";
    case "waitlisted":
      return "amber";
    case "cancelled":
      return "red";
    default:
      return "slate";
  }
}

function AppointmentsContent() {
  const { session } = useSession();
  const { data: appointments = [], isLoading } = useAppointmentsQuery(session);

  if (isLoading) {
    return <p className="text-sm text-slate-500">Loading appointments...</p>;
  }

  return (
    <PageCard
      title="Appointment Schedule"
      description="Filtered strictly to schedules permitted for your active role."
    >
      {appointments.length === 0 ? (
        <EmptyState message="No appointments are scheduled in your scope." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Time</th>
                <th className="py-2 pr-4 font-medium">Patient</th>
                <th className="py-2 pr-4 font-medium">Provider</th>
                <th className="py-2 pr-4 font-medium">Reason</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {appointments.map((apt) => (
                <tr key={apt.id}>
                  <td className="py-3 pr-4 text-slate-600">
                    {apt.scheduledAt}
                  </td>
                  <td className="py-3 pr-4 font-medium text-slate-900">
                    {apt.patientName}
                  </td>
                  <td className="py-3 pr-4 text-slate-700">{apt.doctorName}</td>
                  <td className="py-3 pr-4 text-slate-600">{apt.reason}</td>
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
  );
}

export default function AppointmentsPage() {
  return (
    <AppShell
      title="Appointments"
      subtitle="Scheduling queue, check-ins, and wait-list status"
    >
      <AccessGuard moduleKey="appointments">
        <AppointmentsContent />
      </AccessGuard>
    </AppShell>
  );
}
