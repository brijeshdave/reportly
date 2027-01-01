// Author: Brijesh Dave <https://github.com/brijeshdave>
// The sync end to end, against a stand-in Snipe-IT that only answers GET.
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { DEFAULT_SYNC_MAP } from "@reportly/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { API_PREFIX, buildApp } from "@/core/app.js";
import { resetSuperadmin } from "@/core/auth/reset-superadmin.js";
import { db } from "@/core/db/index.js";
import {
  departments,
  deviceMeterReadings,
  deviceSyncConnections,
  deviceSyncRuns,
  deviceTypes,
  devices,
  partModelCompatibility,
  partModels,
} from "@/core/db/schema.js";
import { closeDeviceSyncQueue, getDeviceSyncQueue } from "@/core/queue/device-sync.js";
import { runSync, startDueSyncs } from "@/features/device-sync/service.js";
import { resetDb } from "../../../../test/reset-db.js";

const COMPANY = "11111111-1111-1111-1111-111111111111";
const TOKEN = "snipe-token-do-not-leak";

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie: string;
let snipe: Server;
let baseUrl: string;
let assets: Record<string, unknown>[] = [];
/** What the stand-in claims to hold, when a test wants it to lie. */
let claimedTotal: number | null = null;
let methods: Set<string>;

const hardware = (id: number, tag: string, name: string, extra: object = {}) => ({
  id,
  name,
  asset_tag: tag,
  serial: `S-${id}`,
  status_label: { name: "Ready", status_type: "deployable" },
  custom_fields: [],
  ...extra,
});

beforeAll(async () => {
  snipe = createServer((req, res) => {
    methods.add(req.method ?? "");
    const url = new URL(req.url ?? "/", "http://x");
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.writeHead(401).end("<html>secret page</html>");
      return;
    }
    const rows = url.pathname === "/api/v1/hardware" ? assets : [];
    const offset = Number(url.searchParams.get("offset"));
    const limit = Number(url.searchParams.get("limit"));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        total: claimedTotal ?? rows.length,
        rows: rows.slice(offset, offset + limit),
      }),
    );
  });
  await new Promise<void>((done) => snipe.listen(0, "127.0.0.1", done));
  baseUrl = `http://127.0.0.1:${(snipe.address() as AddressInfo).port}`;
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await closeDeviceSyncQueue();
  await app.close();
  await new Promise((done) => snipe.close(done));
});

function inject(method: string, url: string, payload?: unknown) {
  return app.inject({
    method: method as "GET",
    url: `${API_PREFIX}${url}`,
    headers: { cookie, "x-company-id": COMPANY },
    payload: payload as object,
  });
}

const settings = (over: object = {}) => ({
  baseUrl,
  token: TOKEN,
  fieldMap: DEFAULT_SYNC_MAP,
  ...over,
});

beforeEach(async () => {
  await resetDb();
  await getDeviceSyncQueue().obliterate({ force: true });
  assets = [];
  claimedTotal = null;
  methods = new Set();
  const password = await resetSuperadmin();
  const res = await app.inject({
    method: "POST",
    url: `${API_PREFIX}/auth/sign-in/email`,
    payload: { email: "admin@reportly.local", password },
  });
  const raw = res.headers["set-cookie"];
  cookie = (Array.isArray(raw) ? raw : [String(raw)]).map((c) => c.split(";")[0]).join("; ");
  await inject("PUT", `/companies/${COMPANY}/features/deviceSync`, { enabled: true });
  const saved = await inject("PUT", "/device-sync", settings());
  expect(saved.statusCode, saved.body).toBe(200);
});

const preview = async (removeOthers = false) => {
  const res = await inject("POST", "/device-sync/preview", { removeOthers });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
};
const apply = (id: string) => inject("POST", `/device-sync/runs/${id}/apply`);
const byTag = async (tag: string) =>
  (await db.select().from(devices).where(eq(devices.assetTag, tag)))[0];

const waiting = () => getDeviceSyncQueue().getJobs(["waiting"]);
/** What the worker does, which tests do not start. */
async function finishJobs() {
  for (const job of await waiting()) {
    await runSync(job.data);
    await job.remove();
  }
}

describe("device sync", () => {
  it("fills the model, even from a setup saved before there was one", async () => {
    await inject("POST", "/devices", { name: "P", assetTag: "T-1" });
    const { model: _model, ...older } = DEFAULT_SYNC_MAP;
    expect((await inject("PUT", "/device-sync", settings({ fieldMap: older }))).statusCode).toBe(
      200,
    );
    assets = [hardware(1, "T-1", "P", { model: { id: 1, name: "HP LaserJet M1005" } })];
    await apply((await preview()).id);
    expect((await byTag("T-1"))?.model).toBe("HP LaserJet M1005");
  });

  it("is not there for a company that has it off", async () => {
    await inject("PUT", `/companies/${COMPANY}/features/deviceSync`, { enabled: false });
    expect((await inject("GET", "/device-sync")).statusCode).toBe(404);
    expect((await inject("POST", "/device-sync/preview", {})).statusCode).toBe(404);
  });

  it("keeps the token out of every answer and out of the table", async () => {
    expect((await inject("GET", "/device-sync")).body).not.toContain(TOKEN);
    const [row] = await db.select().from(deviceSyncConnections);
    expect(JSON.stringify(row)).not.toContain(TOKEN);

    // And will not carry it to another address.
    const moved = await inject("PUT", "/device-sync", {
      ...settings({ baseUrl: "http://elsewhere.example" }),
      token: undefined,
    });
    expect(moved.statusCode).toBe(400);
  });

  it("previews without changing anything, applies exactly that, and undoes it", async () => {
    await inject("POST", "/devices", { name: "Old name", assetTag: "T-1" });
    assets = [hardware(1, "T-1", "New name"), hardware(2, "T-2", "Brand new")];

    const run = await preview();
    expect(run.counts).toMatchObject({ create: 1, update: 1 });
    expect((await byTag("T-1"))?.name).toBe("Old name");
    expect(await byTag("T-2")).toBeUndefined();

    const applied = await apply(run.id);
    expect(applied.statusCode, applied.body).toBe(200);
    expect((await byTag("T-1"))?.name).toBe("New name");
    expect((await byTag("T-2"))?.name).toBe("Brand new");
    expect((await apply(run.id)).statusCode).toBe(409);
    expect((await preview()).counts).toMatchObject({ create: 0, update: 0, unchanged: 2 });

    const undone = await inject("POST", `/device-sync/runs/${run.id}/restore`);
    expect(undone.json()).toEqual({ restored: 1, removed: 1, kept: 0 });
    expect((await byTag("T-1"))?.name).toBe("Old name");
    expect(await byTag("T-2")).toBeUndefined();
    expect([...methods]).toEqual(["GET"]);
  });

  it("makes the register Snipe-IT's, leaves counted printers be, and undoes all of it", async () => {
    const add = async (name: string, assetTag: string) =>
      (await inject("POST", "/devices", { name, assetTag })).json().id as string;
    const plain = await add("Plain", "OLD-1");
    const printer = await add("Printer", "OLD-2");
    await db
      .insert(deviceMeterReadings)
      .values({ companyId: COMPANY, deviceId: printer, pages: 10, source: "manual" });
    assets = [hardware(1, "T-1", "From Snipe")];

    const run = await preview(true);
    expect(run.counts).toMatchObject({ create: 1, remove: 1, missing: 0 });
    expect((await apply(run.id)).statusCode).toBe(200);
    expect(await byTag("OLD-1")).toBeUndefined();
    expect((await byTag("OLD-2"))?.status).toBe("active");
    expect(await db.select().from(deviceMeterReadings)).toHaveLength(1);

    const undone = await inject("POST", `/device-sync/runs/${run.id}/restore`);
    expect(undone.json()).toEqual({ restored: 1, removed: 1, kept: 0 });
    // The same record, not a lookalike: anything holding its id still finds it.
    expect((await byTag("OLD-1"))?.id).toBe(plain);
  });

  it("still opens a run made before the newer counts existed", async () => {
    assets = [hardware(1, "T-1", "From Snipe")];
    const { id } = await preview();
    const old = {
      fetched: 1,
      create: 1,
      update: 0,
      unchanged: 0,
      missing: 0,
      skip: 0,
      unmatched: 0,
    };
    await db.update(deviceSyncRuns).set({ counts: old }).where(eq(deviceSyncRuns.id, id));
    for (const url of ["/device-sync/runs", `/device-sync/runs/${id}`]) {
      const res = await inject("GET", url);
      expect(res.statusCode, res.body).toBe(200);
      const [run] = [res.json()].flat();
      expect(run.counts).toMatchObject({ create: 1, remove: 0, updateOnly: 0 });
    }
  });

  it("creates types from categories, which keep the cartridges their printers took", async () => {
    const [department] = await db
      .insert(departments)
      .values({ companyId: COMPANY, name: "Sync IT" })
      .returning();
    const [old] = await db
      .insert(deviceTypes)
      .values({ departmentId: department!.id, name: "Printers LaserJet", tracksDowntime: true })
      .returning();
    const [model] = await db
      .insert(partModels)
      .values({ companyId: COMPANY, name: "88A" })
      .returning();
    await db
      .insert(partModelCompatibility)
      .values({ partModelId: model!.id, deviceTypeId: old!.id });
    await inject("POST", "/devices", { name: "P", assetTag: "T-1", typeId: old!.id });
    await inject("PUT", "/device-sync", settings({ newTypesDepartmentId: department!.id }));
    assets = [hardware(1, "T-1", "P", { category: { id: 1, name: "Printers" } })];

    const run = await preview();
    const applied = await apply(run.id);
    expect(applied.statusCode, applied.body).toBe(200);
    const [made] = await db.select().from(deviceTypes).where(eq(deviceTypes.name, "Printers"));
    expect((await byTag("T-1"))?.typeId).toBe(made!.id);
    expect(made!.tracksDowntime).toBe(true);
    const fits = await db
      .select()
      .from(partModelCompatibility)
      .where(eq(partModelCompatibility.deviceTypeId, made!.id));
    expect(fits.map((f) => f.partModelId)).toEqual([model!.id]);
    expect((await preview()).counts.unchanged).toBe(1);

    await inject("POST", `/device-sync/runs/${run.id}/restore`);
    expect((await byTag("T-1"))?.typeId).toBe(old!.id);
  });

  it("refuses a preview made before the setup last changed", async () => {
    assets = [hardware(1, "T-1", "A")];
    const stale = await preview();
    await inject("PUT", "/device-sync", settings());
    const refused = await apply(stale.id);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toContain("Preview again");
    expect(await byTag("T-1")).toBeUndefined();
    expect((await apply((await preview()).id)).statusCode).toBe(200);
  });

  it("leaves a device alone if somebody edited it after the preview", async () => {
    const id = (await inject("POST", "/devices", { name: "Old", assetTag: "T-1" })).json().id;
    assets = [hardware(1, "T-1", "From Snipe"), hardware(2, "T-2", "Fine")];
    const run = await preview();
    await inject("PATCH", `/devices/${id}`, { name: "Edited by hand" });

    const items = (await apply(run.id)).json().items as { label: string; applied: boolean }[];
    expect(items.find((i) => i.label === "From Snipe")?.applied).toBe(false);
    expect((await byTag("T-1"))?.name).toBe("Edited by hand");
    expect((await byTag("T-2"))?.name).toBe("Fine");
  });

  it("does not undo work done since the sync", async () => {
    const id = (await inject("POST", "/devices", { name: "Old", assetTag: "T-1" })).json().id;
    assets = [hardware(1, "T-1", "From Snipe")];
    const run = await preview();
    await apply(run.id);
    await inject("PATCH", `/devices/${id}`, { name: "Later edit" });

    const undone = await inject("POST", `/device-sync/runs/${run.id}/restore`);
    expect(undone.json().kept).toBe(1);
    const after = await byTag("T-1");
    expect([after?.name, after?.identifier]).toEqual(["Later edit", null]);
  });

  it("reads every page, and refuses a register that stops short", async () => {
    assets = Array.from({ length: 501 }, (_, i) => hardware(i + 1, `T-${i + 1}`, `D ${i + 1}`));
    expect((await preview()).counts.create).toBe(501);

    claimedTotal = 900;
    const short = await inject("POST", "/device-sync/preview", {});
    expect(short.statusCode).toBe(502);
    expect(short.json().error.message).toMatch(/stopped before/i);
  });

  it("says the token was refused, without repeating the page it got", async () => {
    await inject("PUT", "/device-sync", settings({ token: "wrong" }));
    const res = await inject("POST", "/device-sync/preview", {});
    expect(res.json().error.message).toMatch(/refused the API token/i);
    expect(res.body).not.toContain("secret page");
  });

  const twenty = () =>
    Array.from({ length: 20 }, (_, i) => hardware(i + 1, `T-${i + 1}`, `D ${i + 1}`));
  const runs = async () =>
    (await inject("GET", "/device-sync/runs")).json() as { status: string }[];
  const config = async () => (await inject("GET", "/device-sync")).json();
  const after = (hours: number) => new Date(Date.now() + hours * 3_600_000);

  it("runs once a day, only after a first run by hand, and stops at a mass clear-out", async () => {
    const early = await inject("PUT", "/device-sync", settings({ dailyHour: 0 }));
    expect(early.statusCode).toBe(400);

    assets = twenty();
    await apply((await preview()).id);
    const daily = settings({ dailyHour: 0, missing: "deactivate" });
    expect((await inject("PUT", "/device-sync", daily)).statusCode).toBe(200);

    // A filter renamed over there looks exactly like every device leaving.
    assets = [];
    expect(await startDueSyncs()).toEqual({ started: 1 });
    await finishJobs();
    expect(await startDueSyncs()).toEqual({ started: 0 });
    expect((await byTag("T-1"))?.status).toBe("active");
    const failed = await db
      .select()
      .from(deviceSyncRuns)
      .where(eq(deviceSyncRuns.status, "failed"));
    expect(failed[0]?.error).toMatch(/too many/i);
  });

  it("takes only the intervals offered, and not together with a time of day", async () => {
    assets = twenty();
    await apply((await preview()).id);
    for (const everyHours of [1, 2, 4, 6, 12, 24]) {
      const res = await inject("PUT", "/device-sync", settings({ everyHours }));
      expect(res.statusCode, res.body).toBe(200);
    }
    for (const over of [{ everyHours: 3 }, { everyHours: 0 }, { everyHours: 4, dailyHour: 2 }]) {
      expect((await inject("PUT", "/device-sync", settings(over))).statusCode).toBe(400);
    }
  });

  it("runs again when the hours have passed, and lists only the runs with news", async () => {
    assets = twenty();
    await apply((await preview()).id);
    await inject("PUT", "/device-sync", settings({ everyHours: 4 }));

    expect(await startDueSyncs()).toEqual({ started: 1 });
    await finishJobs();
    expect(await runs()).toHaveLength(1);
    expect((await config()).lastCheckedAt).not.toBeNull();
    expect(await startDueSyncs(after(3.9))).toEqual({ started: 0 });

    assets[0] = hardware(1, "T-1", "Renamed");
    // The clock is never exact: a few seconds early still counts as four hours.
    expect(await startDueSyncs(after(3.999))).toEqual({ started: 1 });
    await finishJobs();
    expect((await byTag("T-1"))?.name).toBe("Renamed");
    expect(await runs()).toHaveLength(2);
  });

  it("starts no second sync until the one running has finished", async () => {
    assets = twenty();
    const first = await preview();
    expect((await inject("POST", "/device-sync/sync-now", {})).statusCode).toBe(400);
    await apply(first.id);
    await inject("PUT", "/device-sync", settings({ everyHours: 1 }));
    assets[0] = hardware(1, "T-1", "Renamed");

    const started = await inject("POST", "/device-sync/sync-now", {});
    expect(started.statusCode, started.body).toBe(202);
    expect(started.json().running).toBe(true);
    for (const url of ["sync-now", "preview", `runs/${first.id}/restore`]) {
      const res = await inject("POST", `/device-sync/${url}`, {});
      expect(res.statusCode).toBe(409);
      expect(res.json().error.message).toMatch(/already running/i);
    }
    expect(await startDueSyncs()).toEqual({ started: 0 });
    expect((await byTag("T-1"))?.name).toBe("D 1");

    const [job] = await waiting();
    await finishJobs();
    expect((await byTag("T-1"))?.name).toBe("Renamed");
    expect((await config()).running).toBe(false);
    // The queue handing the same job out twice does nothing the second time.
    assets[0] = hardware(1, "T-1", "Again");
    await runSync(job!.data);
    expect((await byTag("T-1"))?.name).toBe("Renamed");
    expect((await inject("POST", "/device-sync/sync-now", {})).statusCode).toBe(202);
  });

  it("gives up a place held by a sync that was cut off", async () => {
    assets = twenty();
    await apply((await preview()).id);
    await db
      .update(deviceSyncConnections)
      .set({ runningSince: new Date(Date.now() - 31 * 60_000) });
    expect((await config()).running).toBe(false);
    expect((await inject("POST", "/device-sync/sync-now", {})).statusCode).toBe(202);
  });

  it("waits for a preview somebody is reading", async () => {
    assets = twenty();
    await apply((await preview()).id);
    await inject("PUT", "/device-sync", settings({ everyHours: 1 }));
    const open = await preview();
    expect(await startDueSyncs()).toEqual({ started: 0 });
    expect((await apply(open.id)).statusCode).toBe(200);
    await preview();
    expect(await startDueSyncs(after(0.6))).toEqual({ started: 1 });
  });

  it("pauses after an undo, until somebody syncs by hand", async () => {
    assets = twenty();
    const { id } = await preview();
    await apply(id);
    await inject("PUT", "/device-sync", settings({ everyHours: 1 }));
    await inject("POST", `/device-sync/runs/${id}/restore`);
    expect((await config()).paused).toBe(true);
    expect(await startDueSyncs(after(5))).toEqual({ started: 0 });

    // The setup can still be put right, though no applied run is left.
    const fixed = await inject("PUT", "/device-sync", settings({ everyHours: 1 }));
    expect(fixed.statusCode, fixed.body).toBe(200);
    await apply((await preview()).id);
    expect((await config()).paused).toBe(false);
    expect(await startDueSyncs(after(5))).toEqual({ started: 1 });
  });

  it("reports a failure once, until a sync has worked again", async () => {
    assets = twenty();
    await apply((await preview()).id);
    await inject("PUT", "/device-sync", settings({ everyHours: 1 }));
    const failures = async () => (await runs()).filter((r) => r.status === "failed").length;
    const go = async (hours: number) => {
      expect(await startDueSyncs(after(hours))).toEqual({ started: 1 });
      await finishJobs();
    };
    claimedTotal = 900;
    await go(0);
    await go(2);
    expect(await failures()).toBe(1);
    expect((await config()).lastError).toMatch(/stopped before/i);
    claimedTotal = null;
    await go(4);
    expect((await config()).lastError).toBeNull();
    claimedTotal = 900;
    await go(6);
    expect(await failures()).toBe(2);
  });
});
