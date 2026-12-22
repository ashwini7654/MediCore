"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteNavbar } from "@/components/site-navbar";
import {
  EmptyState,
  SkeletonCard,
  StatusBadge,
} from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api-client";

interface DepartmentItem {
  id: string;
  name: string;
  leadName: string;
  description: string;
  providers: Array<{
    doctorId: string;
    doctorName: string;
    nextWindow: string | null;
  }>;
  activeAppointments: number;
}

export default function DepartmentsPage() {
  const [search, setSearch] = useState("");
  const { data, isLoading, isError } = useQuery({
    queryKey: ["public-departments"],
    queryFn: () => apiFetch<{ data: DepartmentItem[] }>("/api/v1/departments"),
  });

  const departments = (data?.data ?? []).filter(
    (dept) =>
      dept.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      dept.leadName.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <SiteNavbar />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              Departments &amp; Providers
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Live clinical directory loaded directly from the MediCore API.
            </p>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter departments or leads..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none sm:w-64"
          />
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {isLoading ? (
            <>
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </>
          ) : isError ? (
            <div className="col-span-full rounded-xl border border-red-200 bg-white p-6">
              <EmptyState
                title="Directory unavailable"
                message="Start the MediCore API service on port 4000 to load live department schedules."
              />
            </div>
          ) : departments.length === 0 ? (
            <div className="col-span-full rounded-xl border border-slate-200 bg-white p-6">
              <EmptyState message="No departments matched your search." />
            </div>
          ) : (
            departments.map((dept) => (
              <article
                key={dept.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-sm transition-shadow hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-base font-semibold text-slate-900">
                      {dept.name}
                    </h2>
                    <StatusBadge
                      label={`${dept.activeAppointments} active`}
                      tone="teal"
                    />
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    {dept.description}
                  </p>
                  <p className="mt-3 text-xs text-slate-500">
                    Lead:{" "}
                    <span className="font-medium text-slate-800">
                      {dept.leadName}
                    </span>
                  </p>
                  {dept.providers.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {dept.providers.map((p) => (
                        <span
                          key={p.doctorId}
                          className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700"
                        >
                          {p.doctorName}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="mt-5 border-t border-slate-100 pt-4">
                  <Link
                    href="/dashboard"
                    className="text-xs font-semibold text-brand-700 hover:text-brand-800"
                  >
                    Open workspace to schedule →
                  </Link>
                </div>
              </article>
            ))
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
