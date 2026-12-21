"use client";

import { useRouter } from "next/navigation";
import { useSession } from "@/components/session-context";
import { ROLE_METADATA, ROLE_ORDER } from "@/lib/permissions";
import type { Role } from "@/lib/types";

export default function HomePage() {
  const router = useRouter();
  const { setRole } = useSession();

  const handleSelectRole = (role: Role) => {
    setRole(role);
    router.push("/workspace");
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-16">
      <header className="mb-10 space-y-3">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-700">
          MediCore
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
          Hospital, Appointment &amp; Patient Care Management
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
          Select a role workspace to continue. Record visibility and available
          actions are strictly scoped by role and care relationship.
        </p>
      </header>

      <section
        aria-label="Role workspaces"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        {ROLE_ORDER.map((roleKey) => {
          const meta = ROLE_METADATA[roleKey];
          return (
            <button
              key={roleKey}
              type="button"
              onClick={() => handleSelectRole(roleKey)}
              className="group flex flex-col items-start rounded-lg border border-slate-200 bg-white p-5 text-left transition-colors hover:border-brand-600"
            >
              <h2 className="text-sm font-semibold text-slate-900 group-hover:text-brand-700">
                {meta.label}
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                {meta.description}
              </p>
            </button>
          );
        })}
      </section>
    </main>
  );
}
