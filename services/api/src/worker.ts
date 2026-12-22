import fs from "node:fs";
import { Worker, type Job } from "bullmq";
import { loadEnv } from "./config/env.js";
import { AuditLog } from "./core/audit.js";
import type { Role } from "./core/auth.js";
import { createPostgresHandle, type PostgresHandle } from "./db/client.js";
import { PgVectorRetrievalStore } from "./db/pgvector-store.js";
import { createRedisHandle, type RedisHandle } from "./db/redis.js";
import { DeterministicEmbedder } from "./db/retrieval/embedder.js";
import { SandboxNotificationService } from "./interop/notifications.js";
import {
  QUEUE_NAMES,
  knowledgeReindexJobSchema,
  notificationJobSchema,
  type KnowledgeReindexJobData,
  type NotificationJobData,
} from "./jobs/queues.js";

const heartbeatFile = "/tmp/medicore-worker.heartbeat";

function writeHeartbeat() {
  try {
    fs.writeFileSync(heartbeatFile, new Date().toISOString(), "utf-8");
  } catch {
    // Non-fatal in read-only environments without /tmp mount
  }
}

export async function processNotificationJob(
  rawData: unknown,
  notifications: SandboxNotificationService,
  audit: AuditLog
) {
  const data: NotificationJobData = notificationJobSchema.parse(rawData);
  return notifications.send(
    {
      userId: data.actorId,
      role: data.actorRole as Role,
      department: "Operations",
      tenantId: "tenant-default",
    },
    data.requestId,
    audit,
    {
      channel: data.channel,
      recipient: data.recipient,
      template: data.template,
      referenceId: data.referenceId,
      message: data.message,
      idempotencyKey: data.idempotencyKey,
    }
  );
}

export async function processReindexJob(
  rawData: unknown,
  vectorStore?: PgVectorRetrievalStore
) {
  const data: KnowledgeReindexJobData = knowledgeReindexJobSchema.parse(rawData);
  if (!vectorStore) {
    return { status: "skipped_no_postgres", sourceId: data.sourceId };
  }
  return vectorStore.ingestOrReindex({
    tenantId: data.tenantId,
    sourceType: data.sourceType,
    sourceId: data.sourceId,
    title: data.title,
    content: data.content,
    accessScope: data.accessScope,
    allowedRoles: data.allowedRoles,
    retentionUntil: data.retentionUntil,
    consentStatus: data.consentStatus,
  });
}

async function startWorker() {
  const env = loadEnv();
  const intervalMs = Number(process.env.WORKER_HEARTBEAT_MS ?? 10_000);
  const audit = new AuditLog();
  const notifications = new SandboxNotificationService();

  const postgres: PostgresHandle | undefined = env.DATABASE_URL
    ? createPostgresHandle(env.DATABASE_URL)
    : undefined;
  const redis: RedisHandle | undefined = env.REDIS_URL
    ? createRedisHandle(env.REDIS_URL)
    : undefined;
  const vectorStore = postgres
    ? new PgVectorRetrievalStore(postgres.pool, new DeterministicEmbedder())
    : undefined;

  const workers: Worker[] = [];

  if (redis) {
    const notificationWorker = new Worker(
      QUEUE_NAMES.notifications,
      async (job: Job) => processNotificationJob(job.data, notifications, audit),
      { connection: redis.client.duplicate({ maxRetriesPerRequest: null }), concurrency: 4 }
    );
    const reindexWorker = new Worker(
      QUEUE_NAMES.knowledgeReindex,
      async (job: Job) => processReindexJob(job.data, vectorStore),
      { connection: redis.client.duplicate({ maxRetriesPerRequest: null }), concurrency: 2 }
    );

    for (const worker of [notificationWorker, reindexWorker]) {
      worker.on("completed", (job) => {
        console.log(
          JSON.stringify({
            level: "info",
            service: "medicore-worker",
            event: "job_completed",
            queue: worker.name,
            jobId: job.id,
          })
        );
      });
      worker.on("failed", (job, err) => {
        console.error(
          JSON.stringify({
            level: "error",
            service: "medicore-worker",
            event: "job_failed",
            queue: worker.name,
            jobId: job?.id,
            attemptsMade: job?.attemptsMade,
            error: err.message,
          })
        );
      });
      workers.push(worker);
    }
  }

  let shuttingDown = false;
  writeHeartbeat();
  console.log(
    JSON.stringify({
      level: "info",
      service: "medicore-worker",
      message: "Worker started",
      environment: env.NODE_ENV,
      queuesActive: workers.map((w) => w.name),
      postgresConfigured: Boolean(postgres),
      redisConfigured: Boolean(redis),
    })
  );

  const timer = setInterval(() => {
    if (!shuttingDown) {
      writeHeartbeat();
    }
  }, intervalMs);

  async function shutdown(signal: string) {
    shuttingDown = true;
    clearInterval(timer);
    console.log(
      JSON.stringify({
        level: "info",
        service: "medicore-worker",
        message: "Worker shutting down",
        signal,
      })
    );
    await Promise.allSettled([
      ...workers.map((w) => w.close()),
      redis?.close() ?? Promise.resolve(),
      postgres?.close() ?? Promise.resolve(),
    ]);
    process.exit(0);
  }

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  (process.argv[1].endsWith("worker.js") || process.argv[1].endsWith("worker.ts"));

if (isEntrypoint) {
  startWorker().catch((err) => {
    console.error(
      JSON.stringify({
        level: "error",
        service: "medicore-worker",
        message: "Worker failed to start",
        error: err instanceof Error ? err.message : "unknown_error",
      })
    );
    process.exit(1);
  });
}
