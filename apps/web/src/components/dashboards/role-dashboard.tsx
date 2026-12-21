"use client";

import {
  EmptyState,
  MetricCard,
  PageCard,
  StatusBadge,
} from "@/components/ui/primitives";
import { useSession } from "@/components/session-context";
import { useRoleSummaryQuery } from "@/lib/queries";
import type { AppointmentStatus, Role } from "@/lib/types";

function appointmentTone(status: AppointmentStatus) {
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

export function RoleDashboard() {
  const { session } = useSession();
  const { data, isLoading } = useRoleSummaryQuery(session);

  if (isLoading || !data) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Loading workspace...
      </div>
    );
  }

  const views: Record<Role, () => React.ReactNode> = {
    patient: () => {
      const openBalance = data.invoices
        .filter((inv) => inv.status === "issued" || inv.status === "overdue")
        .reduce((sum, inv) => sum + inv.amountUsd, 0);

      return (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Upcoming Appointments"
              value={data.appointments.length}
            />
            <MetricCard
              label="Active Prescriptions"
              value={data.prescriptions.length}
            />
            <MetricCard
              label="Released Lab Results"
              value={data.labOrders.length}
            />
            <MetricCard label="Open Balance" value={`$${openBalance}`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <PageCard title="Your Appointments">
              {data.appointments.length === 0 ? (
                <EmptyState message="No upcoming appointments." />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.appointments.map((apt) => (
                    <li
                      key={apt.id}
                      className="flex items-center justify-between gap-4 py-3 text-sm"
                    >
                      <div>
                        <p className="font-medium text-slate-900">
                          {apt.doctorName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {apt.scheduledAt} · {apt.reason}
                        </p>
                      </div>
                      <StatusBadge
                        label={apt.status}
                        tone={appointmentTone(apt.status)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </PageCard>

            <PageCard title="Released Laboratory Results">
              {data.labOrders.length === 0 ? (
                <EmptyState message="No finalized results yet." />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.labOrders.map((order) => (
                    <li key={order.id} className="py-3 text-sm">
                      <p className="font-medium text-slate-900">
                        {order.testName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {order.resultValue} {order.unit} (Ref{" "}
                        {order.referenceRange})
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </PageCard>
          </div>
        </div>
      );
    },

    receptionist: () => {
      const checkedIn = data.appointments.filter(
        (a) => a.status === "checked_in"
      ).length;
      const waitlisted = data.appointments.filter(
        (a) => a.status === "waitlisted"
      ).length;

      return (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <MetricCard
              label="Total Appointments"
              value={data.appointments.length}
            />
            <MetricCard label="Checked In" value={checkedIn} />
            <MetricCard label="Waitlist Queue" value={waitlisted} />
          </div>

          <PageCard
            title="Front Desk Queue"
            description="Scheduling and check-in status only. Clinical notes and billing details are restricted."
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Time</th>
                    <th className="py-2 pr-4 font-medium">Patient</th>
                    <th className="py-2 pr-4 font-medium">Provider</th>
                    <th className="py-2 pr-4 font-medium">Department</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.appointments.map((apt) => (
                    <tr key={apt.id}>
                      <td className="py-3 pr-4 text-slate-600">
                        {apt.scheduledAt}
                      </td>
                      <td className="py-3 pr-4 font-medium text-slate-900">
                        {apt.patientName}
                      </td>
                      <td className="py-3 pr-4 text-slate-700">
                        {apt.doctorName}
                      </td>
                      <td className="py-3 pr-4 text-slate-600">
                        {apt.department}
                      </td>
                      <td className="py-3">
                        <StatusBadge
                          label={apt.status}
                          tone={appointmentTone(apt.status)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PageCard>
        </div>
      );
    },

    doctor: () => (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Assigned Patients"
            value={data.patients.length}
            hint="Active consent only"
          />
          <MetricCard
            label="Scheduled Visits"
            value={data.appointments.length}
          />
          <MetricCard
            label="Active Encounters"
            value={data.encounters.length}
          />
          <MetricCard
            label="Pending Lab Orders"
            value={
              data.labOrders.filter((o) => o.specimenStatus !== "final").length
            }
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <PageCard title="Clinical Encounters">
            {data.encounters.length === 0 ? (
              <EmptyState message="No encounters available." />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.encounters.map((enc) => (
                  <li key={enc.id} className="space-y-1 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-slate-900">
                        {enc.patientName}
                      </p>
                      <StatusBadge
                        label={enc.status}
                        tone={enc.status === "signed" ? "green" : "amber"}
                      />
                    </div>
                    <p className="text-xs text-slate-600">
                      {enc.diagnosisCode} · {enc.diagnosisSummary}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </PageCard>

          <PageCard title="Assigned Schedule">
            <ul className="divide-y divide-slate-100">
              {data.appointments.map((apt) => (
                <li
                  key={apt.id}
                  className="flex items-center justify-between gap-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-900">
                      {apt.patientName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {apt.scheduledAt} · {apt.reason}
                    </p>
                  </div>
                  <StatusBadge
                    label={apt.status}
                    tone={appointmentTone(apt.status)}
                  />
                </li>
              ))}
            </ul>
          </PageCard>
        </div>
      </div>
    ),

    nurse: () => (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <MetricCard
            label="Department Patients"
            value={data.patients.length}
            hint={session.department}
          />
          <MetricCard
            label="Active Medications"
            value={data.prescriptions.length}
          />
          <MetricCard label="Tracked Lab Orders" value={data.labOrders.length} />
        </div>

        <PageCard title="Department Care Queue">
          <ul className="divide-y divide-slate-100">
            {data.appointments.map((apt) => (
              <li
                key={apt.id}
                className="flex items-center justify-between gap-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    {apt.patientName}
                  </p>
                  <p className="text-xs text-slate-500">
                    {apt.scheduledAt} · {apt.doctorName}
                  </p>
                </div>
                <StatusBadge
                  label={apt.status}
                  tone={appointmentTone(apt.status)}
                />
              </li>
            ))}
          </ul>
        </PageCard>
      </div>
    ),

    lab_technician: () => {
      const awaitingResult = data.labOrders.filter(
        (o) => o.specimenStatus !== "final"
      ).length;
      const finalized = data.labOrders.filter(
        (o) => o.specimenStatus === "final"
      ).length;

      return (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <MetricCard label="Total Lab Orders" value={data.labOrders.length} />
            <MetricCard label="In Processing Queue" value={awaitingResult} />
            <MetricCard label="Finalized Results" value={finalized} />
          </div>

          <PageCard
            title="Specimen Intake & Results"
            description="Laboratory workflow view only. Clinical notes and billing data are restricted."
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Order ID</th>
                    <th className="py-2 pr-4 font-medium">Patient</th>
                    <th className="py-2 pr-4 font-medium">Test</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.labOrders.map((order) => (
                    <tr key={order.id}>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                        {order.id}
                      </td>
                      <td className="py-3 pr-4 font-medium text-slate-900">
                        {order.patientName}
                      </td>
                      <td className="py-3 pr-4 text-slate-700">
                        {order.testName}
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge
                          label={order.specimenStatus}
                          tone={
                            order.specimenStatus === "final"
                              ? "green"
                              : order.specimenStatus === "processing"
                                ? "blue"
                                : "amber"
                          }
                        />
                      </td>
                      <td className="py-3 text-slate-600">
                        {order.resultValue
                          ? `${order.resultValue} ${order.unit ?? ""}`
                          : "Pending"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PageCard>
        </div>
      );
    },

    billing_officer: () => {
      const openAmount = data.invoices
        .filter((inv) => inv.status === "issued" || inv.status === "overdue")
        .reduce((sum, inv) => sum + inv.amountUsd, 0);
      const overdueCount = data.invoices.filter(
        (inv) => inv.status === "overdue"
      ).length;

      return (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <MetricCard label="Open Invoices" value={data.invoices.length} />
            <MetricCard label="Outstanding Balance" value={`$${openAmount}`} />
            <MetricCard label="Overdue Accounts" value={overdueCount} />
          </div>

          <PageCard
            title="Invoices & Balances"
            description="Financial summary only. Clinical diagnoses, prescriptions, and laboratory values are restricted."
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Invoice</th>
                    <th className="py-2 pr-4 font-medium">Patient</th>
                    <th className="py-2 pr-4 font-medium">Service</th>
                    <th className="py-2 pr-4 font-medium">Amount</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                        {inv.id}
                      </td>
                      <td className="py-3 pr-4 font-medium text-slate-900">
                        {inv.patientName}
                      </td>
                      <td className="py-3 pr-4 text-slate-700">
                        {inv.serviceCategory}
                      </td>
                      <td className="py-3 pr-4 text-slate-900">
                        ${inv.amountUsd}
                      </td>
                      <td className="py-3">
                        <StatusBadge
                          label={inv.status}
                          tone={
                            inv.status === "paid"
                              ? "green"
                              : inv.status === "overdue"
                                ? "red"
                                : "amber"
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PageCard>
        </div>
      );
    },

    admin: () => (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="Departments" value={data.departments.length} />
          <MetricCard label="Active Staff" value={data.staff.length} />
          <MetricCard
            label="Audit Events"
            value={data.auditEntries.length}
          />
          <MetricCard
            label="Denied Attempts"
            value={
              data.auditEntries.filter((entry) => entry.outcome === "denied")
                .length
            }
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <PageCard title="Departments">
            <ul className="divide-y divide-slate-100">
              {data.departments.map((dept) => (
                <li
                  key={dept.id}
                  className="flex items-center justify-between py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-900">{dept.name}</p>
                    <p className="text-xs text-slate-500">
                      Lead: {dept.leadName}
                    </p>
                  </div>
                  <span className="text-xs text-slate-600">
                    {dept.activeStaff} staff
                  </span>
                </li>
              ))}
            </ul>
          </PageCard>

          <PageCard title="Recent Audit Log">
            <ul className="divide-y divide-slate-100">
              {data.auditEntries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-900">
                      {entry.action}
                    </p>
                    <p className="text-xs text-slate-500">
                      {entry.actorName} · {entry.resource} · {entry.timestamp}
                    </p>
                  </div>
                  <StatusBadge
                    label={entry.outcome}
                    tone={entry.outcome === "allowed" ? "green" : "red"}
                  />
                </li>
              ))}
            </ul>
          </PageCard>
        </div>
      </div>
    ),
  };

  return <>{views[session.role]()}</>;
}
