import { z } from "zod";
import { ApiError, badGateway } from "../core/errors.js";
import type { HospitalStore } from "../core/store.js";

export const fhirPatientSchema = z.object({
  resourceType: z.literal("Patient"),
  id: z.string().min(1).max(64),
  identifier: z
    .array(z.object({ system: z.string().min(1), value: z.string().min(1) }))
    .min(1),
  name: z
    .array(z.object({ text: z.string().min(1).max(160) }))
    .min(1),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  telecom: z
    .array(z.object({ system: z.enum(["phone", "email"]), value: z.string().min(1) }))
    .optional(),
});

export const fhirAppointmentSchema = z.object({
  resourceType: z.literal("Appointment"),
  id: z.string().min(1).max(64),
  status: z.enum([
    "proposed",
    "pending",
    "booked",
    "arrived",
    "fulfilled",
    "cancelled",
    "waitlist",
  ]),
  start: z.string().datetime(),
  end: z.string().datetime(),
  description: z.string().max(240).optional(),
  participant: z
    .array(
      z.object({
        actor: z.object({ reference: z.string().min(1) }),
        status: z.enum(["accepted", "declined", "tentative", "needs-action"]),
      })
    )
    .min(1),
});

export const fhirEncounterSchema = z.object({
  resourceType: z.literal("Encounter"),
  id: z.string().min(1).max(64),
  status: z.enum(["in-progress", "finished", "cancelled"]),
  subject: z.object({ reference: z.string().min(1) }),
  period: z.object({ start: z.string().min(1) }),
  reasonCode: z
    .array(z.object({ text: z.string().min(1) }))
    .optional(),
});

export const fhirObservationSchema = z.object({
  resourceType: z.literal("Observation"),
  id: z.string().min(1).max(64),
  status: z.enum(["registered", "preliminary", "final", "amended"]),
  code: z.object({ text: z.string().min(1) }),
  subject: z.object({ reference: z.string().min(1) }),
  valueQuantity: z
    .object({
      value: z.union([z.number(), z.string()]),
      unit: z.string().min(1),
    })
    .optional(),
});

export const fhirResourceSchema = z.discriminatedUnion("resourceType", [
  fhirPatientSchema,
  fhirAppointmentSchema,
  fhirEncounterSchema,
  fhirObservationSchema,
]);

export type FhirResource = z.infer<typeof fhirResourceSchema>;

export const fhirBundleSchema = z.object({
  resourceType: z.literal("Bundle"),
  type: z.literal("collection"),
  total: z.number().int().min(0),
  entry: z.array(z.object({ resource: fhirResourceSchema })),
});

export type FhirBundle = z.infer<typeof fhirBundleSchema>;

export type FhirTransport = (
  resource: FhirResource,
  options: { timeoutMs: number }
) => Promise<{ remoteId: string }>;

function mapAppointmentStatus(
  status: string
): z.infer<typeof fhirAppointmentSchema>["status"] {
  switch (status) {
    case "checked_in":
    case "in_progress":
      return "arrived";
    case "completed":
      return "fulfilled";
    case "cancelled":
      return "cancelled";
    case "waitlisted":
      return "waitlist";
    default:
      return "booked";
  }
}

export function buildSyntheticFhirBundle(
  store: HospitalStore,
  patientId: string,
  includeClinical: boolean
): FhirBundle | null {
  const patient = store.patients.find((p) => p.id === patientId);
  if (!patient) {
    return null;
  }

  const entries: Array<{ resource: FhirResource }> = [
    {
      resource: {
        resourceType: "Patient",
        id: patient.id,
        identifier: [{ system: "urn:medicore:mrn", value: patient.mrn }],
        name: [{ text: patient.fullName }],
        birthDate: patient.dateOfBirth,
        telecom: [{ system: "phone", value: patient.phone }],
      },
    },
  ];

  for (const apt of store.appointments.filter((a) => a.patientId === patient.id)) {
    entries.push({
      resource: {
        resourceType: "Appointment",
        id: apt.id,
        status: mapAppointmentStatus(apt.status),
        start: apt.startTime,
        end: apt.endTime,
        description: apt.reason,
        participant: [
          { actor: { reference: `Patient/${apt.patientId}` }, status: "accepted" },
          {
            actor: { reference: `Practitioner/${apt.doctorId}` },
            status: "accepted",
          },
        ],
      },
    });
  }

  if (includeClinical) {
    for (const enc of store.encounters.filter((e) => e.patientId === patient.id)) {
      entries.push({
        resource: {
          resourceType: "Encounter",
          id: enc.id,
          status: enc.status === "signed" ? "finished" : "in-progress",
          subject: { reference: `Patient/${enc.patientId}` },
          period: { start: enc.encounterDate },
          reasonCode: [{ text: enc.diagnosisCode }],
        },
      });
    }

    for (const lab of store.labOrders.filter((o) => o.patientId === patient.id)) {
      entries.push({
        resource: {
          resourceType: "Observation",
          id: lab.id,
          status: lab.specimenStatus === "final" ? "final" : "preliminary",
          code: { text: lab.testName },
          subject: { reference: `Patient/${lab.patientId}` },
          ...(lab.resultValue && lab.unit
            ? {
                valueQuantity: {
                  value: lab.resultValue,
                  unit: lab.unit,
                },
              }
            : {}),
        },
      });
    }
  }

  return fhirBundleSchema.parse({
    resourceType: "Bundle",
    type: "collection",
    total: entries.length,
    entry: entries,
  });
}

function wait(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ImportedFhirRecord {
  remoteId: string;
  resourceType: FhirResource["resourceType"];
  resourceId: string;
  attempts: number;
  importedAt: string;
}

export class FhirExchangeClient {
  private readonly importedByKey = new Map<string, ImportedFhirRecord>();
  private readonly resources = new Map<string, FhirResource>();
  private readonly transport: FhirTransport;
  private readonly baseBackoffMs: number;

  constructor(options: { transport?: FhirTransport; baseBackoffMs?: number } = {}) {
    this.transport =
      options.transport ??
      (async (resource) => ({
        remoteId: `FHIR-${resource.resourceType}-${resource.id}`,
      }));
    this.baseBackoffMs = options.baseBackoffMs ?? 10;
  }

  async importResource(
    rawPayload: unknown,
    options: { idempotencyKey?: string; timeoutMs?: number; maxRetries?: number } = {}
  ): Promise<{ record: ImportedFhirRecord; replayed: boolean }> {
    const parsed = fhirResourceSchema.safeParse(rawPayload);
    if (!parsed.success) {
      throw new ApiError(
        400,
        "FHIR_VALIDATION_ERROR",
        "Payload is not a valid supported FHIR resource.",
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        }))
      );
    }

    const resource = parsed.data;
    if (options.idempotencyKey) {
      const existing = this.importedByKey.get(options.idempotencyKey);
      if (existing) {
        return { record: existing, replayed: true };
      }
    }

    const timeoutMs = options.timeoutMs ?? 2000;
    const maxRetries = options.maxRetries ?? 2;

    for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
      try {
        const result = await Promise.race([
          this.transport(resource, { timeoutMs }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("FHIR_TIMEOUT")), timeoutMs)
          ),
        ]);

        const record: ImportedFhirRecord = {
          remoteId: result.remoteId,
          resourceType: resource.resourceType,
          resourceId: resource.id,
          attempts: attempt,
          importedAt: new Date().toISOString(),
        };

        this.resources.set(`${resource.resourceType}/${resource.id}`, resource);
        if (options.idempotencyKey) {
          this.importedByKey.set(options.idempotencyKey, record);
        }
        return { record, replayed: false };
      } catch {
        if (attempt === maxRetries + 1) {
          break;
        }
        await wait(Math.min(this.baseBackoffMs * 2 ** (attempt - 1), 250));
      }
    }

    throw badGateway(
      "FHIR_EXCHANGE_ERROR",
      "FHIR exchange endpoint failed to accept the resource."
    );
  }

  getResource(resourceType: string, id: string): FhirResource | undefined {
    return this.resources.get(`${resourceType}/${id}`);
  }
}
