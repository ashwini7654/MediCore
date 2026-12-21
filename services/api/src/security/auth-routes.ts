import type { RequestHandler } from "express";
import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor } from "../core/auth.js";
import { unauthorized } from "../core/errors.js";
import { getRequestId, sendData } from "../core/http.js";
import { validateBody } from "../core/validate.js";
import type { TokenService } from "./tokens.js";

const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(8).max(128),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(16).max(256),
});

const logoutSchema = z.object({
  refreshToken: z.string().min(16).max(256).optional(),
});

export function createAuthRouter(
  tokens: TokenService,
  audit: AuditLog,
  requireActor: RequestHandler
) {
  const router = Router();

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
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        department: user.department,
        tenantId: user.tenantId,
      },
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
    sendData(res, 200, {
      userId: actor.userId,
      role: actor.role,
      department: actor.department,
      patientId: actor.patientId,
    });
  });

  return router;
}
