"use client";

import { AccessGuard } from "@/components/access-guard";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/components/session-context";
import { EmptyState, PageCard, StatusBadge } from "@/components/ui/primitives";
import { usePatientsQuery } from "@/lib/queries";

function PatientsContent() {
  const { session } = useSession();
  const { data: patients = [], isLoading } = usePatientsQuery(session);

  if (isLoading) {
    return <p className="text-sm text-slate-500">Loading patients...</p>;
  }

  return (
    <PageCard
      title="Authorized Patient Directory"
      description="Only patients permitted by your role and active consent rules are listed."
    >
      {patients.length === 0 ? (
        <EmptyState message="No patient records are authorized for this role." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-medium">MRN</th>
                <th className="py-2 pr-4 font-medium">Patient</th>
                <th className="py-2 pr-4 font-medium">Department</th>
                <th className="py-2 pr-4 font-medium">Contact</th>
                <th className="py-2 font-medium">Consent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {patients.map((patient) => (
                <tr key={patient.id}>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                    {patient.mrn}
                  </td>
                  <td className="py-3 pr-4 font-medium text-slate-900">
                    {patient.fullName}
                  </td>
                  <td className="py-3 pr-4 text-slate-600">
                    {patient.department}
                  </td>
                  <td className="py-3 pr-4 text-slate-600">{patient.phone}</td>
                  <td className="py-3">
                    <StatusBadge
                      label={patient.consentStatus}
                      tone={
                        patient.consentStatus === "granted"
                          ? "green"
                          : patient.consentStatus === "restricted"
                            ? "amber"
                            : "red"
                      }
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

export default function PatientsPage() {
  return (
    <AppShell
      title="Patients"
      subtitle="Consent-aware patient registry scoped by role"
    >
      <AccessGuard moduleKey="patients">
        <PatientsContent />
      </AccessGuard>
    </AppShell>
  );
}
