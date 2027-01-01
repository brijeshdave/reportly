// Author: Brijesh Dave <https://github.com/brijeshdave>
// Redis client (cache, rate limiting, and better-auth secondary storage). Lazy
// connect so importing this never blocks boot; readiness checks reachability.
import { Redis } from "ioredis";

import { env } from "@/core/env.js";

export const redis = new Redis(env.REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  enableReadyCheck: true,
});

// Surface connection errors to the log instead of crashing the process.
redis.on("error", () => {
  /* handled per-command; avoid unhandled 'error' events */
});

/**
 * Add one to a counter that lives `ttlSeconds` from its first use, and return it.
 * One transaction, so a crash between the two steps cannot leave a counter that
 * never expires, and a later call never extends the window.
 */
export async function incrementWithin(key: string, ttlSeconds: number): Promise<number> {
  const results = await redis.multi().set(key, 0, "EX", ttlSeconds, "NX").incr(key).exec();
  const [error, count] = results?.[1] ?? [new Error("Redis dropped the transaction")];
  if (error) throw error;
  return Number(count);
}

/** Ping Redis; returns true when reachable. */
export async function pingRedis(): Promise<boolean> {
  try {
    if (redis.status === "wait" || redis.status === "close" || redis.status === "end") {
      await redis.connect();
    }
    const pong = await redis.ping();
    return pong === "PONG";
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  try {
    await redis.quit();
  } catch {
    redis.disconnect();
  }
}
