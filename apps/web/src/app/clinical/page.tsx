"use client";

import { AccessGuard } from "@/components/access-guard";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/components/session-context";
import { EmptyState, PageCard, StatusBadge } from "@/components/ui/primitives";
import { useClinicalQuery } from "@/lib/queries";

function ClinicalContent() {
  const { session } = useSession();
  const { data, isLoading } = useClinicalQuery(session);

  if (isLoading || !data) {
    return <p className="text-sm text-slate-500">Loading clinical records...</p>;
  }

  return (
    <div className="space-y-6">
      <PageCard
        title="Encounters & Diagnoses"
        description="Restricted to authorized care relationships with active consent."
      >
        {data.encounters.length === 0 ? (
          <EmptyState message="No encounters are authorized for viewing." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.encounters.map((enc) => (
              <li key={enc.id} className="space-y-1.5 py-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">
                      {enc.patientName} · {enc.diagnosisCode}
                    </p>
                    <p className="text-xs text-slate-500">
                      {enc.encounterDate} · {enc.doctorName}
                    </p>
                  </div>
                  <StatusBadge
                    label={enc.status}
                    tone={enc.status === "signed" ? "green" : "amber"}
                  />
                </div>
                <p className="text-slate-700">{enc.diagnosisSummary}</p>
                <p className="text-xs text-slate-500">{enc.clinicalNote}</p>
              </li>
            ))}
          </ul>
        )}
      </PageCard>

      <PageCard title="Prescriptions">
        {data.prescriptions.length === 0 ? (
          <EmptyState message="No active prescriptions found." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Medication</th>
                  <th className="py-2 pr-4 font-medium">Patient</th>
                  <th className="py-2 pr-4 font-medium">Dosage</th>
                  <th className="py-2 pr-4 font-medium">Frequency</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.prescriptions.map((rx) => (
                  <tr key={rx.id}>
                    <td className="py-3 pr-4 font-medium text-slate-900">
                      {rx.medication}
                    </td>
                    <td className="py-3 pr-4 text-slate-700">
                      {rx.patientName}
                    </td>
                    <td className="py-3 pr-4 text-slate-600">{rx.dosage}</td>
                    <td className="py-3 pr-4 text-slate-600">{rx.frequency}</td>
                    <td className="py-3">
                      <StatusBadge
                        label={rx.status}
                        tone={rx.status === "active" ? "green" : "slate"}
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
  );
}

export default function ClinicalPage() {
  return (
    <AppShell
      title="Clinical Records"
      subtitle="Encounters, diagnoses, and active medication orders"
    >
      <AccessGuard moduleKey="clinical">
        <ClinicalContent />
      </AccessGuard>
    </AppShell>
  );
}
