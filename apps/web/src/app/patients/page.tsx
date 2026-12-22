"use client";

import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AccessGuard } from "@/components/access-guard";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/components/session-context";
import { EmptyState, PageCard, StatusBadge } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api-client";
import { getStoredAccessToken } from "@/lib/auth-client";
import { webEnv } from "@/lib/env";
import { usePatientsQuery } from "@/lib/queries";
import { registerPatientSchema } from "@/lib/validation";

function RegisterPatientForm() {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const [mrn, setMrn] = useState("");
  const [fullName, setFullName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("1990-01-15");
  const [phone, setPhone] = useState("");
  const [primaryDoctorId, setPrimaryDoctorId] = useState("DOC-3001");
  const [department, setDepartment] = useState("Cardiology");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = registerPatientSchema.safeParse({
      mrn,
      fullName,
      dateOfBirth,
      phone,
      primaryDoctorId,
      department,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check required fields.");
      return;
    }

    if (!webEnv.useLiveApi) {
      setSuccess(`Validated ${parsed.data.fullName} (${parsed.data.mrn}). Enable NEXT_PUBLIC_USE_LIVE_API=true to persist to the API.`);
      return;
    }

    setSubmitting(true);
    try {
      const token = getStoredAccessToken();
      await apiFetch("/api/v1/patients", {
        method: "POST",
        ...(token
          ? { accessToken: token }
          : {
              headers: {
                "x-actor-id": session.userId,
                "x-actor-role": session.role,
                "x-actor-department": session.department,
              },
            }),
        body: JSON.stringify(parsed.data),
      });
      setSuccess(`Registered ${parsed.data.fullName} (${parsed.data.mrn}).`);
      setMrn("");
      setFullName("");
      setPhone("");
      await queryClient.invalidateQueries({ queryKey: ["patients"] });
    } catch {
      setError("Could not register patient. Verify uniqueness and API status.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageCard
      title="Register Synthetic Patient"
      description="Schema-validated intake form available to receptionists and administrators."
    >
      <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-3" noValidate>
        <input
          aria-label="MRN"
          value={mrn}
          onChange={(e) => setMrn(e.target.value)}
          placeholder="MRN-40999"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
        />
        <input
          aria-label="Full name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Full name"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
        />
        <input
          aria-label="Date of birth"
          value={dateOfBirth}
          onChange={(e) => setDateOfBirth(e.target.value)}
          placeholder="YYYY-MM-DD"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
        />
        <input
          aria-label="Phone"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="+1-555-0199"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
        />
        <input
          aria-label="Primary doctor ID"
          value={primaryDoctorId}
          onChange={(e) => setPrimaryDoctorId(e.target.value)}
          placeholder="DOC-3001"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
        />
        <input
          aria-label="Department"
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          placeholder="Cardiology"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
        />
        <div className="sm:col-span-3 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {submitting ? "Registering..." : "Register patient"}
          </button>
          {error ? (
            <p role="alert" className="text-xs font-medium text-red-700">
              {error}
            </p>
          ) : null}
          {success ? (
            <p role="status" className="text-xs font-medium text-emerald-700">
              {success}
            </p>
          ) : null}
        </div>
      </form>
    </PageCard>
  );
}

function PatientsContent() {
  const { session } = useSession();
  const { data: patients = [], isLoading } = usePatientsQuery(session);
  const canRegister =
    session.role === "receptionist" || session.role === "admin";

  if (isLoading) {
    return <p className="text-sm text-slate-500">Loading patients...</p>;
  }

  return (
    <div className="space-y-6">
      {canRegister ? <RegisterPatientForm /> : null}
      <PageCard
        title="Authorized Patient Directory"
        description="Only patients permitted by your role and active consent rules are listed."
      >
      {patients.length === 0 ? (
        <EmptyState message="No patient records are authorized for this role." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-medium">MRN</th>
                <th className="py-2 pr-4 font-medium">Patient</th>
                <th className="py-2 pr-4 font-medium">Department</th>
                <th className="py-2 pr-4 font-medium">Contact</th>
                <th className="py-2 font-medium">Consent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {patients.map((patient) => (
                <tr key={patient.id}>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                    {patient.mrn}
                  </td>
                  <td className="py-3 pr-4 font-medium text-slate-900">
                    {patient.fullName}
                  </td>
                  <td className="py-3 pr-4 text-slate-600">
                    {patient.department}
                  </td>
                  <td className="py-3 pr-4 text-slate-600">{patient.phone}</td>
                  <td className="py-3">
                    <StatusBadge
                      label={patient.consentStatus}
                      tone={
                        patient.consentStatus === "granted"
                          ? "green"
                          : patient.consentStatus === "restricted"
                            ? "amber"
                            : "red"
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </PageCard>
    </div>
  );
}

export default function PatientsPage() {
  return (
    <AppShell
      title="Patients"
      subtitle="Consent-aware patient registry scoped by role"
    >
      <AccessGuard moduleKey="patients">
        <PatientsContent />
      </AccessGuard>
    </AppShell>
  );
}
