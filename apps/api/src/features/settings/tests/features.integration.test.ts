// Author: Brijesh Dave <https://github.com/brijeshdave>
// Who may switch a feature, through every door that could do it, and what the
// switch actually stops.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { API_PREFIX, buildApp } from "@/core/app.js";
import { resetSuperadmin } from "@/core/auth/reset-superadmin.js";
import { db } from "@/core/db/index.js";
import { groupRoles, groupUsers, groups, roles, users } from "@/core/db/schema.js";
import { resetDb } from "../../../../test/reset-db.js";

const DEMO_COMPANY_ID = "11111111-1111-1111-1111-111111111111";
const PASSWORD = "Str0ng!Passw0rd-77";

let app: Awaited<ReturnType<typeof buildApp>>;
let superadmin: string;
let admin: string;
let otherCompanyId: string;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

async function signIn(email: string, password: string): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: `${API_PREFIX}/auth/sign-in/email`,
    payload: { email, password },
  });
  expect(res.statusCode, res.body).toBe(200);
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  return list.map((c) => String(c).split(";")[0]).join("; ");
}

function inject(cookie: string, method: string, url: string, payload?: unknown) {
  return app.inject({
    method: method as "GET",
    url: `${API_PREFIX}${url}`,
    headers: { cookie, "x-company-id": DEMO_COMPANY_ID },
    payload: payload as object,
  });
}

beforeEach(async () => {
  await resetDb();
  superadmin = await signIn("admin@reportly.local", await resetSuperadmin());
  otherCompanyId = (await inject(superadmin, "POST", "/companies", { name: "Other Co" })).json().id;

  // An Admin of the demo company only: everything short of the superadmin tier.
  const created = await inject(superadmin, "POST", "/users", {
    name: "Company Admin",
    email: "company-admin@reportly.test",
    username: "company-admin",
    password: PASSWORD,
  });
  expect(created.statusCode, created.body).toBe(201);
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, "company-admin@reportly.test"));
  const [group] = await db.insert(groups).values({ name: "Admins" }).returning({ id: groups.id });
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, "Admin"));
  await db.insert(groupRoles).values({ groupId: group!.id, roleId: role!.id });
  await db.insert(groupUsers).values({ groupId: group!.id, userId: user!.id });
  const placed = await inject(superadmin, "PUT", `/users/${user!.id}/companies`, {
    ids: [DEMO_COMPANY_ID],
  });
  expect(placed.statusCode, placed.body).toBeLessThan(300);
  await db
    .update(users)
    .set({ emailVerified: true, mustChangePassword: false })
    .where(eq(users.id, user!.id));
  admin = await signIn("company-admin@reportly.test", PASSWORD);
});

describe("feature switches", () => {
  it("lets a superadmin switch one company and leaves the other alone", async () => {
    const res = await inject(superadmin, "PUT", `/companies/${otherCompanyId}/features/parts`, {
      enabled: true,
    });
    expect(res.statusCode, res.body).toBe(200);

    const rows = (await inject(superadmin, "GET", "/features")).json() as {
      companyId: string;
      features: Record<string, boolean>;
    }[];
    expect(rows.find((r) => r.companyId === otherCompanyId)?.features.parts).toBe(true);
    expect(rows.find((r) => r.companyId === DEMO_COMPANY_ID)?.features.parts).toBe(false);
  });

  it("keeps the module's own rules when it is switched", async () => {
    await inject(superadmin, "PUT", `/companies/${DEMO_COMPANY_ID}/settings/parts/module`, {
      value: { enabled: true, failureWindowDays: 30 },
    });
    await inject(superadmin, "PUT", `/companies/${DEMO_COMPANY_ID}/features/parts`, {
      enabled: false,
    });
    const records = (
      await inject(superadmin, "GET", `/companies/${DEMO_COMPANY_ID}/settings`)
    ).json() as { key: string; namespace: string; value: unknown }[];
    expect(records.find((r) => r.namespace === "parts")?.value).toEqual({
      enabled: false,
      failureWindowDays: 30,
    });
  });

  it("refuses an administrator at every door", async () => {
    expect((await inject(admin, "GET", "/features")).statusCode).toBe(403);
    const doors: [string, unknown][] = [
      [`/companies/${DEMO_COMPANY_ID}/features/parts`, { enabled: true }],
      [`/companies/${DEMO_COMPANY_ID}/settings/parts/module`, { value: { enabled: true } }],
      ["/settings/parts/module", { value: { enabled: true } }],
    ];
    for (const [url, body] of doors) {
      const res = await inject(admin, "PUT", url, body);
      expect(res.statusCode, url).toBe(403);
      // The reason, not just the number: an expired password is a 403 as well.
      expect(res.json().error.message, url).toMatch(/superadmin|insufficient|permission/i);
    }
    expect((await inject(superadmin, "GET", "/me")).json().modules.parts).toBe(false);
  });

  it("still lets an administrator change a module's rules", async () => {
    const res = await inject(admin, "PUT", `/companies/${DEMO_COMPANY_ID}/settings/parts/module`, {
      value: { enabled: false, failureWindowDays: 7 },
    });
    expect(res.statusCode, res.body).toBe(200);
  });

  it("does not let an administrator reach a company they do not belong to", async () => {
    const url = `/companies/${otherCompanyId}/settings`;
    const read = await inject(admin, "GET", url);
    expect(read.statusCode).toBe(403);
    expect(read.json().error.message).toMatch(/no access to this company/i);
    const write = await inject(admin, "PUT", `${url}/parts/module`, {
      value: { enabled: false, failureWindowDays: 99 },
    });
    expect(write.statusCode).toBe(403);
    expect(write.json().error.message).toMatch(/no access to this company/i);
  });

  it("stops devices being added by hand, and nothing else about the register", async () => {
    const first = await inject(superadmin, "POST", "/devices", { name: "Before" });
    expect(first.statusCode, first.body).toBe(201);

    await inject(superadmin, "PUT", `/companies/${DEMO_COMPANY_ID}/features/deviceEntry`, {
      enabled: false,
    });

    const refused = await inject(superadmin, "POST", "/devices", { name: "After" });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.message).toMatch(/switched off/i);
    expect((await inject(superadmin, "POST", "/devices/import", {})).statusCode).toBe(403);

    expect((await inject(superadmin, "GET", "/devices")).statusCode).toBe(200);
    const edited = await inject(superadmin, "PATCH", `/devices/${first.json().id}`, {
      name: "Renamed",
    });
    expect(edited.statusCode, edited.body).toBe(200);
  });
});
