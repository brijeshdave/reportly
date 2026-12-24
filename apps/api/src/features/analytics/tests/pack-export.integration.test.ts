// Author: Brijesh Dave <https://github.com/brijeshdave>
// Who may take the pack's data away, and that the file says what the screen says.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { API_PREFIX, buildApp } from "@/core/app.js";
import { resetSuperadmin } from "@/core/auth/reset-superadmin.js";
import { db } from "@/core/db/index.js";
import {
  auditEvents,
  devices,
  groups,
  groupUsers,
  ispDaily,
  ispLinks,
  roles,
  storageReadings,
  storageVolumes,
  users,
} from "@/core/db/schema.js";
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

async function signIn(email: string, password: string): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: `${API_PREFIX}/auth/sign-in/email`,
    payload: { email, password },
  });
  const raw = res.headers["set-cookie"];
  return (Array.isArray(raw) ? raw : [String(raw)]).map((c) => c.split(";")[0]).join("; ");
}
const as = (cookie: string, method: string, url: string, payload?: unknown) =>
  app.inject({
    method: method as "GET",
    url: `${API_PREFIX}${url}`,
    headers: { cookie, "x-company-id": COMPANY },
    payload: payload as object,
  });
const turn = (feature: string, enabled = true) =>
  as(admin, "PUT", `/companies/${COMPANY}/features/${feature}`, { enabled });

const now = new Date();
const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  .toISOString()
  .slice(0, 7);
const body = { month, format: "json", sections: ["headline", "people", "storage", "internet"] };

beforeEach(async () => {
  await resetDb();
  admin = await signIn("admin@reportly.local", await resetSuperadmin());
  await turn("packExport");
});

it("needs the feature on, and its own permission", async () => {
  await as(admin, "POST", "/users", {
    name: "Reader",
    email: "reader@reportly.test",
    username: "reader",
    password: PASSWORD,
  });
  const [user] = await db
    .update(users)
    .set({ emailVerified: true, mustChangePassword: false })
    .where(eq(users.email, "reader@reportly.test"))
    .returning({ id: users.id });
  await as(admin, "PUT", `/users/${user!.id}/companies`, { ids: [COMPANY] });
  const [group] = await db.insert(groups).values({ name: "Readers" }).returning();
  await db.insert(groupUsers).values({ groupId: group!.id, userId: user!.id });
  const give = async (name: string) => {
    const [role] = await db.select().from(roles).where(eq(roles.name, name));
    await as(admin, "PUT", `/groups/${group!.id}/roles`, { ids: [role!.id] });
  };
  await give("Insights viewer");
  const reader = await signIn("reader@reportly.test", PASSWORD);
  expect((await as(reader, "GET", `/insights/pack?month=${month}`)).statusCode).toBe(200);
  expect((await as(reader, "POST", "/insights/pack/export", body)).statusCode).toBe(403);
  await give("Management pack exporter");
  expect((await as(reader, "POST", "/insights/pack/export", body)).statusCode).toBe(200);
  await turn("packExport", false);
  expect((await as(admin, "POST", "/insights/pack/export", body)).statusCode).toBe(404);
  const [row] = await db.select().from(auditEvents).where(eq(auditEvents.action, "pack.export"));
  expect(row).toBeTruthy();
});

it("carries storage and internet as the screen shows them, once they are on", async () => {
  const [device] = await db
    .insert(devices)
    .values({ companyId: COMPANY, name: "NAS-1" })
    .returning({ id: devices.id });
  const [volume] = await db
    .insert(storageVolumes)
    .values({
      companyId: COMPANY,
      deviceId: device!.id,
      name: "Vol 1",
      capacityGb: 1000,
      unit: "GB",
      since: `${month}-01`,
    })
    .returning({ id: storageVolumes.id });
  await db.insert(storageReadings).values({
    companyId: COMPANY,
    volumeId: volume!.id,
    logDay: `${month}-10`,
    usedGb: 850,
    capacityGb: 1000,
  });
  const [link] = await db
    .insert(ispLinks)
    .values({ companyId: COMPANY, name: "HO Fibre", provider: "Airtel" })
    .returning({ id: ispLinks.id });
  await db.insert(ispDaily).values({
    companyId: COMPANY,
    linkId: link!.id,
    day: `${month}-10`,
    upSeconds: 85_536,
    downSeconds: 864,
    unknownSeconds: 0,
    outages: 1,
    longestSeconds: 864,
  });

  const sections = async () => (await as(admin, "GET", `/insights/pack?month=${month}`)).json();
  const named = (pack: { sections: { section: string }[] }) => pack.sections.map((s) => s.section);
  expect(named(await sections())).not.toContain("storage");
  await turn("storageLog");
  await turn("ispMonitoring");
  const pack = await sections();
  expect(named(pack)).toEqual(expect.arrayContaining(["storage", "internet"]));
  expect(named(pack)).not.toContain("printing");
  const card = (key: string) => pack.indicators.find((i: { key: string }) => i.key === key);
  expect(card("internetUptime")).toMatchObject({ value: 99, previous: null, unit: "%" });
  expect(card("storageUsed")).toMatchObject({ value: 85, previous: null });

  const res = await as(admin, "POST", "/insights/pack/export", body);
  expect(res.headers["content-disposition"]).toContain(`management-pack-${month}.json`);
  const file = res.json();
  expect(file.about).toMatchObject({ company: "Acme Corp", site: "Every site" });
  expect(file.headline).toHaveLength(pack.indicators.length);
  expect(file.headline).toContainEqual(
    expect.objectContaining({ name: "Internet uptime", value: 99, previous: null }),
  );
  expect(JSON.stringify(file)).toContain("NAS-1 Vol 1");
});
