import pg from "pg";
import { loadMigrationFiles } from "./migrations.js";

const { Pool } = pg;

export interface PostgresHandle {
  pool: pg.Pool;
  checkReady: () => Promise<"ok" | "error">;
  runMigrations: (migrationsDir?: string) => Promise<string[]>;
  close: () => Promise<void>;
}

function shouldUseSsl(databaseUrl: string): boolean {
  return (
    databaseUrl.includes("sslmode=require") ||
    databaseUrl.includes(".rds.amazonaws.com") ||
    process.env.DATABASE_SSL === "true"
  );
}

function sanitizeSslConnectionString(databaseUrl: string): string {
  try {
    const parsed = new URL(databaseUrl);
    parsed.searchParams.delete("sslmode");
    return parsed.toString();
  } catch {
    return databaseUrl;
  }
}

export function createPostgresHandle(databaseUrl: string): PostgresHandle {
  const useSsl = shouldUseSsl(databaseUrl);
  const pool = new Pool({
    connectionString: useSsl
      ? sanitizeSslConnectionString(databaseUrl)
      : databaseUrl,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  async function checkReady(): Promise<"ok" | "error"> {
    try {
      await pool.query("SELECT 1");
      return "ok";
    } catch {
      return "error";
    }
  }

  async function runMigrations(migrationsDir?: string): Promise<string[]> {
    const client = await pool.connect();
    const applied: string[] = [];
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          name TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);

      const existingRes = await client.query<{ name: string }>(
        "SELECT name FROM schema_migrations"
      );
      const alreadyApplied = new Set(existingRes.rows.map((r) => r.name));
      const files = loadMigrationFiles(migrationsDir);

      for (const file of files) {
        if (alreadyApplied.has(file.name)) {
          continue;
        }
        await client.query("BEGIN");
        try {
          await client.query(file.sql);
          await client.query(
            "INSERT INTO schema_migrations (name) VALUES ($1)",
            [file.name]
          );
          await client.query("COMMIT");
          applied.push(file.name);
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        }
      }
      return applied;
    } finally {
      client.release();
    }
  }

  async function close(): Promise<void> {
    await pool.end();
  }

  return { pool, checkReady, runMigrations, close };
}
