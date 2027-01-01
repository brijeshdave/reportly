// Author: Brijesh Dave <https://github.com/brijeshdave>
// The address better-auth records is the one Fastify resolved from TRUST_PROXY,
// never one the caller wrote, and a chain of proxies does not leave it empty.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Two hops, as with nginx behind a tunnel. Set before env.ts is first read.
vi.hoisted(() => {
  process.env.TRUST_PROXY = "2";
});

import { buildApp } from "@/core/app.js";
import { AUTH_BASE_PATH, CLIENT_IP_HEADER } from "@/core/auth/auth.js";
import { db } from "@/core/db/index.js";
import { sessions, users } from "@/core/db/schema.js";
import { incrementWithin, redis } from "@/core/redis.js";
import { resetDb } from "../../../../test/reset-db.js";

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await resetDb();
});

describe("the client address given to better-auth", () => {
  it("is the trusted hop, whatever the caller claims", async () => {
    const response = await app.inject({
      method: "POST",
      url: `${AUTH_BASE_PATH}/sign-up/email`,
      headers: {
        // The first entry is the caller's own invention; the two proxies added the rest.
        "x-forwarded-for": "6.6.6.6, 203.0.113.7, 198.51.100.2",
        [CLIENT_IP_HEADER]: "7.7.7.7",
      },
      payload: { name: "Asha", email: "asha@reportly.test", password: "Str0ng!Passw0rd" },
    });
    expect(response.statusCode).toBe(200);

    const [row] = await db
      .select({ ip: sessions.ipAddress })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(users.email, "asha@reportly.test"));
    expect(row?.ip).toBe("203.0.113.7");
  });
});

describe("incrementWithin", () => {
  it("counts up inside one window that later calls do not extend", async () => {
    const key = "test:increment-within";
    expect(await incrementWithin(key, 100)).toBe(1);
    await redis.expire(key, 40);
    expect(await incrementWithin(key, 100)).toBe(2);
    expect(await redis.ttl(key)).toBeLessThanOrEqual(40);
  });
});
