import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import { z } from "zod";

export const QUEUE_NAMES = {
  notifications: "medicore-notifications",
  knowledgeReindex: "medicore-knowledge-reindex",
} as const;

export const notificationJobSchema = z.object({
  idempotencyKey: z.string().trim().min(4).max(128),
  channel: z.enum(["email", "sms"]),
  recipient: z.string().trim().min(5).max(120),
  template: z.enum(["appointment_reminder", "appointment_cancelled", "lab_ready"]),
  referenceId: z.string().trim().min(2).max(64),
  message: z.string().trim().min(5).max(280),
  actorId: z.string().trim().min(1).max(64),
  actorRole: z.string().trim().min(1).max(64),
  requestId: z.string().trim().min(1).max(128),
});

export type NotificationJobData = z.infer<typeof notificationJobSchema>;

export const knowledgeReindexJobSchema = z.object({
  idempotencyKey: z.string().trim().min(4).max(128),
  tenantId: z.string().trim().min(2).max(64),
  sourceType: z.enum([
    "encounter",
    "lab_result",
    "prescription",
    "policy",
    "appointment",
  ]),
  sourceId: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(20_000),
  accessScope: z.enum([
    "patient_self",
    "clinical_care",
    "laboratory",
    "billing",
    "operations",
  ]),
  allowedRoles: z
    .array(
      z.enum([
        "patient",
        "receptionist",
        "doctor",
        "nurse",
        "lab_technician",
        "billing_officer",
        "admin",
      ])
    )
    .min(1),
  retentionUntil: z.string().datetime(),
  consentStatus: z.enum(["granted", "restricted", "revoked"]).default("granted"),
});

export type KnowledgeReindexJobData = z.infer<typeof knowledgeReindexJobSchema>;

export const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: "exponential" as const,
    delay: 1_000,
  },
  removeOnComplete: {
    count: 500,
    age: 86_400,
  },
  removeOnFail: false,
};

export interface MedicoreQueues {
  notifications: Queue<NotificationJobData>;
  knowledgeReindex: Queue<KnowledgeReindexJobData>;
  enqueueNotification: (data: NotificationJobData) => Promise<string>;
  enqueueReindex: (data: KnowledgeReindexJobData) => Promise<string>;
  close: () => Promise<void>;
}

export function createMedicoreQueues(connection: Redis): MedicoreQueues {
  const notifications = new Queue<NotificationJobData>(
    QUEUE_NAMES.notifications,
    { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS }
  );
  const knowledgeReindex = new Queue<KnowledgeReindexJobData>(
    QUEUE_NAMES.knowledgeReindex,
    { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS }
  );

  return {
    notifications,
    knowledgeReindex,
    async enqueueNotification(data) {
      const parsed = notificationJobSchema.parse(data);
      const job = await notifications.add("send", parsed, {
        jobId: parsed.idempotencyKey,
      });
      return job.id ?? parsed.idempotencyKey;
    },
    async enqueueReindex(data) {
      const parsed = knowledgeReindexJobSchema.parse(data);
      const job = await knowledgeReindex.add("reindex", parsed, {
        jobId: parsed.idempotencyKey,
      });
      return job.id ?? parsed.idempotencyKey;
    },
    async close() {
      await Promise.allSettled([
        notifications.close(),
        knowledgeReindex.close(),
      ]);
    },
  };
}
