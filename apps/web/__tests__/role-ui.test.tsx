import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AccessGuard } from "@/components/access-guard";
import { AppShell } from "@/components/app-shell";
import { RoleDashboard } from "@/components/dashboards/role-dashboard";
import { Providers } from "@/components/providers";
import type { Role } from "@/lib/types";

vi.mock("next/navigation", () => ({
  usePathname: () => "/workspace",
  useRouter: () => ({ push: vi.fn() }),
}));

function renderWorkspace(initialRole: Role) {
  return render(
    <Providers initialRole={initialRole}>
      <AppShell title="Workspace">
        <RoleDashboard />
      </AppShell>
    </Providers>
  );
}

describe("Role-based dashboards and access guards", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it.each<[Role, RegExp]>([
    ["patient", /your appointments/i],
    ["receptionist", /front desk queue/i],
    ["doctor", /clinical encounters/i],
    ["nurse", /department care queue/i],
    ["lab_technician", /specimen intake & results/i],
    ["billing_officer", /invoices & balances/i],
    ["admin", /recent audit log/i],
  ])("renders dedicated dashboard view for %s", async (role, expectedText) => {
    renderWorkspace(role);
    expect(await screen.findByText(expectedText)).toBeInTheDocument();
  });

  it("updates visible navigation and dashboard when switching roles", async () => {
    renderWorkspace("doctor");

    expect(await screen.findByText(/clinical encounters/i)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Clinical" })
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Active Role"), {
      target: { value: "billing_officer" },
    });

    expect(await screen.findByText(/invoices & balances/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Clinical" })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/essential hypertension/i)).not.toBeInTheDocument();
  });

  it("blocks unauthorized direct access via AccessGuard", () => {
    render(
      <Providers initialRole="billing_officer">
        <AccessGuard moduleKey="clinical">
          <div>Protected clinical records</div>
        </AccessGuard>
      </Providers>
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/access restricted/i);
    expect(
      screen.queryByText(/protected clinical records/i)
    ).not.toBeInTheDocument();
  });
});
