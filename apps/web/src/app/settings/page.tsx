"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast-provider";
import { PageCard, StatusBadge } from "@/components/ui/primitives";
import { ApiClientError } from "@/lib/api-client";
import { ROLE_METADATA } from "@/lib/permissions";

export default function SettingsPage() {
  const router = useRouter();
  const {
    user,
    isAuthenticated,
    updateProfile,
    logout,
    aiAvailable,
    setAiAvailable,
  } = useSession();
  const { notify } = useToast();

  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(user?.name ?? "");
    setPhone(user?.phone ?? "");
  }, [user]);

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAuthenticated) return;
    setSaving(true);
    try {
      await updateProfile({
        name: name.trim(),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      });
      notify({
        title: "Profile updated",
        description: "Your account details have been saved.",
        tone: "success",
      });
    } catch (err) {
      notify({
        title: "Update failed",
        description:
          err instanceof ApiClientError
            ? err.message
            : "Could not save profile changes.",
        tone: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    notify({ title: "Signed out", tone: "info" });
    router.push("/");
  };

  return (
    <AppShell
      title="Settings"
      subtitle="Manage your profile, session security, and assistant preferences"
    >
      <div className="max-w-2xl space-y-6">
        <PageCard
          title="Account Profile"
          description="Persisted through PATCH /api/v1/auth/profile."
        >
          {!isAuthenticated || !user ? (
            <div className="space-y-3 text-sm text-slate-600">
              <p>Sign in to edit your profile details.</p>
              <Link
                href="/login"
                className="inline-flex rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="flex items-center gap-3 pb-2">
                <StatusBadge label={ROLE_METADATA[user.role].label} tone="blue" />
                <span className="text-xs text-slate-500">{user.email}</span>
              </div>

              <div>
                <label
                  htmlFor="settings-name"
                  className="block text-xs font-medium text-slate-700"
                >
                  Full name
                </label>
                <input
                  id="settings-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-phone"
                  className="block text-xs font-medium text-slate-700"
                >
                  Phone number
                </label>
                <input
                  id="settings-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1-555-0101"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-700 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
              >
                {saving ? "Saving..." : "Save changes"}
              </button>
            </form>
          )}
        </PageCard>

        <PageCard
          title="Assistant Preferences"
          description="Control availability of the side-panel assistant during local sessions."
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900">
                Enable AI Assistant Panel
              </p>
              <p className="text-xs text-slate-500">
                Core hospital workflows remain fully operational when disabled.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAiAvailable(!aiAvailable)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                aiAvailable
                  ? "bg-teal-600 text-white hover:bg-teal-700"
                  : "bg-slate-200 text-slate-700 hover:bg-slate-300"
              }`}
            >
              {aiAvailable ? "Enabled" : "Disabled"}
            </button>
          </div>
        </PageCard>

        {isAuthenticated ? (
          <PageCard title="Session Security">
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              Revoke session &amp; log out
            </button>
          </PageCard>
        ) : null}
      </div>
    </AppShell>
  );
}
