import crypto from "node:crypto";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import type { ActorContext } from "../core/auth.js";
import { badGateway, badRequest, conflict, notFound } from "../core/errors.js";

export const notificationInputSchema = z.object({
  channel: z.enum(["email", "sms"]),
  recipient: z.string().trim().min(5).max(120),
  template: z.enum(["appointment_reminder", "appointment_cancelled", "lab_ready"]),
  referenceId: z.string().trim().min(2).max(64),
  message: z.string().trim().min(5).max(280),
  idempotencyKey: z.string().trim().min(4).max(128),
});

export type NotificationInput = z.infer<typeof notificationInputSchema>;

export interface NotificationRecord {
  id: string;
  channel: "email" | "sms";
  recipientMasked: string;
  template: NotificationInput["template"];
  referenceId: string;
  status: "sent" | "failed" | "cancelled";
  attempts: number;
  errorCode?: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export type NotificationTransport = (
  input: NotificationInput
) => Promise<{ providerMessageId: string }>;

function maskRecipient(channel: "email" | "sms", recipient: string): string {
  if (channel === "email") {
    const [local, domain] = recipient.split("@");
    return domain ? `${local.slice(0, 2)}***@${domain}` : "***";
  }
  return `***${recipient.slice(-4)}`;
}

function wait(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class SandboxNotificationService {
  private readonly records = new Map<string, NotificationRecord>();
  private readonly idByKey = new Map<string, string>();
  private readonly transport: NotificationTransport;
  private readonly baseBackoffMs: number;
  private readonly maxRetries: number;

  constructor(
    options: {
      transport?: NotificationTransport;
      baseBackoffMs?: number;
      maxRetries?: number;
    } = {}
  ) {
    this.transport =
      options.transport ??
      (async () => ({
        providerMessageId: `SBX-${crypto.randomUUID().slice(0, 8)}`,
      }));
    this.baseBackoffMs = options.baseBackoffMs ?? 10;
    this.maxRetries = options.maxRetries ?? 2;
  }

  async send(
    actor: ActorContext,
    requestId: string,
    audit: AuditLog,
    rawInput: NotificationInput
  ): Promise<{ record: NotificationRecord; replayed: boolean }> {
    if (rawInput.channel === "email" && !rawInput.recipient.includes("@")) {
      throw badRequest("Email notifications require a valid email recipient.");
    }
    if (
      rawInput.channel === "sms" &&
      !/^\+?[0-9\-\s()]{7,20}$/.test(rawInput.recipient)
    ) {
      throw badRequest("SMS notifications require a valid phone recipient.");
    }

    const existingId = this.idByKey.get(rawInput.idempotencyKey);
    if (existingId) {
      return {
        record: this.records.get(existingId)!,
        replayed: true,
      };
    }

    const id = `NTF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    let attempts = 0;

    for (let i = 0; i <= this.maxRetries; i += 1) {
      attempts = i + 1;
      try {
        await this.transport(rawInput);
        const record: NotificationRecord = {
          id,
          channel: rawInput.channel,
          recipientMasked: maskRecipient(rawInput.channel, rawInput.recipient),
          template: rawInput.template,
          referenceId: rawInput.referenceId,
          status: "sent",
          attempts,
          idempotencyKey: rawInput.idempotencyKey,
          createdAt: now,
          updatedAt: now,
        };
        this.records.set(id, record);
        this.idByKey.set(rawInput.idempotencyKey, id);

        audit.record({
          requestId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "SEND_NOTIFICATION",
          resourceType: "notification",
          resourceId: id,
          outcome: "allowed",
        });

        return { record, replayed: false };
      } catch {
        if (i < this.maxRetries) {
          await wait(Math.min(this.baseBackoffMs * 2 ** i, 200));
        }
      }
    }

    const failedRecord: NotificationRecord = {
      id,
      channel: rawInput.channel,
      recipientMasked: maskRecipient(rawInput.channel, rawInput.recipient),
      template: rawInput.template,
      referenceId: rawInput.referenceId,
      status: "failed",
      attempts,
      errorCode: "DELIVERY_FAILED",
      idempotencyKey: rawInput.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(id, failedRecord);
    this.idByKey.set(rawInput.idempotencyKey, id);

    audit.record({
      requestId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: "SEND_NOTIFICATION",
      resourceType: "notification",
      resourceId: id,
      outcome: "denied",
      reason: "delivery_failed",
    });

    throw badGateway(
      "NOTIFICATION_DELIVERY_ERROR",
      "Sandbox notification could not be delivered after retries."
    );
  }

  cancel(
    actor: ActorContext,
    requestId: string,
    audit: AuditLog,
    notificationId: string
  ): NotificationRecord {
    const record = this.records.get(notificationId);
    if (!record) {
      throw notFound("Notification record not found.");
    }
    if (record.status === "cancelled") {
      throw conflict("Notification is already cancelled.");
    }

    record.status = "cancelled";
    record.updatedAt = new Date().toISOString();

    audit.record({
      requestId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: "CANCEL_NOTIFICATION",
      resourceType: "notification",
      resourceId: record.id,
      outcome: "allowed",
    });

    return record;
  }

  list(): NotificationRecord[] {
    return [...this.records.values()];
  }
}
