import crypto from "node:crypto";
import cors from "cors";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import helmet from "helmet";
import { loadEnv, type ApiEnv } from "./config/env.js";
import { AuditLog } from "./core/audit.js";
import { createRequireActor, requireRoles } from "./core/auth.js";
import { ApiError } from "./core/errors.js";
import { parsePagination, sendList } from "./core/http.js";
import { createSeedStore, type HospitalStore } from "./core/store.js";
import type { PostgresHandle } from "./db/client.js";
import type { RedisHandle } from "./db/redis.js";
import { FhirExchangeClient } from "./interop/fhir.js";
import { McpToolAdapter } from "./interop/mcp-tools.js";
import { SandboxNotificationService } from "./interop/notifications.js";
import { createInteropRouter } from "./interop/routes.js";
import { createAssistantRouter } from "./llm/routes.js";
import { LlmOrchestrator } from "./llm/service.js";
import type { LlmProvider } from "./llm/types.js";
import { createAppointmentsRouter } from "./modules/appointments.js";
import { createBillingRouter } from "./modules/billing.js";
import { createConsentsRouter } from "./modules/consents.js";
import {
  createDashboardRouter,
  createDepartmentsRouter,
} from "./modules/dashboard.js";
import { createEncountersRouter } from "./modules/encounters.js";
import { createLabsRouter } from "./modules/labs.js";
import { createPatientsRouter } from "./modules/patients.js";
import { createPrescriptionsRouter } from "./modules/prescriptions.js";
import { createSchedulesRouter } from "./modules/schedules.js";
import {
  ApprovalService,
  SlidingWindowRateLimiter,
} from "./security/ai-guardrails.js";
import { createAuthRouter } from "./security/auth-routes.js";
import { TokenService } from "./security/tokens.js";
import { CareWorkflowGraph } from "./workflows/agent-graph.js";
import { CareWorkflowEngine } from "./workflows/engine.js";
import { createWorkflowsRouter } from "./workflows/routes.js";

const REQUEST_ID_HEADER = "x-request-id";

function resolveRequestId(req: Request): string {
  const incoming = req.header(REQUEST_ID_HEADER);
  if (incoming && incoming.trim().length > 0 && incoming.length <= 128) {
    return incoming.trim();
  }
  return crypto.randomUUID();
}

export interface CreateAppOptions {
  store?: HospitalStore;
  audit?: AuditLog;
  tokens?: TokenService;
  approvals?: ApprovalService;
  fhirClient?: FhirExchangeClient;
  notifications?: SandboxNotificationService;
  llmProvider?: LlmProvider;
  llmBaseBackoffMs?: number;
  postgres?: PostgresHandle;
  redis?: RedisHandle;
}

export function createApp(
  env: ApiEnv = loadEnv(),
  options: CreateAppOptions = {}
) {
  const app = express();
  const store = options.store ?? createSeedStore();
  const audit = options.audit ?? new AuditLog();
  const tokens =
    options.tokens ??
    new TokenService({
      accessSecret: env.JWT_ACCESS_SECRET,
      refreshSecret: env.JWT_REFRESH_SECRET,
      accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
      refreshTtlSeconds: env.JWT_REFRESH_TTL_SECONDS,
    });
  const approvals = options.approvals ?? new ApprovalService();
  const workflowEngine = new CareWorkflowEngine(store, audit);
  const workflowGraph = new CareWorkflowGraph(store, audit, workflowEngine);
  const fhirClient = options.fhirClient ?? new FhirExchangeClient();
  const notifications = options.notifications ?? new SandboxNotificationService();
  const mcpAdapter = new McpToolAdapter(store, audit, notifications);
  const rateLimiter = new SlidingWindowRateLimiter(
    env.AI_RATE_LIMIT_MAX,
    env.AI_RATE_LIMIT_WINDOW_MS
  );
  const requireActor = createRequireActor({
    tokens,
    allowLegacyHeaders: env.ALLOW_LEGACY_ACTOR_HEADERS,
  });

  const orchestrator = new LlmOrchestrator({
    env,
    store,
    audit,
    provider: options.llmProvider,
    baseBackoffMs: options.llmBaseBackoffMs,
  });

  const allowedOrigins = env.CORS_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins.length > 0 ? allowedOrigins : false,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = resolveRequestId(req);
    res.locals.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("X-Correlation-Id", requestId);
    next();
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: "medicore-api",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/ready", async (_req: Request, res: Response) => {
    const checks: Record<string, string> = {
      process: "ok",
    };

    if (options.postgres) {
      checks.postgres = await options.postgres.checkReady();
    }
    if (options.redis) {
      checks.redis = await options.redis.checkReady();
    }

    const healthy = Object.values(checks).every((value) => value === "ok");
    res.status(healthy ? 200 : 503).json({
      status: healthy ? "ready" : "not_ready",
      service: "medicore-api",
      checks,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/v1/status", (_req: Request, res: Response) => {
    res.status(200).json({
      service: "medicore-api",
      version: "1.0.0",
      environment: env.NODE_ENV,
      requestId: res.locals.requestId,
    });
  });

  const api = express.Router();
  api.use("/auth", createAuthRouter(tokens, audit, requireActor, store));
  api.use("/departments", createDepartmentsRouter(store));
  api.use("/dashboard", requireActor, createDashboardRouter(store, audit));
  api.use("/patients", requireActor, createPatientsRouter(store, audit));
  api.use("/schedules", requireActor, createSchedulesRouter(store, audit));
  api.use("/appointments", requireActor, createAppointmentsRouter(store, audit));
  api.use("/encounters", requireActor, createEncountersRouter(store, audit));
  api.use("/prescriptions", requireActor, createPrescriptionsRouter(store, audit));
  api.use("/labs", requireActor, createLabsRouter(store, audit));
  api.use("/billing", requireActor, createBillingRouter(store, audit));
  api.use("/consents", requireActor, createConsentsRouter(store, audit));
  api.use(
    "/assistant",
    requireActor,
    createAssistantRouter(store, orchestrator, audit, rateLimiter, approvals)
  );
  api.use(
    "/workflows",
    requireActor,
    createWorkflowsRouter(workflowEngine, workflowGraph)
  );
  api.use(
    "/interop",
    requireActor,
    createInteropRouter(store, audit, fhirClient, notifications, mcpAdapter)
  );
  api.get(
    "/audit",
    requireActor,
    requireRoles("admin"),
    (req: Request, res: Response) => {
      const pagination = parsePagination(req);
      sendList(res, audit.list(), pagination);
    }
  );

  app.use("/api/v1", api);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "The requested resource was not found.",
        requestId: res.locals.requestId,
      },
    });
  });

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof ApiError) {
        res.status(err.statusCode).json({
          error: {
            code: err.code,
            message: err.message,
            ...(err.details !== undefined ? { details: err.details } : {}),
            requestId: res.locals.requestId,
          },
        });
        return;
      }

      const isMalformedJson =
        err instanceof SyntaxError &&
        typeof err === "object" &&
        err !== null &&
        "status" in err &&
        err.status === 400;

      if (isMalformedJson) {
        res.status(400).json({
          error: {
            code: "INVALID_JSON",
            message: "Request body contains invalid JSON.",
            requestId: res.locals.requestId,
          },
        });
        return;
      }

      res.status(500).json({
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected error occurred.",
          requestId: res.locals.requestId,
        },
      });
    }
  );

  return app;
}
