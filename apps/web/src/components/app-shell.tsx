"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { AssistantPanel } from "@/components/assistant/assistant-panel";
import { MediCoreLogoMark } from "@/components/role-icons";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast-provider";
import {
  getAccessibleNav,
  ROLE_METADATA,
  ROLE_ORDER,
} from "@/lib/permissions";
import type { Role } from "@/lib/types";

interface AppShellProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
}

export function AppShell({ title, subtitle, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, setRole, isAuthenticated, user, logout } = useSession();
  const { notify } = useToast();
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const navItems = getAccessibleNav(session.role);
  const roleMeta = ROLE_METADATA[session.role];

  const handleLogout = async () => {
    await logout();
    notify({ title: "Signed out", description: "Session revoked.", tone: "info" });
    router.push("/");
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside
        className={`hidden shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-200 md:flex ${
          collapsed ? "w-20" : "w-64"
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
          <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
            <MediCoreLogoMark />
            {!collapsed ? (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight text-slate-900">
                  MediCore
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {session.department}
                </p>
              </div>
            ) : null}
          </Link>
          <button
            type="button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed((prev) => !prev)}
            className="rounded-md p-1 text-xs text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            {collapsed ? "»" : "«"}
          </button>
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const targetHref =
              item.key === "workspace" ? "/dashboard" : item.href;
            const active =
              pathname === item.href ||
              (item.key === "workspace" && pathname === "/dashboard");
            return (
              <Link
                key={item.key}
                href={targetHref}
                title={collapsed ? item.label : undefined}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    active ? "bg-teal-500" : "bg-slate-300"
                  }`}
                />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </Link>
            );
          })}

          <Link
            href="/settings"
            title={collapsed ? "Settings" : undefined}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              pathname === "/settings"
                ? "bg-brand-50 text-brand-700"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                pathname === "/settings" ? "bg-teal-500" : "bg-slate-300"
              }`}
            />
            {!collapsed ? <span className="truncate">Settings</span> : null}
          </Link>
        </nav>

        <div className="border-t border-slate-200 p-4">
          {!collapsed ? (
            <>
              <p className="truncate text-sm font-medium text-slate-900">
                {session.name}
              </p>
              {isAuthenticated && user ? (
                <div className="mt-2 space-y-2">
                  <p className="truncate text-xs text-slate-500">{user.email}</p>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    Log Out
                  </button>
                </div>
              ) : (
                <>
                  <label
                    htmlFor="role-switcher"
                    className="mt-2 block text-[11px] font-medium uppercase tracking-wide text-slate-500"
                  >
                    Active Role
                  </label>
                  <select
                    id="role-switcher"
                    value={session.role}
                    onChange={(e) => setRole(e.target.value as Role)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-brand-700 focus:outline-none"
                  >
                    {ROLE_ORDER.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_METADATA[r].label}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </>
          ) : (
            <Link
              href="/settings"
              aria-label="Account settings"
              className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white"
            >
              {session.name.slice(0, 1).toUpperCase()}
            </Link>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-6 py-3.5 backdrop-blur-sm">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
              <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-brand-100">
                {roleMeta.shortLabel}
              </span>
            </div>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {!isAuthenticated ? (
              <>
                <select
                  aria-label="Mobile role switcher"
                  value={session.role}
                  onChange={(e) => setRole(e.target.value as Role)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 md:hidden"
                >
                  {ROLE_ORDER.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_METADATA[r].label}
                    </option>
                  ))}
                </select>
                <Link
                  href="/login"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Sign In
                </Link>
              </>
            ) : (
              <Link
                href="/settings"
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Profile
              </Link>
            )}
            <button
              type="button"
              onClick={() => setAssistantOpen((prev) => !prev)}
              aria-expanded={assistantOpen}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-brand-800"
            >
              {assistantOpen ? "Hide assistant" : "Assistant"}
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 p-6">{children}</main>
          {assistantOpen ? (
            <AssistantPanel
              open={assistantOpen}
              onClose={() => setAssistantOpen(false)}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
