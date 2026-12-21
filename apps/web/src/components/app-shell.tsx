"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { AssistantPanel } from "@/components/assistant/assistant-panel";
import { useSession } from "@/components/session-context";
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
  const { session, setRole } = useSession();
  const [assistantOpen, setAssistantOpen] = useState(false);

  const navItems = getAccessibleNav(session.role);
  const roleMeta = ROLE_METADATA[session.role];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="border-b border-slate-100 px-5 py-4">
          <Link
            href="/"
            className="text-base font-semibold tracking-tight text-slate-900"
          >
            MediCore
          </Link>
          <p className="mt-0.5 text-xs text-slate-500">{session.department}</p>
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.key}
                href={item.href}
                className={`block rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4">
          <p className="text-sm font-medium text-slate-900">{session.name}</p>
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
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
          >
            {ROLE_ORDER.map((r) => (
              <option key={r} value={r}>
                {ROLE_METADATA[r].label}
              </option>
            ))}
          </select>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                {roleMeta.shortLabel}
              </span>
            </div>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Mobile role switcher"
              value={session.role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 md:hidden"
            >
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  {ROLE_METADATA[r].label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAssistantOpen((prev) => !prev)}
              aria-expanded={assistantOpen}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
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
