"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ROLE_VISUALS } from "@/components/role-icons";
import { useSession } from "@/components/session-context";
import { SiteFooter } from "@/components/site-footer";
import { SiteNavbar } from "@/components/site-navbar";
import { ROLE_METADATA, ROLE_ORDER } from "@/lib/permissions";
import type { Role } from "@/lib/types";

const PRIMARY_ROLES: Role[] = ROLE_ORDER.filter((role) => role !== "admin");
const ADMIN_ROLE: Role = "admin";

export default function HomePage() {
  const router = useRouter();
  const { setRole, isAuthenticated } = useSession();

  const handleSelectRole = (role: Role) => {
    setRole(role);
    router.push("/workspace");
  };

  const adminMeta = ROLE_METADATA[ADMIN_ROLE];
  const adminVisual = ROLE_VISUALS[ADMIN_ROLE];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <SiteNavbar />

      <div className="relative flex-1 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_45%_at_15%_5%,rgba(15,76,129,0.09),transparent_65%),radial-gradient(ellipse_55%_45%_at_85%_10%,rgba(13,148,136,0.08),transparent_60%)]"
        />

        <main className="relative mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          {/* Hero */}
          <section className="mx-auto max-w-3xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-white/90 px-3 py-1 text-xs font-medium text-teal-700 shadow-xs">
              <span
                className="h-1.5 w-1.5 rounded-full bg-teal-500"
                aria-hidden="true"
              />
              Role-Scoped Clinical Platform
            </span>
            <h1 className="mt-5 text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl sm:leading-tight">
              Hospital, Appointment &amp; Patient Care Management
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
              Coordinate scheduling, encounters, prescriptions, laboratory
              orders, billing, and consent-aware records in one unified,
              audit-ready workspace.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                href={isAuthenticated ? "/dashboard" : "/signup"}
                className="rounded-lg bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
              >
                {isAuthenticated ? "Open Dashboard" : "Get Started"}
              </Link>
              <Link
                href={isAuthenticated ? "/appointments" : "/login"}
                className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
              >
                {isAuthenticated ? "View Appointments" : "Sign In"}
              </Link>
            </div>
          </section>

          {/* Balanced Role Quick-Access Grid */}
          <section
            aria-label="Role workspaces"
            className="mt-16 space-y-4 border-t border-slate-200/80 pt-12"
          >
            <div className="mb-6 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Role-based workspaces
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Explore dedicated views scoped by clinical role and care
                  relationship.
                </p>
              </div>
              <Link
                href="/departments"
                className="text-sm font-medium text-brand-700 hover:text-brand-800"
              >
                Browse departments →
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {PRIMARY_ROLES.map((roleKey) => {
                const meta = ROLE_METADATA[roleKey];
                const visual = ROLE_VISUALS[roleKey];
                return (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => handleSelectRole(roleKey)}
                    className={`group flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2 ${visual.hoverBorderClasses}`}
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

            <button
              type="button"
              onClick={() => handleSelectRole(ADMIN_ROLE)}
              className={`group flex w-full flex-col items-start justify-between gap-4 rounded-xl border border-slate-200/90 bg-white p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2 sm:flex-row sm:items-center sm:px-6 ${adminVisual.hoverBorderClasses}`}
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

      <SiteFooter />
    </div>
  );
}
