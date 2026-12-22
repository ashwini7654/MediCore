import type { RequestHandler, Response } from "express";
import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, ROLES } from "../core/auth.js";
import { conflict, notFound, unauthorized } from "../core/errors.js";
import { getRequestId, sendData } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";
import { validateBody } from "../core/validate.js";
import type { AuthUserRecord, TokenService } from "./tokens.js";

const AUTH_COOKIE_NAME = "medicore_session";

const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(8).max(128),
});

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(120),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128),
  role: z.enum(ROLES).optional().default("patient"),
  department: z.string().trim().min(2).max(64).optional(),
  phone: z.string().trim().min(7).max(24).optional(),
});

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(7).max(24).optional(),
  })
  .refine((val) => Object.keys(val).length > 0, {
    message: "Provide at least one profile field to update.",
  });

const refreshSchema = z.object({
  refreshToken: z.string().min(16).max(256),
});

const logoutSchema = z.object({
  refreshToken: z.string().min(16).max(256).optional(),
});

function toPublicUser(user: AuthUserRecord) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
    phone: user.phone ?? null,
    tenantId: user.tenantId,
    patientId: user.patientId ?? null,
  };
}

function setSessionCookie(res: Response, token: string, maxAgeSeconds: number) {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds * 1000,
  });
}

function clearSessionCookie(res: Response) {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
}

export function createAuthRouter(
  tokens: TokenService,
  audit: AuditLog,
  requireActor: RequestHandler,
  store?: HospitalStore
) {
  const router = Router();

  router.post("/register", (req, res) => {
    const body = validateBody(registerSchema, req);
    const created = tokens.registerUser({
      email: body.email,
      name: body.name,
      password: body.password,
      role: body.role,
      department: body.department,
      phone: body.phone,
    });

    if (!created) {
      throw conflict("An account with this email already exists.");
    }

    // Ensure patient accounts immediately have a backing patient & consent record
    if (store && created.role === "patient") {
      const now = new Date().toISOString();
      const mrnSuffix = created.id.replace(/[^0-9A-Z]/g, "").slice(-5);
      store.patients.push({
        id: created.id,
        mrn: `MRN-${mrnSuffix}`,
        fullName: created.name,
        dateOfBirth: "1995-01-01",
        phone: created.phone ?? "+1-555-0190",
        primaryDoctorId: "DOC-3001",
        department: "Cardiology",
        consentStatus: "granted",
        createdAt: now,
      });
      store.consents.push({
        patientId: created.id,
        status: "granted",
        scope: ["clinical_care", "laboratory", "billing"],
        updatedBy: created.id,
        updatedAt: now,
      });
    }

    const pair = tokens.issueTokenPair(created);
    setSessionCookie(res, pair.accessToken, pair.expiresIn);

    audit.record({
      requestId: getRequestId(res),
      actorId: created.id,
      actorRole: created.role,
      action: "AUTH_REGISTER",
      resourceType: "user_account",
      resourceId: created.id,
      outcome: "allowed",
    });

    sendData(res, 201, {
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      expiresIn: pair.expiresIn,
      user: toPublicUser(created),
    });
  });

  router.post("/login", (req, res) => {
    const body = validateBody(loginSchema, req);
    const user = tokens.authenticateUser(body.email, body.password);

    if (!user) {
      audit.record({
        requestId: getRequestId(res),
        actorId: "anonymous",
        actorRole: "anonymous",
        action: "AUTH_LOGIN",
        resourceType: "session",
        resourceId: "unknown",
        outcome: "denied",
        reason: "invalid_credentials",
      });
      throw unauthorized("Invalid email or password.");
    }

    const pair = tokens.issueTokenPair(user);
    setSessionCookie(res, pair.accessToken, pair.expiresIn);

    audit.record({
      requestId: getRequestId(res),
      actorId: user.id,
      actorRole: user.role,
      action: "AUTH_LOGIN",
      resourceType: "session",
      resourceId: pair.jti,
      outcome: "allowed",
    });

    sendData(res, 200, {
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      expiresIn: pair.expiresIn,
      user: toPublicUser(user),
    });
  });

  router.post("/refresh", (req, res) => {
    const body = validateBody(refreshSchema, req);
    const rotated = tokens.rotateRefreshToken(body.refreshToken);

    if (!rotated) {
      audit.record({
        requestId: getRequestId(res),
        actorId: "anonymous",
        actorRole: "anonymous",
        action: "AUTH_REFRESH",
        resourceType: "session",
        resourceId: "revoked_or_invalid",
        outcome: "denied",
        reason: "invalid_refresh_token",
      });
      throw unauthorized("Refresh token is invalid or revoked.");
    }

    setSessionCookie(res, rotated.tokens.accessToken, rotated.tokens.expiresIn);

    audit.record({
      requestId: getRequestId(res),
      actorId: rotated.user.id,
      actorRole: rotated.user.role,
      action: "AUTH_REFRESH",
      resourceType: "session",
      resourceId: rotated.tokens.jti,
      outcome: "allowed",
    });

    sendData(res, 200, {
      accessToken: rotated.tokens.accessToken,
      refreshToken: rotated.tokens.refreshToken,
      expiresIn: rotated.tokens.expiresIn,
      user: toPublicUser(rotated.user),
    });
  });

  router.post("/logout", requireActor, (req, res) => {
    const actor = getActor(res);
    const body = validateBody(logoutSchema, req);
    const jti = res.locals.accessJti as string | undefined;
    const exp = res.locals.accessExp as number | undefined;

    if (jti && exp) {
      tokens.revokeAccessToken(jti, exp);
    }
    if (body.refreshToken) {
      tokens.revokeRefreshToken(body.refreshToken);
    }
    clearSessionCookie(res);

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "AUTH_LOGOUT",
      resourceType: "session",
      resourceId: jti ?? "legacy",
      outcome: "allowed",
    });

    sendData(res, 200, { revoked: true });
  });

  router.get("/me", requireActor, (_req, res) => {
    const actor = getActor(res);
    const user = tokens.getUserById(actor.userId);
    sendData(res, 200, {
      userId: actor.userId,
      name: user?.name ?? actor.userId,
      email: user?.email ?? null,
      phone: user?.phone ?? null,
      role: actor.role,
      department: actor.department,
      patientId: actor.patientId,
      tenantId: actor.tenantId,
    });
  });

  router.patch("/profile", requireActor, (req, res) => {
    const actor = getActor(res);
    const body = validateBody(updateProfileSchema, req);
    const updated = tokens.updateUserProfile(actor.userId, body);
    if (!updated) {
      throw notFound("User account not found.");
    }

    if (store && updated.patientId) {
      const patient = store.patients.find((p) => p.id === updated.patientId);
      if (patient) {
        if (body.name) patient.fullName = body.name;
        if (body.phone) patient.phone = body.phone;
      }
    }

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "UPDATE_PROFILE",
      resourceType: "user_account",
      resourceId: updated.id,
      outcome: "allowed",
    });

    sendData(res, 200, toPublicUser(updated));
  });

  return router;
}
