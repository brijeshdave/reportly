// Author: Brijesh Dave <https://github.com/brijeshdave>
// The daily sheet end to end: what is refused, who may change what, and that the
// graphs, the reports and the cartridge module all see one series.
import { PARTS_MODULE, addDays } from "@reportly/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { API_PREFIX, buildApp } from "@/core/app.js";
import { resetSuperadmin } from "@/core/auth/reset-superadmin.js";
import { saveDailyLogSettings } from "@/core/daily-log.js";
import { db } from "@/core/db/index.js";
import {
  deviceMeterReadings,
  groupRoles,
  groupUsers,
  groups,
  printLogPrinters,
  roles,
  users,
} from "@/core/db/schema.js";
import { getNotificationQueue } from "@/core/queue/notifications.js";
import { setCompanySetting } from "@/core/settings/service.js";
import { todayFor } from "@/core/timezone.js";
import { runPrintLogReminders } from "@/features/print-log/service.js";
import { resetDb } from "../../../../test/reset-db.js";

const COMPANY = "11111111-1111-1111-1111-111111111111";
const PASSWORD = "Str0ng!Passw0rd-77";

let app: Awaited<ReturnType<typeof buildApp>>;
let admin: string;
let recorder: string;
let today: string;
let laser: string;
let label: string;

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

beforeEach(async () => {
  await resetDb();
  admin = await signIn("admin@reportly.local", await resetSuperadmin());
  await as(admin, "PUT", `/companies/${COMPANY}/features/printLog`, { enabled: true });
  today = await todayFor(COMPANY);

  const device = async (name: string) =>
    (await as(admin, "POST", "/devices", { name })).json().id as string;
  laser = await device("Laser");
  label = await device("Label");
  const added = await as(admin, "POST", "/print-log/printers", { deviceIds: [laser, label] });
  expect(added.json(), added.body).toEqual({ added: 2 });
  // As if they had been on the log for a while, so past days can be missed.
  await db.update(printLogPrinters).set({ since: addDays(today, -40) });

  const created = await as(admin, "POST", "/users", {
    name: "Recorder",
    email: "recorder@reportly.test",
    username: "recorder",
    password: PASSWORD,
  });
  expect(created.statusCode, created.body).toBe(201);
  const [user] = await db
    .update(users)
    .set({ emailVerified: true, mustChangePassword: false })
    .where(eq(users.email, "recorder@reportly.test"))
    .returning({ id: users.id });
  await as(admin, "PUT", `/users/${user!.id}/companies`, { ids: [COMPANY] });
  const [group] = await db.insert(groups).values({ name: "Recorders" }).returning();
  const [role] = await db.select().from(roles).where(eq(roles.name, "Print log editor"));
  await db.insert(groupRoles).values({ groupId: group!.id, roleId: role!.id });
  await db.insert(groupUsers).values({ groupId: group!.id, userId: user!.id });
  recorder = await signIn("recorder@reportly.test", PASSWORD);
});

const save = (
  cookie: string,
  day: string,
  ...entries: { deviceId: string; pages: number; reset?: boolean }[]
) => as(cookie, "PUT", `/print-log/sheet/${day}`, { entries });
const ago = (days: number) => addDays(today, -days);

describe("print log", () => {
  it("is not there for a company that has it off", async () => {
    await as(admin, "PUT", `/companies/${COMPANY}/features/printLog`, { enabled: false });
    expect((await as(admin, "GET", "/print-log/sheet")).statusCode).toBe(404);
    const report = await as(admin, "POST", "/reports/run", {
      definition: { source: "print_log_daily", range: "this_month", grouping: "none", filters: {} },
    });
    expect(report.statusCode).toBe(404);
  });

  it("saves a sheet whole or not at all, and names the printer at fault", async () => {
    expect((await save(recorder, ago(1), { deviceId: laser, pages: 1000 })).statusCode).toBe(200);
    const refused = await save(
      recorder,
      today,
      { deviceId: laser, pages: 900 },
      { deviceId: label, pages: 50 },
    );
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error.fields[laser]).toContain("Lower than the last reading of 1,000");
    expect(refused.json().error.fields[label]).toBeUndefined();
    const sheet = (await as(recorder, "GET", "/print-log/sheet")).json();
    expect(sheet.rows.every((r: { reading: unknown }) => r.reading === null)).toBe(true);

    const reset = await save(
      recorder,
      today,
      { deviceId: laser, pages: 9, reset: true },
      { deviceId: label, pages: 50 },
    );
    expect(reset.statusCode, reset.body).toBe(200);
  });

  it("lets somebody fix their own slip today, and nobody else's or an older one", async () => {
    await save(recorder, today, { deviceId: laser, pages: 100 });
    expect((await save(recorder, today, { deviceId: laser, pages: 110 })).statusCode).toBe(200);

    await save(admin, today, { deviceId: label, pages: 5 });
    const others = await save(recorder, today, { deviceId: label, pages: 6 });
    expect(others.json().error.fields[label]).toContain("Already recorded");

    await save(recorder, ago(2), { deviceId: laser, pages: 40 });
    const older = await save(recorder, ago(2), { deviceId: laser, pages: 41 });
    expect(older.json().error.fields[laser]).toContain("Already recorded");
    expect((await save(admin, ago(2), { deviceId: laser, pages: 41 })).statusCode).toBe(200);

    expect((await save(recorder, ago(30), { deviceId: laser, pages: 1 })).statusCode).toBe(403);
    expect((await save(admin, addDays(today, 1), { deviceId: laser, pages: 999 })).statusCode).toBe(
      400,
    );
  });

  it("puts a day filled in later where it belongs, and checks both sides of it", async () => {
    await save(admin, ago(5), { deviceId: laser, pages: 100 });
    await save(admin, ago(1), { deviceId: laser, pages: 500 });
    const above = await save(admin, ago(3), { deviceId: laser, pages: 600 });
    expect(above.json().error.fields[laser]).toContain("Higher than the 500");
    expect((await save(admin, ago(3), { deviceId: laser, pages: 300 })).statusCode).toBe(200);
    const sheet = (await as(admin, "GET", `/print-log/sheet?day=${ago(1)}`)).json();
    const row = sheet.rows.find((r: { deviceId: string }) => r.deviceId === laser);
    expect(row.previous).toEqual({ pages: 300, day: ago(3) });
  });

  it("agrees between the graphs and every report", async () => {
    await saveDailyLogSettings(COMPANY, "print", { days: [1, 2, 3, 4, 5, 6, 7], remindAt: null });
    await save(admin, ago(6), { deviceId: laser, pages: 1000 }, { deviceId: label, pages: 10 });
    await save(admin, ago(5), { deviceId: laser, pages: 1200 }, { deviceId: label, pages: 15 });
    await save(admin, ago(2), { deviceId: laser, pages: 1500 });

    const from = ago(5);
    const summary = await as(admin, "GET", `/print-log/summary?from=${from}&to=${today}`);
    expect(summary.statusCode, summary.body).toBe(200);
    expect(summary.json()).toMatchObject({
      pages: 505,
      printers: 2,
      readings: 3,
      // Laser on three days, label on four. Today is not over, so it is not missed.
      missed: 7,
      daily: [
        { label: ago(5), value: 205 },
        { label: ago(2), value: 300 },
      ],
      byPrinter: [
        { label: "Laser", value: 500 },
        { label: "Label", value: 5 },
      ],
    });

    const run = async (source: string) => {
      const res = await as(admin, "POST", "/reports/run", {
        definition: {
          source,
          range: "custom",
          from: `${from}T00:00:00.000Z`,
          to: `${addDays(today, 1)}T00:00:00.000Z`,
          grouping: "none",
          filters: {},
        },
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json().groups[0].rows.map((r: { cells: object }) => r.cells);
    };
    const printers = await run("print_log_printers");
    expect(printers[0]).toMatchObject({ printer: "Laser", pages: "500", pagesPerDay: "125" });
    expect(await run("print_log_daily")).toHaveLength(3);
    expect((await run("print_log_daily"))[2]).toMatchObject({ pages: "300", days: "3" });
    expect((await run("print_log_places"))[0]).toMatchObject({ pages: "505", share: "100.0%" });
    expect(await run("print_log_missed")).toHaveLength(7);
    const months = await run("print_log_monthly");
    const total = months.reduce(
      (sum: number, m: { pages: string }) => sum + Number(m.pages.replace(/,/g, "")),
      0,
    );
    expect(total).toBe(505);
  });

  it("shares one counter with the cartridge module", async () => {
    await setCompanySetting(PARTS_MODULE, COMPANY, { enabled: true, failureWindowDays: 14 });
    await save(admin, ago(1), { deviceId: laser, pages: 700 });
    const meter = await as(admin, "GET", `/devices/${laser}/meter`);
    expect(meter.statusCode, meter.body).toBe(200);
    expect(meter.json().last).toMatchObject({ pages: 700, source: "daily" });
  });

  it("keeps the readings of a printer taken off the log", async () => {
    await save(admin, today, { deviceId: laser, pages: 700 });
    expect((await as(recorder, "DELETE", `/print-log/printers/${laser}`)).statusCode).toBe(403);
    expect((await as(admin, "DELETE", `/print-log/printers/${laser}`)).statusCode).toBe(204);
    expect((await as(admin, "GET", "/print-log/printers")).json()).toHaveLength(1);
    expect(await db.select().from(deviceMeterReadings)).toHaveLength(1);
  });

  it("reminds the people who read printers once a day, and only when some are left", async () => {
    await saveDailyLogSettings(COMPANY, "print", { days: [1, 2, 3, 4, 5, 6, 7], remindAt: 0 });
    const queued = async () =>
      (await getNotificationQueue().getJobs(["waiting", "delayed"])).filter(
        (job) => job.data.type === "print-log.missing",
      );
    await getNotificationQueue().drain(true);
    await runPrintLogReminders();
    const [job, ...others] = await queued();
    expect(job?.data.title).toBe("2 printers have no counter for today");
    expect(others).toEqual([]);
    await runPrintLogReminders();
    expect(await queued()).toHaveLength(1);
  });

  it("does not remind anybody once every printer is read", async () => {
    const settings = { days: [1, 2, 3, 4, 5, 6, 7], remindAt: 0 };
    const saved = await as(admin, "PUT", "/print-log/settings", settings);
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await as(recorder, "GET", "/print-log/settings")).json()).toEqual(settings);
    await save(recorder, today, { deviceId: laser, pages: 1 }, { deviceId: label, pages: 1 });
    await getNotificationQueue().drain(true);
    await runPrintLogReminders();
    expect(await getNotificationQueue().getWaitingCount()).toBe(0);
  });
});
