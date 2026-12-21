"use client";

import { AppShell } from "@/components/app-shell";
import { RoleDashboard } from "@/components/dashboards/role-dashboard";
import { useSession } from "@/components/session-context";
import { ROLE_METADATA } from "@/lib/permissions";

export default function WorkspacePage() {
  const { session } = useSession();

  return (
    <AppShell
      title={`${ROLE_METADATA[session.role].label} Overview`}
      subtitle={ROLE_METADATA[session.role].description}
    >
      <RoleDashboard />
    </AppShell>
  );
}
