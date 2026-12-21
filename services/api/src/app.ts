import crypto from "node:crypto";
import cors from "cors";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import helmet from "helmet";
import { loadEnv, type ApiEnv } from "./config/env.js";

const REQUEST_ID_HEADER = "x-request-id";

function resolveRequestId(req: Request): string {
  const incoming = req.header(REQUEST_ID_HEADER);
  if (incoming && incoming.trim().length > 0 && incoming.length <= 128) {
    return incoming.trim();
  }
  return crypto.randomUUID();
}

export function createApp(env: ApiEnv = loadEnv()) {
  const app = express();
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
    next();
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: "medicore-api",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/ready", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ready",
      service: "medicore-api",
      checks: {
        process: "ok",
      },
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
