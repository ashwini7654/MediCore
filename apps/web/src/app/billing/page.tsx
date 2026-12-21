"use client";

import { AccessGuard } from "@/components/access-guard";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/components/session-context";
import { EmptyState, PageCard, StatusBadge } from "@/components/ui/primitives";
import { useInvoicesQuery } from "@/lib/queries";

function BillingContent() {
  const { session } = useSession();
  const { data: invoices = [], isLoading } = useInvoicesQuery(session);

  if (isLoading) {
    return <p className="text-sm text-slate-500">Loading invoices...</p>;
  }

  return (
    <PageCard
      title="Invoices & Payment Status"
      description="Financial records only; clinical diagnoses and laboratory details are never exposed here."
    >
      {invoices.length === 0 ? (
        <EmptyState message="No invoices are available for your account." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Invoice</th>
                <th className="py-2 pr-4 font-medium">Patient</th>
                <th className="py-2 pr-4 font-medium">Service</th>
                <th className="py-2 pr-4 font-medium">Due Date</th>
                <th className="py-2 pr-4 font-medium">Amount</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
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
                  <td className="py-3 pr-4 text-slate-600">{inv.dueDate}</td>
                  <td className="py-3 pr-4 text-slate-900">${inv.amountUsd}</td>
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
      )}
    </PageCard>
  );
}

export default function BillingPage() {
  return (
    <AppShell
      title="Billing"
      subtitle="Invoices, balances, and payment status tracking"
    >
      <AccessGuard moduleKey="billing">
        <BillingContent />
      </AccessGuard>
    </AppShell>
  );
}
