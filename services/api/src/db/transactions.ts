export interface SqlClient {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
}

const RETRYABLE_PG_CODES = new Set(["40001", "40P01"]);

function isRetryablePgError(err: unknown): boolean {
  if (typeof err !== "object" || err === null || !("code" in err)) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" && RETRYABLE_PG_CODES.has(code);
}

function wait(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface TransactionOptions {
  maxRetries?: number;
  baseBackoffMs?: number;
}

/**
 * Executes work inside a PostgreSQL BEGIN/COMMIT/ROLLBACK transaction.
 * Retries only transient serialization (40001) and deadlock (40P01) errors.
 */
export async function withTransaction<T>(
  client: SqlClient,
  fn: (tx: SqlClient) => Promise<T>,
  options: TransactionOptions = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const baseBackoffMs = options.baseBackoffMs ?? 15;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    await client.query("BEGIN");
    try {
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      if (!isRetryablePgError(err) || attempt === maxRetries) {
        throw err;
      }
      await wait(Math.min(baseBackoffMs * 2 ** attempt, 250));
    }
  }

  throw new Error("Transaction retry loop exited unexpectedly.");
}
