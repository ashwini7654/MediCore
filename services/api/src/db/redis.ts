import { Redis } from "ioredis";

export interface RedisHandle {
  client: Redis;
  checkReady: () => Promise<"ok" | "error">;
  revokeJti: (jti: string, expSec: number) => Promise<void>;
  isJtiRevoked: (jti: string) => Promise<boolean>;
  close: () => Promise<void>;
}

export function createRedisHandle(redisUrl: string): RedisHandle {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 2,
    connectTimeout: 5_000,
    lazyConnect: true,
    enableReadyCheck: true,
  });

  async function checkReady(): Promise<"ok" | "error"> {
    try {
      if (client.status === "wait") {
        await client.connect();
      }
      const pong = await client.ping();
      return pong === "PONG" ? "ok" : "error";
    } catch {
      return "error";
    }
  }

  async function revokeJti(jti: string, expSec: number): Promise<void> {
    const ttlSeconds = Math.max(1, Math.floor(expSec - Date.now() / 1000));
    await client.set(`medicore:revoked:jti:${jti}`, "1", "EX", ttlSeconds);
  }

  async function isJtiRevoked(jti: string): Promise<boolean> {
    const val = await client.exists(`medicore:revoked:jti:${jti}`);
    return val === 1;
  }

  async function close(): Promise<void> {
    if (client.status !== "end") {
      await client.quit().catch(() => {
        client.disconnect();
      });
    }
  }

  return { client, checkReady, revokeJti, isJtiRevoked, close };
}
