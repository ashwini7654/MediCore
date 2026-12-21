"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useSession } from "@/components/session-context";
import { canAccessModule, ROLE_METADATA } from "@/lib/permissions";
import type { ModuleKey } from "@/lib/types";

export function AccessGuard({
  moduleKey,
  children,
}: {
  moduleKey: ModuleKey;
  children: ReactNode;
}) {
  const { session } = useSession();

  if (!canAccessModule(session.role, moduleKey)) {
    const roleLabel = ROLE_METADATA[session.role].label;
    return (
      <div
        role="alert"
        className="rounded-lg border border-slate-200 bg-white p-8"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Access restricted
        </h2>
        <p className="mt-2 max-w-xl text-sm text-slate-600">
          The {roleLabel} role does not have permission to view this section.
          Switch to an authorized module or contact a hospital administrator.
        </p>
        <Link
          href="/workspace"
          className="mt-5 inline-flex items-center rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          Return to overview
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}
