import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface MigrationFile {
  name: string;
  sql: string;
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const defaultMigrationsDir = path.join(currentDir, "migrations");

export function loadMigrationFiles(
  migrationsDir: string = defaultMigrationsDir
): MigrationFile[] {
  const entries = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  return entries.map((name) => ({
    name,
    sql: fs.readFileSync(path.join(migrationsDir, name), "utf-8"),
  }));
}

export function extractCreatedTables(sql: string): string[] {
  const regex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi;
  const tables: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(sql)) !== null) {
    tables.push(match[1].toLowerCase());
  }
  return tables;
}
