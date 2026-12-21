export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-16">
      <div className="space-y-4">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-700">
          MediCore
        </p>
        <h1 className="text-4xl font-semibold tracking-tight text-slate-900">
          Hospital, Appointment &amp; Patient Care Management
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-slate-600">
          Unified workspace for scheduling, clinical encounters, prescriptions,
          laboratory operations, billing, and consent-aware record access.
        </p>
      </div>
    </main>
  );
}
