// Author: Brijesh Dave <https://github.com/brijeshdave>
// The daily sheet end to end: what is refused, who may change what, and that the
// graphs, the reports and the cartridge module all see one series.
import { type DailyLogSettings, PARTS_MODULE, addDays, printsByDay } from "@reportly/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { API_PREFIX, buildApp } from "@/core/app.js";
import { resetSuperadmin } from "@/core/auth/reset-superadmin.js";
import { saveDailyLogSettings } from "@/core/daily-log.js";
import { db } from "@/core/db/index.js";
import {
  departments,
  departmentUsers,
  deviceMeterReadings,
  devices,
  deviceTypes,
  groupRoles,
  groupUsers,
  groups,
  locations,
  partModelCompatibility,
  partModels,
  partPlacements,
  parts,
  printLogPrinters,
  roles,
  users,
} from "@/core/db/schema.js";
import { getNotificationQueue } from "@/core/queue/notifications.js";
import { setCompanySetting } from "@/core/settings/service.js";
import { startOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";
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
const filterOn = (field: string, value: string) =>
  encodeURIComponent(JSON.stringify([{ field, op: "contains", value }]));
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

    // Recording is not enough to say a counter started again.
    const entries = [
      { deviceId: laser, pages: 9, reset: true },
      { deviceId: label, pages: 50 },
    ];
    const denied = await save(recorder, today, ...entries);
    expect(denied.json().error.fields[laser]).toContain("allowed to reset counters");
    const reset = await save(admin, today, ...entries);
    expect(reset.statusCode, reset.body).toBe(200);
  });

  it("lets somebody fix their own slip for an hour, and nobody else's", async () => {
    await save(recorder, today, { deviceId: laser, pages: 100 });
    expect((await save(recorder, today, { deviceId: laser, pages: 110 })).statusCode).toBe(200);
    const mine = async (cookie = recorder) =>
      (await as(cookie, "GET", "/print-log/sheet"))
        .json()
        .rows.find((r: { deviceId: string }) => r.deviceId === laser).reading;
    const { enteredAt, editable, editableUntil } = await mine();
    expect(editable).toBe(true);
    expect(Date.parse(editableUntil) - Date.parse(enteredAt)).toBe(3_600_000);

    await save(admin, today, { deviceId: label, pages: 5 });
    const others = await save(recorder, today, { deviceId: label, pages: 6 });
    expect(others.json().error.fields[label]).toContain("no longer be changed");

    // Having corrected it does not start the hour again.
    await db.update(deviceMeterReadings).set({ createdAt: new Date(Date.now() - 61 * 60_000) });
    const late = await save(recorder, today, { deviceId: laser, pages: 111 });
    expect(late.json().error.fields[laser]).toContain("no longer be changed");
    expect(await mine()).toMatchObject({ pages: 110, editable: false, editableUntil: null });
    expect(await mine(admin)).toMatchObject({ editable: true, editableUntil: null });
    expect((await save(admin, today, { deviceId: laser, pages: 111 })).statusCode).toBe(200);
  });

  it("sets a counter to any number, counts from it, and keeps what it was", async () => {
    await as(admin, "PATCH", `/devices/${laser}`, { model: "HP LaserJet M1005" });
    const set = (cookie: string, pages: number, note?: string) =>
      as(cookie, "POST", `/print-log/printers/${laser}/counter`, { pages, note });
    const row = (res: { json: () => { rows: { deviceId: string }[] } }) =>
      res.json().rows.find((r) => r.deviceId === laser);
    await save(admin, ago(1), { deviceId: laser, pages: 114_381 });
    await save(admin, today, { deviceId: laser, pages: 114_400 });
    expect((await set(recorder, 2000)).statusCode).toBe(403);

    // Lower, then higher, and both after the day had its own counter.
    const lower = await set(admin, 2000, "Wrong line read");
    expect(lower.statusCode, lower.body).toBe(200);
    expect(row(lower)).toMatchObject({
      model: "HP LaserJet M1005",
      reading: { pages: 114_400 },
      counterSet: { from: 114_400, to: 2000, note: "Wrong line read" },
    });
    expect(row(await set(admin, 50_000))).toMatchObject({
      counterSet: { from: 2000, to: 50_000 },
    });

    // The steps to 2,000 and 50,000 are pages nobody printed.
    const run = async (source: string) =>
      (
        await as(admin, "POST", "/reports/run", {
          definition: { source, range: "this_month", grouping: "none", filters: {} },
        })
      ).json();
    const entries = JSON.stringify(await run("print_log_entries"));
    expect(entries).toContain("Counter set from 114,400 to 2,000");
    expect(entries).toContain("Counter set from 2,000 to 50,000");
    const series = [
      ...(await db
        .select()
        .from(deviceMeterReadings)
        .where(eq(deviceMeterReadings.deviceId, laser))),
    ].sort((a, b) => +a.createdAt - +b.createdAt);
    const days = printsByDay([
      ...series,
      { pages: 50_030, source: "daily", logDay: addDays(today, 1) },
    ]);
    expect(days.map((d) => d.pages)).toEqual([null, 19, 30]);

    const device = await as(admin, "GET", `/devices?filters=${filterOn("model", "M1005")}`);
    expect(device.json().data.map((d: { id: string }) => d.id)).toEqual([laser]);
  });

  it("makes the setting the day's counter when the day has none", async () => {
    const res = await as(admin, "POST", `/print-log/printers/${label}/counter`, { pages: 700 });
    const row = res.json().rows.find((r: { deviceId: string }) => r.deviceId === label);
    expect(row).toMatchObject({ reading: { pages: 700 }, counterSet: { from: null, to: 700 } });
    const gone = await as(admin, "POST", `/print-log/printers/${COMPANY}/counter`, { pages: 1 });
    expect(gone.statusCode).toBe(404);
  });

  it("stops counting a cartridge that was in when the counter was set", async () => {
    const [model] = await db
      .insert(partModels)
      .values({ companyId: COMPANY, name: "88A" })
      .returning();
    const [part] = await db
      .insert(parts)
      .values({ companyId: COMPANY, partModelId: model!.id, identifier: "C-1" })
      .returning();
    await save(admin, today, { deviceId: laser, pages: 1000 });
    const [tour] = await db
      .insert(partPlacements)
      .values({ companyId: COMPANY, partId: part!.id, deviceId: laser, meterStart: 1000 })
      .returning();
    const start = async () =>
      (await db.select().from(partPlacements).where(eq(partPlacements.id, tour!.id)))[0]!
        .meterStart;
    const url = `/print-log/printers/${laser}/counter`;
    await as(admin, "POST", url, { pages: 1000 });
    expect(await start()).toBe(1000);
    await as(admin, "POST", url, { pages: 60_000 });
    expect(await start()).toBeNull();
  });

  it("takes the time from the setup, from not at all to the rest of the day", async () => {
    const allow = async (editMinutes: number | null) => {
      const settings = { days: [1, 2, 3, 4, 5, 6, 7], remindAt: null, editMinutes };
      expect((await as(admin, "PUT", "/print-log/settings", settings)).statusCode).toBe(200);
    };
    await allow(0);
    await save(recorder, today, { deviceId: laser, pages: 100 });
    expect((await save(recorder, today, { deviceId: laser, pages: 101 })).statusCode).toBe(400);
    await allow(null);
    expect((await save(recorder, today, { deviceId: laser, pages: 101 })).statusCode).toBe(200);
    await db.update(deviceMeterReadings).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) });
    expect((await save(recorder, today, { deviceId: laser, pages: 102 })).statusCode).toBe(400);
  });

  it("opens an old day to fill in only a week back", async () => {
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

    const totalOf = (rows: { pages: string }[]) =>
      rows.reduce((sum, m) => sum + (Number(m.pages.replace(/,/g, "")) || 0), 0);
    expect(totalOf(await run("print_log_weekly"))).toBe(505);
    const days = await run("print_log_days");
    expect(totalOf(days)).toBe(505);
    expect(days.reduce((sum: number, d: { missed: string }) => sum + Number(d.missed), 0)).toBe(7);
    const every = await run("print_log_entries");
    expect(every.map((e: { pages: string }) => e.pages)).toEqual(["5", "200", "300"]);
    expect(every[0]).toMatchObject({ kind: "Daily sheet", readBy: expect.stringMatching(/./) });
    // All three were typed today for days gone by.
    expect(await run("print_log_people")).toMatchObject([{ entries: "3", late: "3", resets: "0" }]);
  });

  describe("one entry a day", () => {
    /** A cartridge that fits the laser, ready to go in. */
    async function cartridge(identifier: string): Promise<string> {
      const [part] = await db
        .insert(parts)
        .values({ companyId: COMPANY, partModelId: model, identifier, status: "ready" })
        .returning();
      return part!.id;
    }
    let model: string;
    beforeEach(async () => {
      await setCompanySetting(PARTS_MODULE, COMPANY, { enabled: true, failureWindowDays: 14 });
      const [department] = await db.select().from(departments);
      const [type] = await db
        .insert(deviceTypes)
        .values({ departmentId: department!.id, name: "Laser printer" })
        .returning();
      await db.update(devices).set({ typeId: type!.id }).where(eq(devices.id, laser));
      const [made] = await db
        .insert(partModels)
        .values({ companyId: COMPANY, name: "12A" })
        .returning();
      model = made!.id;
      await db
        .insert(partModelCompatibility)
        .values({ partModelId: model, deviceTypeId: type!.id });
    });
    const rowOf = async (deviceId: string) =>
      (await as(admin, "GET", "/print-log/sheet"))
        .json()
        .rows.find((r: { deviceId: string }) => r.deviceId === deviceId);
    const readings = () => db.select().from(deviceMeterReadings);
    const deploy = (id: string, meterStart: number) =>
      as(admin, "POST", `/parts/${id}/deploy`, { deviceId: laser, meterStart });

    it("counts a cartridge change as the day's counter, and says who and where", async () => {
      expect((await deploy(await cartridge("C1"), 700)).statusCode).toBe(200);
      expect((await rowOf(laser)).reading).toMatchObject({ pages: 700, source: "install" });
      await as(admin, "POST", `/devices/${label}/meter`, { pages: 40 });
      expect((await rowOf(label)).reading).toMatchObject({ pages: 40, source: "manual" });
      expect(await readings()).toHaveLength(2);
    });

    it("rests a cartridge change on the counter already typed today", async () => {
      await save(recorder, today, { deviceId: laser, pages: 700 });
      const meter = (await as(admin, "GET", `/devices/${laser}/meter`)).json();
      expect(meter.today).toMatchObject({ pages: 700, source: "daily", readByName: "Recorder" });
      const [first, second] = [await cartridge("C1"), await cartridge("C2")];
      await deploy(first, 700);
      await as(admin, "POST", `/parts/${first}/return`, { outcome: "ok", meterEnd: 700 });
      await deploy(second, 700);
      expect(await readings()).toHaveLength(1);

      // Put right once, it is right on the sheet and on every tour.
      expect((await save(admin, today, { deviceId: laser, pages: 720 })).statusCode).toBe(200);
      const tours = await db.select().from(partPlacements).orderBy(partPlacements.createdAt);
      expect(tours.map((t) => [t.meterStart, t.meterEnd])).toEqual([
        [720, 720],
        [720, null],
      ]);
      const { reading } = await rowOf(laser);
      expect(reading).toMatchObject({ readByName: "Recorder" });
      expect(reading.correctedByName).toBeTruthy();

      // Not one to throw away while a cartridge's count depends on it.
      expect((await as(admin, "DELETE", `/print-log/readings/${reading.id}`)).statusCode).toBe(409);
    });

    it("keeps a higher number read at a change later the same day as its own", async () => {
      await save(recorder, today, { deviceId: laser, pages: 700 });
      await deploy(await cartridge("C1"), 760);
      expect(await readings()).toHaveLength(2);
      expect((await rowOf(laser)).reading.pages).toBe(700);
    });

    it("clearing a tour's counter leaves the day's entry alone", async () => {
      await save(recorder, today, { deviceId: laser, pages: 700 });
      const part = await cartridge("C1");
      await deploy(part, 700);
      await as(admin, "POST", `/parts/${part}/return`, { outcome: "ok", meterEnd: 900 });
      const [tour] = await db.select().from(partPlacements);
      const url = `/parts/${part}/tours/${tour!.id}`;
      expect((await as(admin, "PATCH", url, { meterStart: null })).statusCode).toBe(200);
      expect((await rowOf(laser)).reading.pages).toBe(700);
    });

    it("cannot be changed late by way of the cartridge either", async () => {
      await save(recorder, today, { deviceId: laser, pages: 700 });
      const part = await cartridge("C1");
      await deploy(part, 700);
      await as(admin, "POST", `/parts/${part}/return`, { outcome: "ok", meterEnd: 900 });
      const [tour] = await db.select().from(partPlacements);
      const url = `/parts/${part}/tours/${tour!.id}`;

      // The recorder looks after cartridges too, but may not correct readings.
      const [group] = await db.select().from(groups).where(eq(groups.name, "Recorders"));
      const [keeper] = await db.select().from(roles).where(eq(roles.name, "Cartridge admin"));
      await db.insert(groupRoles).values({ groupId: group!.id, roleId: keeper!.id });
      await db.update(deviceMeterReadings).set({ createdAt: new Date(Date.now() - 61 * 60_000) });
      const refused = await as(recorder, "PATCH", url, { meterStart: 650 });
      expect(refused.statusCode, refused.body).toBe(403);
      expect(refused.json().error.fields.meterStart).toContain("no longer be changed");
      expect((await rowOf(laser)).reading.pages).toBe(700);
      // Sent along unchanged, it is not a change.
      const same = await as(recorder, "PATCH", url, { meterStart: 700 });
      expect(same.statusCode, same.body).toBe(200);
      expect((await as(admin, "PATCH", url, { meterStart: 650 })).statusCode).toBe(200);
    });

    it("needs the right to reset wherever a lower number is typed", async () => {
      await save(admin, today, { deviceId: laser, pages: 700 });
      const [group] = await db.select().from(groups).where(eq(groups.name, "Recorders"));
      const [technician] = await db
        .select()
        .from(roles)
        .where(eq(roles.name, "Cartridge technician"));
      await db.insert(groupRoles).values({ groupId: group!.id, roleId: technician!.id });
      const lower = { pages: 5, meterReset: true };
      const panel = await as(recorder, "POST", `/devices/${laser}/meter`, lower);
      expect(panel.statusCode, panel.body).toBe(403);
      const change = await as(recorder, "POST", `/parts/${await cartridge("C1")}/deploy`, {
        deviceId: laser,
        meterStart: 5,
        meterReset: true,
      });
      expect(change.statusCode, change.body).toBe(403);
      expect((await as(admin, "POST", `/devices/${laser}/meter`, lower)).statusCode).toBe(201);
    });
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
    expect((await as(recorder, "GET", "/print-log/settings")).json()).toMatchObject(settings);
    await save(recorder, today, { deviceId: laser, pages: 1 }, { deviceId: label, pages: 1 });
    await getNotificationQueue().drain(true);
    await runPrintLogReminders();
    expect(await getNotificationQueue().getWaitingCount()).toBe(0);
  });

  it("goes up a step at a time: the recorders, the site's manager, then the head", async () => {
    const [site] = await db.select().from(locations).where(eq(locations.name, "Headquarters"));
    const [recorderUser] = await db.select().from(users).where(eq(users.name, "Recorder"));
    const [adminUser] = await db
      .select()
      .from(users)
      .where(eq(users.email, "admin@reportly.local"));
    const [department] = await db.select().from(departments);
    await db.update(devices).set({ locationId: site!.id }).where(eq(devices.id, laser));
    await db.insert(departmentUsers).values({
      departmentId: department!.id,
      userId: recorderUser!.id,
      rank: "hod",
    });
    const managed = await as(admin, "PATCH", `/locations/${site!.id}`, {
      managerIds: [recorderUser!.id],
    });
    expect(managed.statusCode, managed.body).toBe(200);
    expect(managed.json().managers).toEqual([{ id: recorderUser!.id, name: "Recorder" }]);
    const outsider = await as(admin, "PATCH", `/locations/${site!.id}`, { managerIds: ["nobody"] });
    expect(outsider.statusCode).toBe(400);

    const settings = {
      days: [1, 2, 3, 4, 5, 6, 7],
      remindAt: 9,
      managerAfter: 2,
      headAfter: 3,
      headDepartmentId: department!.id,
    };
    const late = await as(admin, "PUT", "/print-log/settings", { ...settings, remindAt: 20 });
    expect(late.json().error.fields.headAfter).toContain("midnight");
    expect((await as(admin, "PUT", "/print-log/settings", settings)).statusCode).toBe(200);

    const timeZone = await timezoneFor(COMPANY);
    const at = (hour: number) =>
      new Date(startOfDayIn(today, timeZone).getTime() + hour * 3_600_000 + 60_000);
    const sent = async (hour: number) => {
      await getNotificationQueue().drain(true);
      await runPrintLogReminders(at(hour));
      const jobs = await getNotificationQueue().getJobs(["waiting", "delayed"]);
      return jobs.map((j) => [j.data.type, j.data.userIds, j.data.title]).sort();
    };
    expect(await sent(8)).toEqual([]);
    expect(await sent(9)).toEqual([
      [
        "print-log.missing",
        expect.arrayContaining([recorderUser!.id]),
        "2 printers have no counter for today",
      ],
    ]);
    expect(await sent(10)).toEqual([]);
    // The label printer has no site, so the administrators hear about that one.
    expect(await sent(11)).toEqual([
      ["print-log.overdue", [adminUser!.id], "Label still has no counter for today"],
      ["print-log.overdue", [recorderUser!.id], "Laser still has no counter for today"],
    ]);
    await save(admin, today, { deviceId: label, pages: 3 });
    expect(await sent(14)).toEqual([
      ["print-log.escalated", [recorderUser!.id], "Laser still has no counter for today"],
    ]);
    expect(await sent(15)).toEqual([]);
  });

  it("does not tell everybody at once after an outage, or anybody once all are read", async () => {
    await saveDailyLogSettings(COMPANY, "print", {
      ...{ days: [1, 2, 3, 4, 5, 6, 7], remindAt: 0 },
      ...{ managerAfter: 1, headAfter: null, headDepartmentId: null },
    } as DailyLogSettings);
    const types = async () => {
      const jobs = await getNotificationQueue().getJobs(["waiting", "delayed"]);
      return [...new Set(jobs.map((j) => j.data.type))];
    };
    const late = new Date(startOfDayIn(today, await timezoneFor(COMPANY)).getTime() + 80_000_000);
    await getNotificationQueue().drain(true);
    await runPrintLogReminders(late);
    expect(await types()).toEqual(["print-log.missing"]);
    await getNotificationQueue().drain(true);
    await save(admin, today, { deviceId: laser, pages: 1 }, { deviceId: label, pages: 1 });
    await runPrintLogReminders(late);
    expect(await types()).toEqual([]);
  });
});
