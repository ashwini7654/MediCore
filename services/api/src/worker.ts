import fs from "node:fs";
import { loadEnv } from "./config/env.js";

const env = loadEnv();
const heartbeatFile = "/tmp/medicore-worker.heartbeat";
const intervalMs = Number(process.env.WORKER_HEARTBEAT_MS ?? 10000);

let shuttingDown = false;

function writeHeartbeat() {
  try {
    fs.writeFileSync(heartbeatFile, new Date().toISOString(), "utf-8");
  } catch {
    // Non-fatal in read-only environments without /tmp mount
  }
}

writeHeartbeat();
console.log(
  JSON.stringify({
    level: "info",
    service: "medicore-worker",
    message: "Worker started",
    environment: env.NODE_ENV,
    intervalMs,
  })
);

const timer = setInterval(() => {
  if (!shuttingDown) {
    writeHeartbeat();
  }
}, intervalMs);

function shutdown(signal: string) {
  shuttingDown = true;
  clearInterval(timer);
  console.log(
    JSON.stringify({
      level: "info",
      service: "medicore-worker",
      message: "Worker shutting down",
      signal,
    })
  );
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
