import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { forbidden, unauthorized } from "./errors.js";

export const ROLES = [
  "patient",
  "receptionist",
  "doctor",
  "nurse",
  "lab_technician",
  "billing_officer",
  "admin",
] as const;

export type Role = (typeof ROLES)[number];

export interface ActorContext {
  userId: string;
  role: Role;
  department: string;
  patientId?: string;
}

const actorHeadersSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  role: z.enum(ROLES),
  department: z.string().trim().min(1).max(64).default("General"),
  patientId: z.string().trim().min(1).max(64).optional(),
});

/**
 * Extracts validated caller identity from request headers.
 * JWT verification and session revocation plug directly into this boundary.
 */
export function requireActor(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const rawRole = req.header("x-actor-role");
  const rawUserId = req.header("x-actor-id");

  if (!rawRole || !rawUserId) {
    next(unauthorized("Missing required authentication headers."));
    return;
  }

  const parsed = actorHeadersSchema.safeParse({
    userId: rawUserId,
    role: rawRole,
    department: req.header("x-actor-department") ?? "General",
    patientId: req.header("x-actor-patient-id") || undefined,
  });

  if (!parsed.success) {
    next(unauthorized("Invalid authentication context."));
    return;
  }

  const actor: ActorContext = parsed.data;
  if (actor.role === "patient" && !actor.patientId) {
    actor.patientId = actor.userId;
  }

  res.locals.actor = actor;
  next();
}

export function getActor(res: Response): ActorContext {
  const actor = res.locals.actor as ActorContext | undefined;
  if (!actor) {
    throw unauthorized();
  }
  return actor;
}

export function requireRoles(...allowed: Role[]) {
  const allowSet = new Set<Role>(allowed);
  return (_req: Request, res: Response, next: NextFunction) => {
    const actor = res.locals.actor as ActorContext | undefined;
    if (!actor) {
      next(unauthorized());
      return;
    }
    if (!allowSet.has(actor.role)) {
      next(forbidden("Role is not authorized for this resource."));
      return;
    }
    next();
  };
}
