// Author: Brijesh Dave <https://github.com/brijeshdave>
// Maintenance mode end to end: who is let in, what they are told, and that a restore
// closes the app and leaves it closed.
import { eq } from "drizzle-orm";
import type { Worker } from "bullmq";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { API_PREFIX, buildApp } from "@/core/app.js";
import { resetSuperadmin } from "@/core/auth/reset-superadmin.js";
import { db } from "@/core/db/index.js";
import { groupRoles, groupUsers, groups, roles, users } from "@/core/db/schema.js";
import {
  endMaintenance,
  holdDuringMaintenance,
  maintenance,
  whenOpen,
  whileRestoring,
} from "@/core/maintenance-mode.js";
import { resetDb } from "../../../../test/reset-db.js";

const COMPANY = "11111111-1111-1111-1111-111111111111";
const PASSWORD = "Str0ng!Passw0rd-77";

let app: Awaited<ReturnType<typeof buildApp>>;
let admin: string;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});
afterEach(async () => {
  await endMaintenance();
});

const signIn = (email: string, password: string) =>
  app.inject({
    method: "POST",
    url: `${API_PREFIX}/auth/sign-in/email`,
    payload: { email, password },
  });

async function cookieOf(email: string, password: string): Promise<string> {
  const res = await signIn(email, password);
  expect(res.statusCode, res.body).toBe(200);
  const raw = res.headers["set-cookie"];
  return (Array.isArray(raw) ? raw : [String(raw)]).map((c) => c.split(";")[0]).join("; ");
}

function as(cookie: string, method: string, url: string, payload?: unknown) {
  return app.inject({
    method: method as "GET",
    url: `${API_PREFIX}${url}`,
    headers: { cookie, "x-company-id": COMPANY },
    payload: payload as object,
  });
}

/** A person of the company with one shipped role. */
async function person(name: string, role: string): Promise<string> {
  const email = `${name}@reportly.test`;
  await as(admin, "POST", "/users", { name, email, username: name, password: PASSWORD });
  const [user] = await db
    .update(users)
    .set({ emailVerified: true, mustChangePassword: false })
    .where(eq(users.email, email))
    .returning({ id: users.id });
  await as(admin, "PUT", `/users/${user!.id}/companies`, { ids: [COMPANY] });
  const [group] = await db.insert(groups).values({ name }).returning();
  const [found] = await db.select().from(roles).where(eq(roles.name, role));
  await db.insert(groupRoles).values({ groupId: group!.id, roleId: found!.id });
  await db.insert(groupUsers).values({ groupId: group!.id, userId: user!.id });
  return cookieOf(email, PASSWORD);
}

const start = (body: object = {}) => as(admin, "PUT", "/maintenance", { warnMinutes: 0, ...body });

beforeEach(async () => {
  await resetDb();
  await endMaintenance();
  admin = await cookieOf("admin@reportly.local", await resetSuperadmin());
});

describe("maintenance mode", () => {
  it("closes the app to everybody but those allowed, who may still sign in and see why", async () => {
    const member = await person("member", "Admin");
    const helper = await person("helper", "Maintenance mode access");
    const expectedEnd = new Date(Date.now() + 3_600_000).toISOString();
    const res = await start({ message: "New server", expectedEnd });
    expect(res.statusCode, res.body).toBe(200);

    const refused = await as(member, "GET", "/me/locations");
    expect(refused.statusCode).toBe(503);
    expect(refused.json().error).toMatchObject({
      code: "MAINTENANCE",
      details: { message: "New server", expectedEnd },
    });
    expect((await as(member, "GET", "/me")).json()).toMatchObject({ mayWorkInMaintenance: false });
    expect((await signIn("member@reportly.test", PASSWORD)).statusCode).toBe(200);

    expect((await as(helper, "GET", "/me/locations")).statusCode).toBe(200);
    expect((await as(helper, "GET", "/me")).json()).toMatchObject({ mayWorkInMaintenance: true });
    expect((await as(admin, "GET", "/me/locations")).statusCode).toBe(200);

    // Asked with no sign-in at all.
    const open = await app.inject({ method: "GET", url: `${API_PREFIX}/maintenance` });
    expect(open.json()).toMatchObject({ phase: "on", message: "New server", restoring: false });

    expect((await as(admin, "DELETE", "/maintenance")).json()).toMatchObject({ phase: "off" });
    expect((await as(member, "GET", "/me/locations")).statusCode).toBe(200);
  });

  it("is switched by a superadmin only", async () => {
    const member = await person("member", "Admin");
    expect((await as(member, "PUT", "/maintenance", {})).statusCode).toBe(403);
    const helper = await person("helper", "Maintenance mode access");
    await start();
    expect((await as(helper, "DELETE", "/maintenance")).statusCode).toBe(403);
  });

  it("warns first, and keeps the announced time when only the words change", async () => {
    const member = await person("member", "Admin");
    const planned = (await as(admin, "PUT", "/maintenance", {})).json();
    expect(planned).toMatchObject({ phase: "planned" });
    expect(planned.startsInSeconds).toBeGreaterThan(290);
    expect((await as(member, "GET", "/me/locations")).statusCode).toBe(200);

    const changed = (await as(admin, "PUT", "/maintenance", { message: "Soon" })).json();
    expect(changed).toMatchObject({ phase: "planned", startsAt: planned.startsAt });
    expect((await maintenance(new Date(Date.now() + 301_000))).phase).toBe("on");
    expect((await start()).json()).toMatchObject({ phase: "on" });

    const past = await start({ expectedEnd: new Date(Date.now() - 1000).toISOString() });
    expect(past.json().error.fields).toHaveProperty("expectedEnd");
  });

  it("holds background work until it ends", async () => {
    let paused = false;
    await holdDuringMaintenance({
      isPaused: () => paused,
      pause: async () => {
        paused = true;
      },
      resume: () => {
        paused = false;
      },
    } as unknown as Worker);
    await start();
    expect(paused).toBe(true);
    let ran = 0;
    await whenOpen(() => (ran += 1));
    expect(ran).toBe(0);
    await as(admin, "DELETE", "/maintenance");
    expect(paused).toBe(false);
    expect(ran).toBe(1);
  });

  it("shuts everybody out while a restore runs, and stays on after one that failed", async () => {
    await expect(
      whileRestoring(async () => {
        expect((await as(admin, "GET", "/me")).statusCode).toBe(503);
        expect((await signIn("admin@reportly.local", "x")).statusCode).toBe(503);
        const hook = await app.inject({ method: "POST", url: `${API_PREFIX}/isp/hook/${COMPANY}` });
        expect(hook.statusCode).toBe(503);
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(await maintenance()).toMatchObject({ phase: "on", reason: "restore", restoring: false });
    expect((await as(admin, "GET", "/me")).statusCode).toBe(200);
  });

  it("puts a real backup back, with the app closed until a superadmin opens it", async () => {
    const member = await person("member", "Admin");
    const backup = (await as(admin, "POST", "/backups?kind=database")).json();
    expect(backup.status, JSON.stringify(backup)).toBe("completed");
    const later = { companyId: COMPANY, name: "Added after the backup" };
    expect((await as(admin, "POST", "/locations", later)).statusCode).toBeLessThan(300);

    const res = await as(admin, "POST", `/backups/${backup.id}/restore`, { confirm: "RESTORE" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await as(admin, "GET", "/locations")).body).not.toContain(later.name);
    expect(await maintenance()).toMatchObject({ phase: "on", reason: "restore" });
    expect((await as(member, "GET", "/me/locations")).statusCode).toBe(503);
    await as(admin, "DELETE", "/maintenance");
    expect((await as(member, "GET", "/me/locations")).statusCode).toBe(200);
  });
});
