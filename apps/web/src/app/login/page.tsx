"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { MediCoreLogoMark } from "@/components/role-icons";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast-provider";
import { ApiClientError } from "@/lib/api-client";

const QUICK_ACCOUNTS = [
  { label: "Doctor", email: "elena.carter@medicore.local" },
  { label: "Patient", email: "aarav.nair@medicore.local" },
  { label: "Receptionist", email: "priya.menon@medicore.local" },
  { label: "Lab Tech", email: "david.okafor@medicore.local" },
  { label: "Billing", email: "hannah.brooks@medicore.local" },
  { label: "Admin", email: "rohan.kulkarni@medicore.local" },
];

export default function LoginPage() {
  const router = useRouter();
  const { login } = useSession();
  const { notify } = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Please enter both your email and password.");
      return;
    }

    setSubmitting(true);
    try {
      const user = await login(email.trim(), password);
      notify({
        title: `Welcome back, ${user.name}`,
        description: `Signed in to ${user.department}`,
        tone: "success",
      });
      router.push("/dashboard");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to sign in right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-slate-50 lg:grid-cols-2">
      {/* Left Brand Panel */}
      <div className="hidden flex-col justify-between bg-gradient-to-br from-brand-900 via-brand-700 to-teal-700 p-12 text-white lg:flex">
        <Link href="/" className="flex items-center gap-3">
          <MediCoreLogoMark />
          <span className="text-lg font-semibold tracking-tight">MediCore</span>
        </Link>

        <div className="max-w-md space-y-5">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            Unified clinical operations with strict role-scoped access.
          </h1>
          <p className="text-sm leading-relaxed text-brand-100">
            Manage scheduling, patient care encounters, laboratory orders,
            billing, and consent workflows from one secure workspace.
          </p>
          <ul className="space-y-2.5 pt-2 text-sm text-brand-50">
            <li className="flex items-center gap-2.5">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-300" />
              JWT sessions with refresh rotation &amp; instant revocation
            </li>
            <li className="flex items-center gap-2.5">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-300" />
              Least-privilege RBAC enforced on every API route
            </li>
            <li className="flex items-center gap-2.5">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-300" />
              Consent-aware records with immutable audit logging
            </li>
          </ul>
        </div>

        <p className="text-xs text-brand-200">© 2026 MediCore</p>
      </div>

      {/* Right Form Panel */}
      <main className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <MediCoreLogoMark />
            <Link href="/" className="text-lg font-semibold text-slate-900">
              MediCore
            </Link>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            Sign in to your account
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Access your role-scoped hospital workspace.
          </p>

          <form
            onSubmit={handleSubmit}
            className="mt-8 space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            noValidate
          >
            {error ? (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
              >
                {error}
              </div>
            ) : null}

            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-medium text-slate-700"
              >
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@medicore.local"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-16 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-slate-600">
            Don&apos;t have an account?{" "}
            <Link
              href="/signup"
              className="font-semibold text-brand-700 hover:text-brand-800"
            >
              Create one
            </Link>
          </p>

          <div className="mt-8 rounded-xl border border-slate-200 bg-white/80 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Quick-fill seeded local account
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {QUICK_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => {
                    setEmail(acct.email);
                    setPassword("MediCore-Synth-2026!");
                    setError(null);
                  }}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
                >
                  {acct.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
