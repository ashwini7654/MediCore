import crypto from "node:crypto";
import type { Role } from "../core/auth.js";

export interface AuthUserRecord {
  id: string;
  email: string;
  name: string;
  role: Role;
  department: string;
  phone?: string;
  tenantId: string;
  patientId?: string;
  passwordHash: string;
}

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  dept: string;
  tenantId: string;
  patientId?: string;
  jti: string;
  iat: number;
  exp: number;
}

interface StoredRefreshToken {
  hash: string;
  userId: string;
  familyId: string;
  status: "active" | "rotated" | "revoked";
  expiresAtMs: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) {
    return false;
  }
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) {
    return false;
  }
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, "hex");
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}

function signHs256(signingInput: string, secret: string): string {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(signingInput)
    .digest();
  return base64UrlEncode(digest);
}

function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export interface TokenServiceOptions {
  accessSecret: string;
  refreshSecret: string;
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
}

/**
 * Issues HS256 JWT access tokens, rotates opaque refresh tokens with replay
 * family revocation, and maintains an access-token JTI revocation denylist.
 * Production deployments back these stores with Redis/PostgreSQL.
 */
export class TokenService {
  private readonly options: TokenServiceOptions;
  private readonly revokedAccessJtis = new Map<string, number>();
  private readonly refreshTokens = new Map<string, StoredRefreshToken>();
  private readonly usersByEmail = new Map<string, AuthUserRecord>();
  private readonly usersById = new Map<string, AuthUserRecord>();

  constructor(options: TokenServiceOptions) {
    this.options = options;
    this.seedSyntheticUsers();
  }

  private seedSyntheticUsers() {
    const defaultSyntheticPassword = hashPassword("MediCore-Synth-2026!");
    const seed: AuthUserRecord[] = [
      {
        id: "PAT-1001",
        email: "aarav.nair@medicore.local",
        name: "Aarav Nair",
        role: "patient",
        department: "Outpatient",
        tenantId: "tenant-default",
        patientId: "PAT-1001",
        passwordHash: defaultSyntheticPassword,
      },
      {
        id: "DOC-3001",
        email: "elena.carter@medicore.local",
        name: "Dr. Elena Carter",
        role: "doctor",
        department: "Cardiology",
        tenantId: "tenant-default",
        passwordHash: defaultSyntheticPassword,
      },
      {
        id: "NUR-4001",
        email: "samira.khan@medicore.local",
        name: "Samira Khan",
        role: "nurse",
        department: "Cardiology",
        tenantId: "tenant-default",
        passwordHash: defaultSyntheticPassword,
      },
      {
        id: "LAB-5001",
        email: "david.okafor@medicore.local",
        name: "David Okafor",
        role: "lab_technician",
        department: "Clinical Laboratory",
        tenantId: "tenant-default",
        passwordHash: defaultSyntheticPassword,
      },
      {
        id: "BIL-6001",
        email: "hannah.brooks@medicore.local",
        name: "Hannah Brooks",
        role: "billing_officer",
        department: "Revenue Operations",
        tenantId: "tenant-default",
        passwordHash: defaultSyntheticPassword,
      },
      {
        id: "STF-2001",
        email: "priya.menon@medicore.local",
        name: "Priya Menon",
        role: "receptionist",
        department: "Front Desk",
        tenantId: "tenant-default",
        passwordHash: defaultSyntheticPassword,
      },
      {
        id: "ADM-7001",
        email: "rohan.kulkarni@medicore.local",
        name: "Rohan Kulkarni",
        role: "admin",
        department: "Hospital Operations",
        tenantId: "tenant-default",
        passwordHash: defaultSyntheticPassword,
      },
    ];

    for (const user of seed) {
      this.usersByEmail.set(user.email.toLowerCase(), user);
      this.usersById.set(user.id, user);
    }
  }

  authenticateUser(email: string, password: string): AuthUserRecord | null {
    const user = this.usersByEmail.get(email.trim().toLowerCase());
    if (!user) {
      return null;
    }
    if (!verifyPassword(password, user.passwordHash)) {
      return null;
    }
    return user;
  }

  getUserById(userId: string): AuthUserRecord | undefined {
    return this.usersById.get(userId);
  }

  getUserByEmail(email: string): AuthUserRecord | undefined {
    return this.usersByEmail.get(email.trim().toLowerCase());
  }

  registerUser(input: {
    email: string;
    name: string;
    password: string;
    role?: Role;
    department?: string;
    phone?: string;
    tenantId?: string;
    patientId?: string;
  }): AuthUserRecord | null {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (this.usersByEmail.has(normalizedEmail)) {
      return null;
    }

    const role: Role = input.role ?? "patient";
    const idPrefix = role === "patient" ? "PAT" : role === "doctor" ? "DOC" : "USR";
    const id = `${idPrefix}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const record: AuthUserRecord = {
      id,
      email: normalizedEmail,
      name: input.name.trim(),
      role,
      department: input.department?.trim() || (role === "patient" ? "Outpatient" : "General"),
      phone: input.phone?.trim() || undefined,
      tenantId: input.tenantId ?? "tenant-default",
      patientId: role === "patient" ? (input.patientId ?? id) : undefined,
      passwordHash: hashPassword(input.password),
    };

    this.usersByEmail.set(normalizedEmail, record);
    this.usersById.set(record.id, record);
    return record;
  }

  updateUserProfile(
    userId: string,
    updates: { name?: string; phone?: string }
  ): AuthUserRecord | null {
    const user = this.usersById.get(userId);
    if (!user) {
      return null;
    }
    if (updates.name !== undefined && updates.name.trim().length >= 2) {
      user.name = updates.name.trim();
    }
    if (updates.phone !== undefined) {
      user.phone = updates.phone.trim();
    }
    return user;
  }

  issueTokenPair(
    user: AuthUserRecord,
    familyId: string = crypto.randomUUID(),
    nowMs: number = Date.now()
  ) {
    const iat = Math.floor(nowMs / 1000);
    const exp = iat + this.options.accessTtlSeconds;
    const jti = crypto.randomUUID();

    const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const payloadObj: AccessTokenPayload = {
      sub: user.id,
      role: user.role,
      dept: user.department,
      tenantId: user.tenantId,
      ...(user.patientId ? { patientId: user.patientId } : {}),
      jti,
      iat,
      exp,
    };
    const body = base64UrlEncode(JSON.stringify(payloadObj));
    const sig = signHs256(`${header}.${body}`, this.options.accessSecret);
    const accessToken = `${header}.${body}.${sig}`;

    const rawRefresh = crypto
      .createHmac("sha256", this.options.refreshSecret)
      .update(crypto.randomBytes(32))
      .digest("base64url");
    const refreshHash = hashOpaqueToken(rawRefresh);

    this.refreshTokens.set(refreshHash, {
      hash: refreshHash,
      userId: user.id,
      familyId,
      status: "active",
      expiresAtMs: nowMs + this.options.refreshTtlSeconds * 1000,
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresIn: this.options.accessTtlSeconds,
      jti,
      exp,
    };
  }

  verifyAccessToken(
    token: string,
    nowMs: number = Date.now()
  ): AccessTokenPayload | null {
    const parts = token.split(".");
    if (parts.length !== 3) {
      return null;
    }

    const [header, body, providedSig] = parts;
    const expectedSig = signHs256(`${header}.${body}`, this.options.accessSecret);
    const providedBuf = Buffer.from(providedSig);
    const expectedBuf = Buffer.from(expectedSig);

    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return null;
    }

    try {
      const payload = JSON.parse(
        base64UrlDecode(body).toString("utf-8")
      ) as AccessTokenPayload;
      const nowSec = Math.floor(nowMs / 1000);
      if (
        !payload.sub ||
        !payload.jti ||
        !payload.role ||
        typeof payload.exp !== "number" ||
        payload.exp <= nowSec
      ) {
        return null;
      }

      if (this.revokedAccessJtis.has(payload.jti)) {
        return null;
      }

      return payload;
    } catch {
      return null;
    }
  }

  revokeAccessToken(jti: string, expSec: number) {
    this.revokedAccessJtis.set(jti, expSec);
  }

  revokeFamily(familyId: string) {
    for (const record of this.refreshTokens.values()) {
      if (record.familyId === familyId) {
        record.status = "revoked";
      }
    }
  }

  rotateRefreshToken(rawRefreshToken: string, nowMs: number = Date.now()) {
    const hash = hashOpaqueToken(rawRefreshToken);
    const stored = this.refreshTokens.get(hash);

    if (!stored) {
      return null;
    }

    // Replay of an already-rotated token revokes the entire token family
    if (stored.status === "rotated") {
      this.revokeFamily(stored.familyId);
      return null;
    }

    if (stored.status !== "active" || stored.expiresAtMs <= nowMs) {
      return null;
    }

    const user = this.usersById.get(stored.userId);
    if (!user) {
      return null;
    }

    stored.status = "rotated";
    return {
      user,
      tokens: this.issueTokenPair(user, stored.familyId, nowMs),
    };
  }

  revokeRefreshToken(rawRefreshToken: string): boolean {
    const hash = hashOpaqueToken(rawRefreshToken);
    const stored = this.refreshTokens.get(hash);
    if (!stored) {
      return false;
    }
    this.revokeFamily(stored.familyId);
    return true;
  }
}
