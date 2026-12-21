"use client";

import { AccessGuard } from "@/components/access-guard";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/components/session-context";
import { PageCard, StatusBadge } from "@/components/ui/primitives";
import { ROLE_METADATA } from "@/lib/permissions";
import { useAdminOverviewQuery } from "@/lib/queries";

function AdminContent() {
  const { session } = useSession();
  const { data, isLoading } = useAdminOverviewQuery(session);

  if (isLoading || !data) {
    return (
      <p className="text-sm text-slate-500">Loading administration overview...</p>
    );
  }

  return (
    <div className="space-y-6">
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
                  <p className="text-xs text-slate-500">Lead: {dept.leadName}</p>
                </div>
                <span className="text-xs text-slate-600">
                  {dept.activeStaff} staff
                </span>
              </li>
            ))}
          </ul>
        </PageCard>

        <PageCard title="Staff Directory">
          <ul className="divide-y divide-slate-100">
            {data.staff.map((member) => (
              <li
                key={member.id}
                className="flex items-center justify-between py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-slate-900">{member.name}</p>
                  <p className="text-xs text-slate-500">
                    {ROLE_METADATA[member.role].label} · {member.department}
                  </p>
                </div>
                <StatusBadge label={member.status} tone="green" />
              </li>
            ))}
          </ul>
        </PageCard>
      </div>

      <PageCard title="Consent Exceptions">
        <ul className="divide-y divide-slate-100">
          {data.revokedConsents.map((patient) => (
            <li
              key={patient.id}
              className="flex items-center justify-between py-3 text-sm"
            >
              <div>
                <p className="font-medium text-slate-900">
                  {patient.fullName} ({patient.mrn})
                </p>
                <p className="text-xs text-slate-500">{patient.department}</p>
              </div>
              <StatusBadge
                label={patient.consentStatus}
                tone={patient.consentStatus === "revoked" ? "red" : "amber"}
              />
            </li>
          ))}
        </ul>
      </PageCard>

      <PageCard title="Audit Log">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Timestamp</th>
                <th className="py-2 pr-4 font-medium">Actor</th>
                <th className="py-2 pr-4 font-medium">Action</th>
                <th className="py-2 pr-4 font-medium">Resource</th>
                <th className="py-2 font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.auditEntries.map((entry) => (
                <tr key={entry.id}>
                  <td className="py-3 pr-4 text-xs text-slate-500">
                    {entry.timestamp}
                  </td>
                  <td className="py-3 pr-4 text-slate-900">
                    {entry.actorName}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-700">
                    {entry.action}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                    {entry.resource}
                  </td>
                  <td className="py-3">
                    <StatusBadge
                      label={entry.outcome}
                      tone={entry.outcome === "allowed" ? "green" : "red"}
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
}

export default function AdminPage() {
  return (
    <AppShell
      title="Administration"
      subtitle="Departments, staff, consent exceptions, and access audit history"
    >
      <AccessGuard moduleKey="admin">
        <AdminContent />
      </AccessGuard>
    </AppShell>
  );
}
