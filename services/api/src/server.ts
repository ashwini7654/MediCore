import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";

const env = loadEnv();
const app = createApp(env);

const server = app.listen(env.API_PORT, env.API_HOST, () => {
  console.log(
    JSON.stringify({
      level: "info",
      service: "medicore-api",
      message: "Server listening",
      host: env.API_HOST,
      port: env.API_PORT,
      environment: env.NODE_ENV,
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

  server.close((err) => {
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
