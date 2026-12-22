import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";
import { loadMigrationFiles } from "./migrations.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, "../../../../.env") });
dotenv.config();

const { Client } = pg;

function assertSafeDbName(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error(`Unsafe database name: '${name}'. Use letters, digits, and underscores only.`);
  }
  return name;
}

function getConnectionConfig(database: string) {
  const host = process.env.POSTGRES_HOST ?? "localhost";
  const port = Number(process.env.POSTGRES_PORT ?? 5432);
  const user = process.env.POSTGRES_USER ?? "medicore_user";
  const password = process.env.POSTGRES_PASSWORD ?? "";

  if (!password || password.includes("REPLACE_WITH_")) {
    throw new Error(
      "Set POSTGRES_PASSWORD in /home/akumar/Desktop/MediCore/.env before running db:provision."
    );
  }

  const useSsl =
    host.includes(".rds.amazonaws.com") ||
    process.env.DATABASE_SSL === "true" ||
    (process.env.DATABASE_URL ?? "").includes("sslmode=require");

  return {
    host,
    port,
    user,
    password,
    database,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    connectionTimeoutMillis: 15_000,
  };
}

async function provision() {
  const targetDb = assertSafeDbName(process.env.POSTGRES_DB ?? "medicore");
  const adminDb = assertSafeDbName(process.env.POSTGRES_ADMIN_DB ?? "postgres");

  if (targetDb === adminDb) {
    throw new Error("POSTGRES_DB must be separate from POSTGRES_ADMIN_DB.");
  }

  // Step 1: Connect to maintenance DB ('postgres') and create target DB only if missing.
  // Never modifies or inspects any other application database.
  const adminClient = new Client(getConnectionConfig(adminDb));
  await adminClient.connect();
  try {
    const existsRes = await adminClient.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [targetDb]
    );
    if (existsRes.rowCount && existsRes.rowCount > 0) {
      console.log(`[db:provision] Database '${targetDb}' already exists. Skipping creation.`);
    } else {
      await adminClient.query(`CREATE DATABASE "${targetDb}"`);
      console.log(`[db:provision] Created new database '${targetDb}'.`);
    }
  } finally {
    await adminClient.end();
  }

  // Step 2: Connect strictly to the new MediCore database and run migrations.
  const targetClient = new Client(getConnectionConfig(targetDb));
  await targetClient.connect();
  try {
    await targetClient.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const appliedRes = await targetClient.query<{ name: string }>(
      "SELECT name FROM schema_migrations"
    );
    const alreadyApplied = new Set(appliedRes.rows.map((r) => r.name));
    const files = loadMigrationFiles();

    for (const file of files) {
      if (alreadyApplied.has(file.name)) {
        console.log(`[db:provision] Migration already applied: ${file.name}`);
        continue;
      }

      if (file.sql.includes("CREATE EXTENSION IF NOT EXISTS vector")) {
        const extRes = await targetClient.query(
          "SELECT 1 FROM pg_available_extensions WHERE name = 'vector'"
        );
        if (!extRes.rowCount || extRes.rowCount === 0) {
          console.warn(
            `[db:provision] Skipping ${file.name}: 'vector' (pgvector) extension is not available on this PostgreSQL server.`
          );
          continue;
        }
      }

      await targetClient.query("BEGIN");
      try {
        await targetClient.query(file.sql);
        await targetClient.query(
          "INSERT INTO schema_migrations (name) VALUES ($1)",
          [file.name]
        );
        await targetClient.query("COMMIT");
        console.log(`[db:provision] Applied migration: ${file.name}`);
      } catch (err) {
        await targetClient.query("ROLLBACK");
        throw err;
      }
    }
    console.log(`[db:provision] Done. '${targetDb}' is ready for MediCore.`);
  } finally {
    await targetClient.end();
  }
}

provision().catch((err) => {
  console.error(
    `[db:provision] Failed: ${err instanceof Error ? err.message : String(err)}`
  );
  process.exit(1);
});
