// Author: Brijesh Dave <https://github.com/brijeshdave>
// The storage log end to end: the volumes, the sheet, the warnings and the reports.
import { addDays } from "@reportly/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { API_PREFIX, buildApp } from "@/core/app.js";
import { resetSuperadmin } from "@/core/auth/reset-superadmin.js";
import { saveDailyLogSettings } from "@/core/daily-log.js";
import { db } from "@/core/db/index.js";
import {
  groupRoles,
  groupUsers,
  groups,
  roles,
  storageReadings,
  storageVolumes,
  users,
} from "@/core/db/schema.js";
import { getNotificationQueue } from "@/core/queue/notifications.js";
import { todayFor } from "@/core/timezone.js";
import { runStorageLogReminders } from "@/features/storage-log/service.js";
import { resetDb } from "../../../../test/reset-db.js";

const COMPANY = "11111111-1111-1111-1111-111111111111";
const PASSWORD = "Str0ng!Passw0rd-77";
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

let app: Awaited<ReturnType<typeof buildApp>>;
let admin: string;
let recorder: string;
let today: string;
let nas: string;
let volume: string;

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

const details = (over: object = {}) => ({
  name: "Volume 1",
  capacityGb: 1000,
  unit: "GB",
  warnPercent: 80,
  criticalPercent: 90,
  ...over,
});
const add = (over: object = {}) =>
  as(admin, "POST", "/storage-log/volumes", { deviceId: nas, ...details(over) });
const save = (cookie: string, day: string, usedGb: number, volumeId = volume) =>
  as(cookie, "PUT", `/storage-log/sheet/${day}`, { entries: [{ volumeId, usedGb }] });
const ago = (days: number) => addDays(today, -days);

beforeEach(async () => {
  await resetDb();
  admin = await signIn("admin@reportly.local", await resetSuperadmin());
  await as(admin, "PUT", `/companies/${COMPANY}/features/storageLog`, { enabled: true });
  today = await todayFor(COMPANY);
  nas = (await as(admin, "POST", "/devices", { name: "NAS-1" })).json().id;
  const made = await add();
  expect(made.statusCode, made.body).toBe(201);
  volume = made.json().id;
  await db.update(storageVolumes).set({ since: ago(40) });

  await as(admin, "POST", "/users", {
    name: "Recorder",
    email: "recorder@reportly.test",
    username: "recorder",
    password: PASSWORD,
  });
  const [user] = await db
    .update(users)
    .set({ emailVerified: true, mustChangePassword: false })
    .where(eq(users.email, "recorder@reportly.test"))
    .returning({ id: users.id });
  await as(admin, "PUT", `/users/${user!.id}/companies`, { ids: [COMPANY] });
  const [group] = await db.insert(groups).values({ name: "Recorders" }).returning();
  const [role] = await db.select().from(roles).where(eq(roles.name, "Storage log editor"));
  await db.insert(groupRoles).values({ groupId: group!.id, roleId: role!.id });
  await db.insert(groupUsers).values({ groupId: group!.id, userId: user!.id });
  recorder = await signIn("recorder@reportly.test", PASSWORD);
  await getNotificationQueue().drain(true);
});

const queued = async (type: string) =>
  (await getNotificationQueue().getJobs(["waiting", "delayed"]))
    .map((job) => job.data)
    .filter((data) => data.type === type);

describe("storage log", () => {
  it("is not there for a company that has it off", async () => {
    await as(admin, "PUT", `/companies/${COMPANY}/features/storageLog`, { enabled: false });
    expect((await as(admin, "GET", "/storage-log/sheet")).statusCode).toBe(404);
    const report = await as(admin, "POST", "/reports/run", {
      definition: {
        source: "storage_log_usage",
        range: "this_month",
        grouping: "none",
        filters: {},
      },
    });
    expect(report.statusCode).toBe(404);
  });

  it("keeps a volume's name to itself on a device, and its history through a removal", async () => {
    const twin = await add({ name: "volume 1" });
    expect(twin.statusCode).toBe(400);
    expect(twin.json().error.fields.name).toContain("already has one");
    expect((await add({ criticalPercent: 70 })).statusCode).toBe(400);

    await save(admin, today, 100);
    expect((await as(recorder, "DELETE", `/storage-log/volumes/${volume}`)).statusCode).toBe(403);
    expect((await as(admin, "DELETE", `/storage-log/volumes/${volume}`)).statusCode).toBe(204);
    expect((await as(admin, "GET", "/storage-log/volumes")).json()).toEqual([]);
    expect((await save(admin, today, 200)).json().error.fields[volume]).toContain("not on the log");

    const back = await add();
    expect(back.statusCode, back.body).toBe(201);
    expect(back.json().id).toBe(volume);
    expect(await db.select().from(storageReadings)).toHaveLength(1);
  });

  it("refuses more than fits, and leaves old readings their size when it grows", async () => {
    const over = await save(recorder, ago(1), 1001);
    expect(over.statusCode).toBe(400);
    expect(over.json().error.fields[volume]).toContain("More than the volume's 1,000 GB");
    expect((await save(recorder, ago(1), 500)).statusCode).toBe(200);

    const grown = await as(
      admin,
      "PUT",
      `/storage-log/volumes/${volume}`,
      details({ capacityGb: 2000 }),
    );
    expect(grown.statusCode, grown.body).toBe(200);
    expect((await save(recorder, today, 1500)).statusCode).toBe(200);
    const before = (await as(recorder, "GET", `/storage-log/sheet?day=${ago(1)}`)).json();
    expect(before.rows[0].reading.capacityGb).toBe(1000);
    const now = (await as(recorder, "GET", "/storage-log/sheet")).json();
    expect(now.rows[0]).toMatchObject({
      previous: { usedGb: 500, day: ago(1) },
      reading: { usedGb: 1500, capacityGb: 2000 },
    });
  });

  it("lets a recorder fix today's own figure and nothing older", async () => {
    await save(recorder, today, 10);
    expect((await save(recorder, today, 11)).statusCode).toBe(200);
    await save(recorder, ago(2), 5);
    expect((await save(recorder, ago(2), 6)).statusCode).toBe(400);
    expect((await save(recorder, ago(30), 6)).statusCode).toBe(403);
    expect((await save(admin, ago(2), 6)).statusCode).toBe(200);
    expect((await save(admin, addDays(today, 1), 6)).statusCode).toBe(400);
  });

  it("warns once as it goes up a level, and not for a day filled in behind", async () => {
    await save(admin, ago(3), 700);
    await save(admin, ago(2), 810);
    await save(admin, ago(1), 820);
    expect((await queued("storage-log.threshold")).map((n) => n.title)).toEqual([
      "NAS-1 Volume 1 is 81% full",
    ]);
    await save(admin, today, 905);
    expect(await queued("storage-log.threshold")).toHaveLength(2);
    await save(admin, ago(4), 990);
    expect(await queued("storage-log.threshold")).toHaveLength(2);
  });

  it("agrees between the graphs and every report", async () => {
    await saveDailyLogSettings(COMPANY, "storage", { days: EVERY_DAY, remindAt: null });
    // Two GB a day for ten days, one of them missed.
    for (const day of [10, 9, 8, 7, 6, 5, 3, 2, 1]) await save(admin, ago(day), 500 - day * 2);

    const summary = await as(admin, "GET", `/storage-log/summary?from=${ago(10)}&to=${today}`);
    expect(summary.statusCode, summary.body).toBe(200);
    const body = summary.json();
    expect(body).toMatchObject({ usedGb: 498, capacityGb: 1000, readings: 9, missed: 1 });
    expect(body.volumes[0]).toMatchObject({ percent: 49.8, level: "ok", day: ago(1) });
    expect(body.volumes[0].perDayGb).toBeCloseTo(2);
    expect([250, 251]).toContain(body.volumes[0].daysLeft);

    const run = async (source: string) => {
      const res = await as(admin, "POST", "/reports/run", {
        definition: {
          source,
          range: "custom",
          from: `${ago(10)}T00:00:00.000Z`,
          to: `${addDays(today, 1)}T00:00:00.000Z`,
          grouping: "none",
          filters: {},
        },
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json().groups[0].rows.map((r: { cells: object }) => r.cells);
    };
    expect(await run("storage_log_daily")).toHaveLength(9);
    expect((await run("storage_log_usage"))[0]).toMatchObject({
      device: "NAS-1",
      volume: "Volume 1",
      used: "498 GB",
      free: "502 GB",
      percentFull: "49.8%",
      level: "OK",
    });
    expect((await run("storage_log_growth"))[0]).toMatchObject({
      grew: "+18 GB",
      growthPerDay: "+2 GB",
    });
    expect((await run("storage_log_forecast"))[0].daysLeft).toBe(String(body.volumes[0].daysLeft));
    expect(await run("storage_log_missed")).toHaveLength(1);
  });

  it("reminds once a day, and only while something is left", async () => {
    await saveDailyLogSettings(COMPANY, "storage", { days: EVERY_DAY, remindAt: 0 });
    await runStorageLogReminders();
    await runStorageLogReminders();
    expect((await queued("storage-log.missing")).map((n) => n.title)).toEqual([
      "NAS-1 Volume 1 has no storage figure for today",
    ]);
  });
});
