"use client";

import { useRouter } from "next/navigation";
import { MediCoreLogoMark, ROLE_VISUALS } from "@/components/role-icons";
import { useSession } from "@/components/session-context";
import { ROLE_METADATA, ROLE_ORDER } from "@/lib/permissions";
import type { Role } from "@/lib/types";

const PRIMARY_ROLES: Role[] = ROLE_ORDER.filter((role) => role !== "admin");
const ADMIN_ROLE: Role = "admin";

export default function HomePage() {
  const router = useRouter();
  const { setRole } = useSession();

  const handleSelectRole = (role: Role) => {
    setRole(role);
    router.push("/workspace");
  };

  const adminMeta = ROLE_METADATA[ADMIN_ROLE];
  const adminVisual = ROLE_VISUALS[ADMIN_ROLE];

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-50">
      {/* Subtle ambient background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_15%_10%,rgba(37,99,235,0.09),transparent_65%),radial-gradient(ellipse_55%_45%_at_85%_15%,rgba(13,148,136,0.08),transparent_60%),radial-gradient(ellipse_50%_40%_at_50%_95%,rgba(99,102,241,0.05),transparent_65%)]"
      />

      <div className="relative mx-auto flex min-h-screen max-w-5xl flex-col px-6 py-7 sm:py-9">
        {/* Minimal top header */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <MediCoreLogoMark />
            <span className="text-base font-semibold tracking-tight text-slate-900">
              MediCore
            </span>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/80 px-3 py-1 text-xs font-medium text-slate-600 shadow-sm backdrop-blur-sm">
            <span
              className="h-1.5 w-1.5 rounded-full bg-teal-500"
              aria-hidden="true"
            />
            Role-Scoped Access
          </span>
        </header>

        {/* Hero and balanced role grid */}
        <main className="flex flex-1 flex-col justify-center py-8 sm:py-10">
          <div className="mb-8 max-w-2xl space-y-2.5">
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-[2.25rem] sm:leading-tight">
              Hospital, Appointment &amp; Patient Care Management
            </h1>
            <p className="text-sm leading-relaxed text-slate-600 sm:text-[0.95rem]">
              Select a workspace to continue. Record visibility and permitted
              actions are enforced by role and care relationship.
            </p>
          </div>

          <section aria-label="Role workspaces" className="space-y-4">
            {/* Balanced 2 rows of 3 cards on desktop */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {PRIMARY_ROLES.map((roleKey) => {
                const meta = ROLE_METADATA[roleKey];
                const visual = ROLE_VISUALS[roleKey];
                return (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => handleSelectRole(roleKey)}
                    className={`group flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white/95 p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 ${visual.hoverBorderClasses}`}
                  >
                    <div>
                      <div
                        className={`inline-flex h-10 w-10 items-center justify-center rounded-lg ${visual.badgeClasses}`}
                      >
                        {visual.icon}
                      </div>
                      <h2
                        className={`mt-4 text-[0.95rem] font-semibold text-slate-900 transition-colors ${visual.accentTextClasses}`}
                      >
                        {meta.label}
                      </h2>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                        {meta.description}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors group-hover:text-slate-900">
                      <span>Enter workspace</span>
                      <span
                        aria-hidden="true"
                        className="inline-block transition-transform duration-200 group-hover:translate-x-1"
                      >
                        &rarr;
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Full-width bottom card for Hospital Administrator (no orphan row) */}
            <button
              type="button"
              onClick={() => handleSelectRole(ADMIN_ROLE)}
              className={`group flex w-full flex-col items-start justify-between gap-4 rounded-xl border border-slate-200/90 bg-white/95 p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 sm:flex-row sm:items-center sm:px-6 ${adminVisual.hoverBorderClasses}`}
            >
              <div className="flex items-start gap-4 sm:items-center">
                <div
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${adminVisual.badgeClasses}`}
                >
                  {adminVisual.icon}
                </div>
                <div>
                  <h2
                    className={`text-[0.95rem] font-semibold text-slate-900 transition-colors ${adminVisual.accentTextClasses}`}
                  >
                    {adminMeta.label}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {adminMeta.description}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-slate-600 transition-colors group-hover:text-slate-900">
                <span>Enter workspace</span>
                <span
                  aria-hidden="true"
                  className="inline-block transition-transform duration-200 group-hover:translate-x-1"
                >
                  &rarr;
                </span>
              </div>
            </button>
          </section>
        </main>
      </div>
    </div>
  );
}
