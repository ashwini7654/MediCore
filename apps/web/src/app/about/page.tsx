import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { SiteNavbar } from "@/components/site-navbar";

const PILLARS = [
  {
    title: "Least-Privilege RBAC",
    description:
      "Every REST endpoint verifies caller identity, role scopes, and care relationships server-side so sensitive records are never exposed to unauthorized roles.",
  },
  {
    title: "Consent-Aware Workflows",
    description:
      "Patients control consent state directly. Revoking consent immediately blocks clinician reads, new encounters, FHIR exports, and retrieval matches.",
  },
  {
    title: "Concurrency-Safe Scheduling",
    description:
      "Appointment booking uses idempotency keys, per-provider locking, and database exclusion constraints to eliminate double-booked clinic slots.",
  },
  {
    title: "Immutable Audit Trail",
    description:
      "Reads, writes, denials, consent updates, and session events record correlation IDs without storing passwords, tokens, or raw clinical narratives.",
  },
];

export default function AboutPage() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <SiteNavbar />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
            About MediCore
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            MediCore is a hospital operations, appointment scheduling, and
            patient care management platform built around strict data boundaries,
            interoperability, and resilient engineering.
          </p>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2">
          {PILLARS.map((item) => (
            <section
              key={item.title}
              className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <h2 className="text-sm font-semibold text-brand-700">
                {item.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {item.description}
              </p>
            </section>
          ))}
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Ready to explore the platform?
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Sign in with a seeded role account or create a new patient profile.
            </p>
          </div>
          <div className="flex gap-2.5">
            <Link
              href="/login"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Sign In
            </Link>
            <Link
              href="/signup"
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800"
            >
              Create Account
            </Link>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
