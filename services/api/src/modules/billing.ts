import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { conflict, notFound } from "../core/errors.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import type { HospitalStore, InvoiceStatus } from "../core/store.js";
import { validateBody } from "../core/validate.js";

const createInvoiceSchema = z.object({
  patientId: z.string().trim().min(2).max(64),
  serviceCategory: z.string().trim().min(2).max(120),
  amountUsd: z.number().positive().max(1_000_000),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const updateInvoiceStatusSchema = z.object({
  status: z.enum(["draft", "issued", "paid", "overdue"]),
});

const INVOICE_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  draft: ["issued"],
  issued: ["paid", "overdue"],
  overdue: ["paid"],
  paid: [],
};

export function createBillingRouter(store: HospitalStore, audit: AuditLog) {
  const router = Router();

  router.get(
    "/invoices",
    requireRoles("patient", "billing_officer", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const pagination = parsePagination(req);

      const visible =
        actor.role === "patient"
          ? store.invoices.filter((inv) => inv.patientId === actor.patientId)
          : store.invoices;

      sendList(res, visible, pagination);
    }
  );

  router.post(
    "/invoices",
    requireRoles("billing_officer", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const body = validateBody(createInvoiceSchema, req);
      const patient = store.patients.find((p) => p.id === body.patientId);

      if (!patient) {
        throw notFound("Patient record not found.");
      }

      const invoice = {
        id: store.nextId("INV"),
        patientId: body.patientId,
        serviceCategory: body.serviceCategory,
        amountUsd: Number(body.amountUsd.toFixed(2)),
        status: "issued" as const,
        dueDate: body.dueDate,
        createdAt: new Date().toISOString(),
      };

      store.invoices.push(invoice);

      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "CREATE_INVOICE",
        resourceType: "invoice",
        resourceId: invoice.id,
        outcome: "allowed",
      });

      sendData(res, 201, invoice);
    }
  );

  router.patch(
    "/invoices/:id/status",
    requireRoles("billing_officer", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const invoice = store.invoices.find((inv) => inv.id === req.params.id);

      if (!invoice) {
        throw notFound("Invoice not found.");
      }

      const body = validateBody(updateInvoiceStatusSchema, req);
      if (!INVOICE_TRANSITIONS[invoice.status].includes(body.status)) {
        throw conflict(
          `Cannot transition invoice from ${invoice.status} to ${body.status}.`
        );
      }

      invoice.status = body.status;

      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "UPDATE_INVOICE_STATUS",
        resourceType: "invoice",
        resourceId: invoice.id,
        outcome: "allowed",
      });

      sendData(res, 200, invoice);
    }
  );

  return router;
}
