"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast-provider";
import { Modal } from "@/components/ui/primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";

interface ProviderOption {
  id: string;
  name: string;
  department: string;
}

interface BookAppointmentModalProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderOption[];
}

export function BookAppointmentModal({
  open,
  onClose,
  providers,
}: BookAppointmentModalProps) {
  const { accessToken, session } = useSession();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const defaultDoctor = providers[0]?.id ?? "DOC-3001";
  const [patientId, setPatientId] = useState(
    session.role === "patient" ? (session.patientId ?? session.userId) : "PAT-1001"
  );
  const [doctorId, setDoctorId] = useState(defaultDoctor);
  const [date, setDate] = useState("2026-12-27");
  const [time, setTime] = useState("10:00");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!accessToken) {
      setError("Sign in first to save a real appointment to the backend.");
      return;
    }
    if (!reason.trim() || reason.trim().length < 2) {
      setError("Enter a brief reason for this appointment.");
      return;
    }

    const selectedProvider = providers.find((p) => p.id === doctorId);
    const startIso = new Date(`${date}T${time}:00.000Z`).toISOString();
    const endIso = new Date(Date.parse(startIso) + 30 * 60_000).toISOString();

    setSubmitting(true);
    try {
      await apiFetch("/api/v1/workflows/appointments/book", {
        method: "POST",
        accessToken,
        body: JSON.stringify({
          patientId: patientId.trim(),
          doctorId,
          department: selectedProvider?.department ?? "Cardiology",
          startTime: startIso,
          endTime: endIso,
          timeZone: "UTC",
          reason: reason.trim(),
          idempotencyKey: `ui-book-${patientId}-${date}-${time}`,
        }),
      });

      await queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      await queryClient.invalidateQueries({ queryKey: ["live-appointments"] });
      notify({
        title: "Appointment booked",
        description: `${date} at ${time} UTC confirmed.`,
        tone: "success",
      });
      setReason("");
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to book appointment right now."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} title="Book Appointment" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        ) : null}

        <div>
          <label
            htmlFor="book-patient"
            className="block text-xs font-medium text-slate-700"
          >
            Patient ID
          </label>
          <input
            id="book-patient"
            type="text"
            value={patientId}
            disabled={session.role === "patient"}
            onChange={(e) => setPatientId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100"
          />
        </div>

        <div>
          <label
            htmlFor="book-doctor"
            className="block text-xs font-medium text-slate-700"
          >
            Provider
          </label>
          <select
            id="book-doctor"
            value={doctorId}
            onChange={(e) => setDoctorId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.department})
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="book-date"
              className="block text-xs font-medium text-slate-700"
            >
              Date
            </label>
            <input
              id="book-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label
              htmlFor="book-time"
              className="block text-xs font-medium text-slate-700"
            >
              Time (UTC)
            </label>
            <input
              id="book-time"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="book-reason"
            className="block text-xs font-medium text-slate-700"
          >
            Reason for visit
          </label>
          <input
            id="book-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Follow-up consultation"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            {submitting ? "Booking..." : "Confirm Booking"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
