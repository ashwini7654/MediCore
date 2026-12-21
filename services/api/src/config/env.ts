import "dotenv/config";
import { z } from "zod";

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
  AI_ENABLED: booleanFromEnv.default(false),
  AI_PROVIDER: z.enum(["mock", "openai_compatible"]).default("mock"),
  AI_API_BASE_URL: z.string().default(""),
  AI_API_KEY: z.string().default(""),
  AI_MODEL: z.string().default("medicore-mock-v1"),
  AI_TIMEOUT_MS: z.coerce.number().int().min(50).max(60000).default(20000),
  AI_MAX_TOKENS: z.coerce.number().int().min(32).max(4096).default(512),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
});

export type ApiEnv = z.infer<typeof envSchema>;

export function loadEnv(overrides: NodeJS.ProcessEnv = process.env): ApiEnv {
  return envSchema.parse(overrides);
}
