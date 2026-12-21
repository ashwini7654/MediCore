import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { forbidden, unauthorized } from "./errors.js";
import type { TokenService } from "../security/tokens.js";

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
  tenantId: string;
  patientId?: string;
}

const actorHeadersSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  role: z.enum(ROLES),
  department: z.string().trim().min(1).max(64).default("General"),
  tenantId: z.string().trim().min(1).max(64).default("tenant-default"),
  patientId: z.string().trim().min(1).max(64).optional(),
});

export interface AuthMiddlewareOptions {
  tokens?: TokenService;
  allowLegacyHeaders?: boolean;
}

export function createRequireActor(options: AuthMiddlewareOptions = {}) {
  const allowLegacy = options.allowLegacyHeaders ?? true;

  return (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.header("authorization");

    if (authHeader) {
      if (!authHeader.startsWith("Bearer ") || !options.tokens) {
        next(unauthorized("Invalid authorization header."));
        return;
      }

      const rawToken = authHeader.slice("Bearer ".length).trim();
      const verified = options.tokens.verifyAccessToken(rawToken);
      if (!verified) {
        next(unauthorized("Access token is invalid, expired, or revoked."));
        return;
      }

      const actor: ActorContext = {
        userId: verified.sub,
        role: verified.role,
        department: verified.dept,
        tenantId: verified.tenantId,
        ...(verified.patientId ? { patientId: verified.patientId } : {}),
      };
      if (actor.role === "patient" && !actor.patientId) {
        actor.patientId = actor.userId;
      }

      res.locals.actor = actor;
      res.locals.accessJti = verified.jti;
      res.locals.accessExp = verified.exp;
      next();
      return;
    }

    if (!allowLegacy) {
      next(unauthorized("Bearer access token is required."));
      return;
    }

    const rawRole = req.header("x-actor-role");
    const rawUserId = req.header("x-actor-id");

    if (!rawRole || !rawUserId) {
      next(unauthorized("Missing required authentication credentials."));
      return;
    }

    const parsed = actorHeadersSchema.safeParse({
      userId: rawUserId,
      role: rawRole,
      department: req.header("x-actor-department") ?? "General",
      tenantId: req.header("x-actor-tenant-id") ?? "tenant-default",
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
  };
}

// Default middleware for standalone route usage
export const requireActor = createRequireActor({ allowLegacyHeaders: true });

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
