import Link from "next/link";
import { MediCoreLogoMark } from "@/components/role-icons";

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <MediCoreLogoMark />
              <span className="text-base font-semibold tracking-tight text-slate-900">
                MediCore
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              Modern hospital operations, scheduling, and patient care platform
              built with least-privilege access control and consent-aware
              clinical workflows.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-900">
              Quick Links
            </h3>
            <ul className="mt-3 space-y-2 text-xs text-slate-600">
              <li>
                <Link href="/" className="hover:text-brand-700">
                  Home
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className="hover:text-brand-700">
                  Dashboard
                </Link>
              </li>
              <li>
                <Link href="/appointments" className="hover:text-brand-700">
                  Appointments
                </Link>
              </li>
              <li>
                <Link href="/departments" className="hover:text-brand-700">
                  Departments
                </Link>
              </li>
              <li>
                <Link href="/about" className="hover:text-brand-700">
                  About &amp; Help
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-900">
              Clinical Modules
            </h3>
            <ul className="mt-3 space-y-2 text-xs text-slate-600">
              <li>
                <Link href="/patients" className="hover:text-brand-700">
                  Patient Registry
                </Link>
              </li>
              <li>
                <Link href="/clinical" className="hover:text-brand-700">
                  Encounters &amp; Prescriptions
                </Link>
              </li>
              <li>
                <Link href="/laboratory" className="hover:text-brand-700">
                  Laboratory Results
                </Link>
              </li>
              <li>
                <Link href="/billing" className="hover:text-brand-700">
                  Billing &amp; Invoices
                </Link>
              </li>
              <li>
                <Link href="/admin" className="hover:text-brand-700">
                  Administration &amp; Audit
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-900">
              Security &amp; Compliance
            </h3>
            <ul className="mt-3 space-y-2 text-xs text-slate-600">
              <li>HIPAA-ready RBAC architecture</li>
              <li>Explicit consent &amp; audit logging</li>
              <li>JWT rotation &amp; token revocation</li>
              <li className="text-slate-400">
                Uses synthetic records for local environments.
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-6 text-xs text-slate-500 sm:flex-row">
          <p>© 2026 MediCore. All rights reserved.</p>
          <p>Clinical Blue &amp; Teal Operations Suite</p>
        </div>
      </div>
    </footer>
  );
}
