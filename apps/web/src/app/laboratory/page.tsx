"use client";

import { AccessGuard } from "@/components/access-guard";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/components/session-context";
import { EmptyState, PageCard, StatusBadge } from "@/components/ui/primitives";
import { useLabOrdersQuery } from "@/lib/queries";

function LaboratoryContent() {
  const { session } = useSession();
  const { data: orders = [], isLoading } = useLabOrdersQuery(session);

  if (isLoading) {
    return <p className="text-sm text-slate-500">Loading lab orders...</p>;
  }

  return (
    <PageCard
      title="Laboratory Orders & Results"
      description="Patients see finalized results only; staff access depends on care relationship and lab role."
    >
      {orders.length === 0 ? (
        <EmptyState message="No laboratory records are available in your scope." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Order</th>
                <th className="py-2 pr-4 font-medium">Patient</th>
                <th className="py-2 pr-4 font-medium">Test</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 pr-4 font-medium">Result</th>
                <th className="py-2 font-medium">Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((order) => (
                <tr key={order.id}>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                    {order.id}
                  </td>
                  <td className="py-3 pr-4 font-medium text-slate-900">
                    {order.patientName}
                  </td>
                  <td className="py-3 pr-4 text-slate-700">{order.testName}</td>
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
                  <td className="py-3 pr-4 text-slate-700">
                    {order.resultValue
                      ? `${order.resultValue} ${order.unit ?? ""}`
                      : "Pending"}
                  </td>
                  <td className="py-3 text-xs text-slate-500">
                    {order.referenceRange ?? "—"}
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

export default function LaboratoryPage() {
  return (
    <AppShell
      title="Laboratory"
      subtitle="Specimen tracking, processing queues, and verified results"
    >
      <AccessGuard moduleKey="laboratory">
        <LaboratoryContent />
      </AccessGuard>
    </AppShell>
  );
}
