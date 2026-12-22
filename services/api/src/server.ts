import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { createPostgresHandle, type PostgresHandle } from "./db/client.js";
import { createRedisHandle, type RedisHandle } from "./db/redis.js";

const env = loadEnv();
const postgres: PostgresHandle | undefined = env.DATABASE_URL
  ? createPostgresHandle(env.DATABASE_URL)
  : undefined;
const redis: RedisHandle | undefined = env.REDIS_URL
  ? createRedisHandle(env.REDIS_URL)
  : undefined;

async function bootstrap() {
  if (postgres && env.STORE_DRIVER === "postgres") {
    const applied = await postgres.runMigrations();
    console.log(
      JSON.stringify({
        level: "info",
        service: "medicore-api",
        message: "Database migrations checked",
        applied,
      })
    );
  }

  const app = createApp(env, { postgres, redis });

  const server = app.listen(env.API_PORT, env.API_HOST, () => {
    console.log(
      JSON.stringify({
        level: "info",
        service: "medicore-api",
        message: "Server listening",
        host: env.API_HOST,
        port: env.API_PORT,
        environment: env.NODE_ENV,
        storeDriver: env.STORE_DRIVER,
        postgresConfigured: Boolean(postgres),
        redisConfigured: Boolean(redis),
      })
    );
  });

  server.requestTimeout = env.API_REQUEST_TIMEOUT_MS;

  function shutdown(signal: string) {
    console.log(
      JSON.stringify({
        level: "info",
        service: "medicore-api",
        message: "Shutdown signal received",
        signal,
      })
    );

    server.close(async (err) => {
      await Promise.allSettled([
        postgres?.close() ?? Promise.resolve(),
        redis?.close() ?? Promise.resolve(),
      ]);
      if (err) {
        console.error(
          JSON.stringify({
            level: "error",
            service: "medicore-api",
            message: "Error during server shutdown",
          })
        );
        process.exit(1);
      }
      process.exit(0);
    });

    setTimeout(() => process.exit(1), 10_000).unref();
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

bootstrap().catch((err) => {
  console.error(
    JSON.stringify({
      level: "error",
      service: "medicore-api",
      message: "Failed to start server",
      error: err instanceof Error ? err.message : "unknown_error",
    })
  );
  process.exit(1);
});
