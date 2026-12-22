import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
// Load repo-root .env first (for npm workspaces), then local .env if present
dotenv.config({ path: path.resolve(currentDir, "../../../../.env") });
dotenv.config();

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((value) => {
    if (typeof value === "boolean") {
      return value;
    }
    return value.toLowerCase() === "true" || value === "1";
  });

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "staging", "production"])
    .default("development"),
  API_HOST: z.string().default("0.0.0.0"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  API_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default("local-dev-access-secret-change-me"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default("local-dev-refresh-secret-change-me"),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  JWT_REFRESH_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(300)
    .max(2592000)
    .default(604800),
  ALLOW_LEGACY_ACTOR_HEADERS: booleanFromEnv.default(true),
  STORE_DRIVER: z.enum(["memory", "postgres"]).default("memory"),
  DATABASE_URL: z.string().default(""),
  REDIS_URL: z.string().default(""),
  AI_ENABLED: booleanFromEnv.default(false),
  AI_PROVIDER: z.enum(["mock", "openai_compatible"]).default("mock"),
  AI_API_BASE_URL: z.string().default(""),
  AI_API_KEY: z.string().default(""),
  AI_MODEL: z.string().default("medicore-mock-v1"),
  AI_TIMEOUT_MS: z.coerce.number().int().min(50).max(60000).default(20000),
  AI_MAX_TOKENS: z.coerce.number().int().min(32).max(4096).default(512),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  AI_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(20),
  AI_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),
});

export type ApiEnv = z.infer<typeof envSchema>;

export function loadEnv(overrides: NodeJS.ProcessEnv = process.env): ApiEnv {
  const parsed = envSchema.parse(overrides);
  if (
    (parsed.NODE_ENV === "production" || parsed.NODE_ENV === "staging") &&
    overrides.ALLOW_LEGACY_ACTOR_HEADERS === undefined
  ) {
    return {
      ...parsed,
      ALLOW_LEGACY_ACTOR_HEADERS: false,
    };
  }
  return parsed;
}
