import {
  APPOINTMENTS,
  ENCOUNTERS,
  INVOICES,
  LAB_ORDERS,
  PATIENTS,
  PRESCRIPTIONS,
} from "./data";
import {
  filterAppointmentsForSession,
  filterEncountersForSession,
  filterInvoicesForSession,
  filterLabOrdersForSession,
  filterPatientsForSession,
  filterPrescriptionsForSession,
  ROLE_METADATA,
} from "./permissions";
import type { AssistantCitation, UserSession } from "./types";

export const MAX_PROMPT_LENGTH = 500;

export interface StreamAssistantOptions {
  prompt: string;
  session: UserSession;
  aiAvailable: boolean;
  signal: AbortSignal;
  chunkDelayMs?: number;
  onChunk: (chunk: string) => void;
  onCitations?: (citations: AssistantCitation[]) => void;
}

export interface AssistantStreamResult {
  text: string;
  citations: AssistantCitation[];
  cancelled: boolean;
}

export class AssistantUnavailableError extends Error {
  constructor(message = "Assistant service is currently unavailable.") {
    super(message);
    this.name = "AssistantUnavailableError";
  }
}

export class AssistantInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssistantInputError";
  }
}

export function validatePrompt(rawPrompt: string): string {
  const cleaned = rawPrompt.trim();
  if (cleaned.length === 0) {
    throw new AssistantInputError("Enter a question before sending.");
  }
  if (cleaned.length > MAX_PROMPT_LENGTH) {
    throw new AssistantInputError(
      `Keep questions under ${MAX_PROMPT_LENGTH} characters.`
    );
  }
  return cleaned;
}

export function buildGroundedReply(
  prompt: string,
  session: UserSession
): { text: string; citations: AssistantCitation[] } {
  const normalized = prompt.toLowerCase();
  const roleLabel = ROLE_METADATA[session.role].label;

  const patients = filterPatientsForSession(session, PATIENTS);
  const appointments = filterAppointmentsForSession(session, APPOINTMENTS);
  const encounters = filterEncountersForSession(session, ENCOUNTERS, PATIENTS);
  const prescriptions = filterPrescriptionsForSession(
    session,
    PRESCRIPTIONS,
    PATIENTS
  );
  const labOrders = filterLabOrdersForSession(session, LAB_ORDERS, PATIENTS);
  const invoices = filterInvoicesForSession(session, INVOICES);

  const asksClinical =
    normalized.includes("diagnosis") ||
    normalized.includes("encounter") ||
    normalized.includes("prescription") ||
    normalized.includes("medication") ||
    normalized.includes("clinical");
  const asksLab =
    normalized.includes("lab") ||
    normalized.includes("specimen") ||
    normalized.includes("result");
  const asksBilling =
    normalized.includes("invoice") ||
    normalized.includes("billing") ||
    normalized.includes("payment") ||
    normalized.includes("balance");
  const asksAppointment =
    normalized.includes("appointment") ||
    normalized.includes("schedule") ||
    normalized.includes("waitlist");

  const citations: AssistantCitation[] = [];
  const sections: string[] = [];

  if (asksClinical) {
    if (encounters.length === 0 && prescriptions.length === 0) {
      return {
        text: `Your ${roleLabel} role does not have access to clinical diagnoses, encounter notes, or prescriptions. Use authorized modules from the navigation menu.`,
        citations: [],
      };
    }

    const encLines = encounters.map(
      (e) =>
        `${e.patientName}: ${e.diagnosisSummary} (${e.diagnosisCode}, ${e.status})`
    );
    const rxLines = prescriptions.map(
      (rx) => `${rx.patientName}: ${rx.medication} ${rx.dosage} (${rx.status})`
    );

    if (encLines.length > 0) {
      sections.push(`Authorized encounters: ${encLines.join("; ")}.`);
      encounters.slice(0, 3).forEach((e) => {
        citations.push({
          id: e.id,
          resourceType: "encounter",
          label: `${e.id} · ${e.patientName}`,
          href: "/clinical",
        });
      });
    }

    if (rxLines.length > 0) {
      sections.push(`Active prescriptions: ${rxLines.join("; ")}.`);
      prescriptions.slice(0, 2).forEach((rx) => {
        citations.push({
          id: rx.id,
          resourceType: "prescription",
          label: `${rx.id} · ${rx.medication}`,
          href: "/clinical",
        });
      });
    }
  }

  if (asksLab) {
    if (labOrders.length === 0) {
      return {
        text: `Your ${roleLabel} role does not have access to laboratory orders or results.`,
        citations: [],
      };
    }

    const labLines = labOrders.map((o) =>
      o.resultValue
        ? `${o.testName} (${o.patientName}): ${o.resultValue} ${o.unit ?? ""} [${o.specimenStatus}]`
        : `${o.testName} (${o.patientName}): ${o.specimenStatus}`
    );
    sections.push(`Laboratory items: ${labLines.join("; ")}.`);
    labOrders.slice(0, 3).forEach((o) => {
      citations.push({
        id: o.id,
        resourceType: "lab_order",
        label: `${o.id} · ${o.testName}`,
        href: "/laboratory",
      });
    });
  }

  if (asksBilling) {
    if (invoices.length === 0) {
      return {
        text: `Your ${roleLabel} role does not have access to billing or invoice records.`,
        citations: [],
      };
    }

    const totalOpen = invoices
      .filter((inv) => inv.status === "issued" || inv.status === "overdue")
      .reduce((sum, inv) => sum + inv.amountUsd, 0);
    const invLines = invoices.map(
      (inv) => `${inv.id} (${inv.status}, $${inv.amountUsd})`
    );
    sections.push(
      `Open balance across authorized invoices is $${totalOpen}. Records: ${invLines.join(", ")}.`
    );
    invoices.slice(0, 3).forEach((inv) => {
      citations.push({
        id: inv.id,
        resourceType: "invoice",
        label: `${inv.id} · ${inv.status}`,
        href: "/billing",
      });
    });
  }

  if (asksAppointment) {
    if (appointments.length === 0) {
      return {
        text: `No appointment schedule is assigned to the ${roleLabel} role.`,
        citations: [],
      };
    }

    const aptLines = appointments.map(
      (a) => `${a.patientName} at ${a.scheduledAt} (${a.status.replace("_", " ")})`
    );
    sections.push(`Authorized appointments: ${aptLines.join("; ")}.`);
    appointments.slice(0, 3).forEach((a) => {
      citations.push({
        id: a.id,
        resourceType: "appointment",
        label: `${a.id} · ${a.scheduledAt}`,
        href: "/appointments",
      });
    });
  }

  if (sections.length === 0) {
    const counts: string[] = [];
    if (patients.length > 0) {
      counts.push(`${patients.length} patient record(s)`);
      citations.push({
        id: patients[0].id,
        resourceType: "patient",
        label: `${patients[0].mrn} · ${patients[0].fullName}`,
        href: session.role === "patient" ? "/workspace" : "/patients",
      });
    }
    if (appointments.length > 0) {
      counts.push(`${appointments.length} appointment(s)`);
      citations.push({
        id: appointments[0].id,
        resourceType: "appointment",
        label: `${appointments[0].id} · ${appointments[0].scheduledAt}`,
        href: "/appointments",
      });
    }
    if (labOrders.length > 0) {
      counts.push(`${labOrders.length} lab order(s)`);
      citations.push({
        id: labOrders[0].id,
        resourceType: "lab_order",
        label: `${labOrders[0].id} · ${labOrders[0].testName}`,
        href: "/laboratory",
      });
    }
    if (invoices.length > 0) {
      counts.push(`${invoices.length} invoice(s)`);
      citations.push({
        id: invoices[0].id,
        resourceType: "invoice",
        label: `${invoices[0].id} · ${invoices[0].status}`,
        href: "/billing",
      });
    }

    sections.push(
      `Summary for ${roleLabel}: ${counts.join(", ")}. Ask specifically about appointments, encounters, labs, or invoices to inspect authorized details.`
    );
  }

  return {
    text: sections.join(" "),
    citations,
  };
}

function splitIntoChunks(text: string): string[] {
  const words = text.split(" ");
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += 3) {
    const slice = words.slice(i, i + 3).join(" ");
    chunks.push(i === 0 ? slice : ` ${slice}`);
  }
  return chunks;
}

function waitWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return signal.aborted
      ? Promise.reject(new DOMException("Aborted", "AbortError"))
      : Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }

    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };

    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function streamAssistantResponse({
  prompt,
  session,
  aiAvailable,
  signal,
  chunkDelayMs = 28,
  onChunk,
  onCitations,
}: StreamAssistantOptions): Promise<AssistantStreamResult> {
  const validPrompt = validatePrompt(prompt);

  if (!aiAvailable) {
    throw new AssistantUnavailableError(
      "The assistant is currently unavailable. All core MediCore workflows remain available."
    );
  }

  const { text, citations } = buildGroundedReply(validPrompt, session);
  const chunks = splitIntoChunks(text);
  let accumulated = "";

  for (const chunk of chunks) {
    try {
      await waitWithAbort(chunkDelayMs, signal);
    } catch {
      return {
        text: accumulated,
        citations: [],
        cancelled: true,
      };
    }

    accumulated += chunk;
    onChunk(accumulated);
  }

  onCitations?.(citations);

  return {
    text: accumulated,
    citations,
    cancelled: false,
  };
}
