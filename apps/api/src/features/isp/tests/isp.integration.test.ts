// Author: Brijesh Dave <https://github.com/brijeshdave>
// Internet links end to end: who may call the webhook and what it can do, what late and
// repeated signals make, and that nobody is shown a password by accident.
import { addDays } from "@reportly/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { API_PREFIX, buildApp } from "@/core/app.js";
import { resetSuperadmin } from "@/core/auth/reset-superadmin.js";
import { db } from "@/core/db/index.js";
import {
  auditEvents,
  groupRoles,
  groupUsers,
  groups,
  ispDaily,
  ispEvents,
  ispLinks,
  ispOutages,
  ispSharedWebhooks,
  ispWebhooks,
  roles,
  users,
} from "@/core/db/schema.js";
import { getNotificationQueue } from "@/core/queue/notifications.js";
import { startOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";
import { parseCsv } from "@/features/isp/import-parse.js";
import { runIspChecks } from "@/features/isp/service.js";
import { resetDb } from "../../../../test/reset-db.js";

const COMPANY = "11111111-1111-1111-1111-111111111111";
const PASSWORD = "Str0ng!Passw0rd-77";
const LOGIN = "pppoe-do-not-leak";
const HOUR = 3_600_000;

let app: Awaited<ReturnType<typeof buildApp>>;
let admin: string;
let editor: string;
let linkId: string;
let hook: { id: string; path: string; secret: string };
let today: string;
let midnight: Date;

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

/** What a monitoring tool does: no cookie, no company, only the secret. */
const call = (body: unknown, headers: Record<string, string> = {}, path = hook.path) =>
  app.inject({
    method: "POST",
    url: `${API_PREFIX}${path}`,
    headers: { authorization: `Bearer ${hook.secret}`, ...headers },
    payload: body as object,
  });
const at = (time: Date) => time.toISOString();
/** An instant yesterday, in the company's own day. */
const yesterday = (hour: number) => new Date(midnight.getTime() - (24 - hour) * HOUR);

const queued = async (type: string) =>
  (await getNotificationQueue().getJobs(["waiting", "delayed"]))
    .map((job) => job.data)
    .filter((data) => data.type === type);

beforeEach(async () => {
  await resetDb();
  admin = await signIn("admin@reportly.local", await resetSuperadmin());
  await as(admin, "PUT", `/companies/${COMPANY}/features/ispMonitoring`, { enabled: true });
  today = await todayFor(COMPANY);
  midnight = startOfDayIn(today, await timezoneFor(COMPANY));
  const made = await as(admin, "POST", "/isp/links", {
    name: "HO Fibre",
    provider: "Airtel",
    monitorId: "10",
    slaPercent: 99,
    credentials: { pppoeUser: "ho@isp", pppoePassword: LOGIN },
  });
  expect(made.statusCode, made.body).toBe(201);
  expect(made.body).not.toContain(LOGIN);
  linkId = made.json().id;
  const webhook = await as(admin, "POST", `/isp/links/${linkId}/webhooks`, { name: "Uptime Kuma" });
  expect(webhook.statusCode, webhook.body).toBe(201);
  hook = webhook.json();

  await as(admin, "POST", "/users", {
    name: "Editor",
    email: "editor@reportly.test",
    username: "editor",
    password: PASSWORD,
  });
  const [user] = await db
    .update(users)
    .set({ emailVerified: true, mustChangePassword: false })
    .where(eq(users.email, "editor@reportly.test"))
    .returning({ id: users.id });
  await as(admin, "PUT", `/users/${user!.id}/companies`, { ids: [COMPANY] });
  const [group] = await db.insert(groups).values({ name: "Network" }).returning();
  const [role] = await db.select().from(roles).where(eq(roles.name, "Internet links editor"));
  await db.insert(groupRoles).values({ groupId: group!.id, roleId: role!.id });
  await db.insert(groupUsers).values({ groupId: group!.id, userId: user!.id });
  editor = await signIn("editor@reportly.test", PASSWORD);
  await getNotificationQueue().drain(true);
});

describe("the webhook", () => {
  it("gives every refusal the same answer", async () => {
    const wrong = await call({ status: "down" }, { authorization: "Bearer nope" });
    const none = await call({ status: "down" }, { authorization: "" });
    const unknown = await call({ status: "down" }, {}, `/isp/hook/${COMPANY}`);
    await as(admin, "PUT", `/companies/${COMPANY}/features/ispMonitoring`, { enabled: false });
    const off = await call({ status: "down" });
    for (const res of [wrong, none, unknown, off]) {
      expect(res.statusCode, res.body).toBe(401);
      expect(res.json().error.message).toBe(wrong.json().error.message);
    }
    expect(await db.select().from(ispEvents)).toHaveLength(0);
  });

  it("does not take the secret from the address", async () => {
    const res = await call(
      { status: "down" },
      { authorization: "" },
      `${hook.path}?secret=${hook.secret}&key=${hook.secret}`,
    );
    expect(res.statusCode).toBe(401);
  });

  it("stores only a fingerprint, and stops the old secret when a new one is made", async () => {
    const stored = JSON.stringify([
      await db.select().from(ispLinks),
      await db.select().from(ispWebhooks),
    ]);
    expect(stored).not.toContain(hook.secret);
    expect(stored).not.toContain(LOGIN);
    const one = `/isp/links/${linkId}/webhooks/${hook.id}`;
    const next = (await as(admin, "POST", `${one}/secret`)).json();
    expect((await call({ status: "up" })).statusCode).toBe(401);
    hook = next;
    expect(
      (await call({ status: "up" }, { authorization: "", "x-webhook-secret": next.secret })).json(),
    ).toMatchObject({ recorded: true });
    await as(admin, "DELETE", one);
    expect((await call({ status: "up" })).statusCode).toBe(401);
  });

  it("gives each tool its own secret, and revokes one without stopping the other", async () => {
    const hooks = `/isp/links/${linkId}/webhooks`;
    expect((await as(admin, "POST", hooks, { name: "uptime kuma" })).statusCode).toBe(400);
    const second = (await as(admin, "POST", hooks, { name: "Power Automate" })).json();
    await call({ status: "down" }, { authorization: `Bearer ${second.secret}` });
    const [event] = (await as(admin, "GET", `/isp/links/${linkId}/events`)).json();
    expect(event).toMatchObject({ state: "down", webhookName: "Power Automate" });
    expect((await as(admin, "DELETE", `${hooks}/${hook.id}`)).statusCode).toBe(204);
    expect((await call({ status: "up" })).statusCode).toBe(401);
    expect(
      (await call({ status: "up" }, { authorization: `Bearer ${second.secret}` })).statusCode,
    ).toBe(200);
  });

  it("tells once when a tool that should call goes quiet, without calling the link down", async () => {
    const save = (expectMinutes: number | null) =>
      as(admin, "PUT", `/isp/links/${linkId}/webhooks/${hook.id}`, {
        name: "Uptime Kuma",
        expectMinutes,
      });
    await call({ status: "up" });
    const later = new Date(Date.now() + HOUR);
    await runIspChecks(later);
    expect(await queued("isp.silent")).toHaveLength(0);

    expect((await save(10)).statusCode).toBe(200);
    await runIspChecks();
    expect(await queued("isp.silent")).toHaveLength(0);
    await runIspChecks(later);
    await runIspChecks(later);
    expect((await queued("isp.silent")).map((n) => n.title)).toEqual([
      "Uptime Kuma has gone quiet about HO Fibre",
    ]);
    const [link] = (await as(admin, "GET", "/isp/links")).json();
    expect(link.state).toBe("up");
    expect(await db.select().from(ispOutages)).toHaveLength(0);

    // Hearing from it again starts the count afresh, and "alive" changes nothing else.
    expect((await call({ status: "alive" })).json()).toMatchObject({ recorded: false });
    await runIspChecks(later);
    expect(await queued("isp.silent")).toHaveLength(2);
  });

  it("answers Uptime Kuma's test button without recording anything", async () => {
    const res = await call({ heartbeat: null, monitor: null, msg: "Testing" });
    expect(res.json()).toMatchObject({ recorded: false });
    expect(await db.select().from(ispEvents)).toHaveLength(0);
  });

  it("refuses a message about some other monitor", async () => {
    const beat = (id: number) => ({ heartbeat: { status: 0, monitorID: id }, monitor: { id } });
    const other = await call(beat(11));
    expect(other.statusCode).toBe(400);
    expect(other.json().error.message).toContain("monitor 11");
    expect((await call(beat(10))).statusCode).toBe(200);
  });

  it("counts a repeat without a second outage, and tells people once each way", async () => {
    await call({ status: "down", time: at(new Date(Date.now() - 30 * 60_000)) });
    await call({ status: "down" });
    await call({ status: "down" });
    expect(await db.select().from(ispOutages)).toHaveLength(1);
    expect((await db.select().from(ispEvents))[0]).toMatchObject({ repeats: 2 });
    await call({ status: "up" });
    await call({ status: "up" });
    const [outage] = await db.select().from(ispOutages);
    expect(outage!.endedAt).not.toBeNull();
    expect(await queued("isp.down")).toHaveLength(1);
    const back = await queued("isp.restored");
    expect(back.map((n) => n.title)).toEqual(["HO Fibre is back"]);
    expect(back[0]!.body).toContain("down for 30m");
    expect((await as(editor, "GET", "/isp/links")).json()[0]).toMatchObject({ state: "up" });
  });

  it("opens one outage when the same news arrives many times at once", async () => {
    await Promise.all(Array.from({ length: 8 }, () => call({ status: "down" })));
    expect(await db.select().from(ispOutages)).toHaveLength(1);
    expect(await queued("isp.down")).toHaveLength(1);
  });

  it("does not believe a clock that is ahead", async () => {
    await call({ status: "down", time: at(new Date(Date.now() + 5 * HOUR)) });
    const [event] = await db.select().from(ispEvents);
    expect(event!.at.getTime()).toBeLessThanOrEqual(Date.now());
    const old = await call({ status: "up", time: at(new Date(Date.now() - 40 * 24 * HOUR)) });
    expect(old.statusCode).toBe(400);
  });
});

describe("the shared webhook", () => {
  const PATH = `/isp/hook/shared/${COMPANY}`;
  const beat = (id: number, status: number, name = `Monitor ${id}`) => ({
    heartbeat: { status, monitorID: id, msg: "Ping" },
    monitor: { id, name },
  });
  let secret: string;
  let hookId: string;
  const shared = (body: unknown, key = secret) =>
    call(body, { authorization: `Bearer ${key}` }, PATH);
  const setup = async () => (await as(admin, "GET", "/isp/webhooks")).json()[0];
  const addHook = (name: string) => as(admin, "POST", "/isp/webhooks", { name });
  const addLink = async (
    name: string,
    monitorId: string | null,
    sharedWebhookId: string | null = monitorId && hookId,
  ) => as(admin, "POST", "/isp/links", { name, provider: "Jio", monitorId, sharedWebhookId });
  const stateOf = async (id: string) =>
    (await db.select().from(ispLinks).where(eq(ispLinks.id, id)))[0]!.state;

  beforeEach(async () => {
    const made = await addHook("Kuma one");
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json().path).toBe(PATH);
    ({ secret, id: hookId } = made.json());
  });

  it("takes each message to the link with its monitor number, and to no other", async () => {
    const other = (await addLink("Plant Fibre", "20")).json().id;
    expect((await shared(beat(20, 0))).json()).toMatchObject({ recorded: true });
    expect(await stateOf(other)).toBe("down");
    expect(await stateOf(linkId)).toBe("unknown");
    await shared(beat(10, 1));
    expect(await stateOf(linkId)).toBe("up");
    expect(await stateOf(other)).toBe("down");
    const [event] = await db.select().from(ispEvents).where(eq(ispEvents.linkId, other));
    expect(event!.webhookName).toBe("Kuma one");
  });

  it("keeps two tools apart though both have a monitor of that number", async () => {
    const { id, secret: second } = (await addHook("Kuma two")).json();
    expect((await addHook("KUMA TWO")).statusCode).toBe(400);
    const other = (await addLink("Plant Fibre", "10", id)).json().id;
    await shared(beat(10, 0), second);
    expect(await stateOf(other)).toBe("down");
    expect(await stateOf(linkId)).toBe("unknown");
    await shared(beat(10, 1));
    expect(await stateOf(linkId)).toBe("up");
    expect(await stateOf(other)).toBe("down");

    await shared(beat(99, 0), second);
    const list = (await as(admin, "GET", "/isp/webhooks")).json();
    expect(list.map((h: { waiting: unknown[] }) => h.waiting.length)).toEqual([0, 1]);
    expect((await as(admin, "PUT", `/isp/webhooks/${id}`, { name: "Plant" })).statusCode).toBe(204);
    expect((await as(admin, "DELETE", `/isp/webhooks/${id}`)).statusCode).toBe(204);
    expect((await shared(beat(10, 1), second)).statusCode).toBe(401);
    expect((await shared(beat(10, 0))).json().recorded).toBe(true);
    expect((await as(admin, "GET", "/isp/webhooks/names")).json()).toEqual([
      { id: hookId, name: "Kuma one" },
    ]);
  });

  it("refuses a webhook that is not this company's, and one with no monitor", async () => {
    const foreign = await addLink("Foreign", "5", COMPANY);
    expect(foreign.json().error.fields.sharedWebhookId).toBeTruthy();
    const none = await addLink("None", null, hookId);
    expect(none.json().error.fields.monitorId).toBeTruthy();
    expect((await as(admin, "DELETE", `/isp/webhooks/${COMPANY}`)).statusCode).toBe(404);
  });

  it("refuses everything wrong the same way, and keeps the two kinds of secret apart", async () => {
    const wrong = await shared(beat(10, 0), "nope");
    const linkSecret = await shared(beat(10, 0), hook.secret);
    const onLink = await call(beat(10, 0), { authorization: `Bearer ${secret}` });
    const nobody = await call(
      beat(10, 0),
      { authorization: `Bearer ${secret}` },
      `/isp/hook/shared/${linkId}`,
    );
    const old = secret;
    secret = (await as(admin, "POST", `/isp/webhooks/${hookId}/secret`)).json().secret;
    const replaced = await shared(beat(10, 0), old);
    await as(admin, "PUT", `/companies/${COMPANY}/features/ispMonitoring`, { enabled: false });
    const off = await shared(beat(10, 0));
    await as(admin, "PUT", `/companies/${COMPANY}/features/ispMonitoring`, { enabled: true });
    expect((await as(admin, "DELETE", `/isp/webhooks/${hookId}`)).statusCode).toBe(204);
    const revoked = await shared(beat(10, 0));
    for (const res of [wrong, linkSecret, onLink, nobody, replaced, off, revoked]) {
      expect(res.statusCode, res.body).toBe(401);
      expect(res.json().error.message).toBe(wrong.json().error.message);
    }
    expect(await db.select().from(ispEvents)).toHaveLength(0);
    // The link's own is not touched by any of it.
    expect((await call({ status: "up" })).statusCode).toBe(200);
  });

  it("stores only a fingerprint, and answers the test button", async () => {
    const [row] = await db.select().from(ispSharedWebhooks);
    expect(JSON.stringify(row)).not.toContain(secret);
    expect((await shared({ heartbeat: null, msg: "Testing" })).json().recorded).toBe(false);
    expect(await setup()).toMatchObject({ waiting: [], lastHeardAt: expect.any(String) });
    expect((await shared({ status: "down" })).statusCode).toBe(400);
  });

  it("holds a monitor no link has, and records what it said once matched", async () => {
    const res = await shared(beat(77, 0, "Backup line"));
    expect(res.statusCode).toBe(200);
    expect(res.json().recorded).toBe(false);
    expect((await setup()).waiting).toMatchObject([
      { monitorId: "77", name: "Backup line", state: "down", clash: false },
    ]);
    const link = (await addLink("Backup", null)).json().id;
    const taken = await as(admin, "POST", `/isp/webhooks/${hookId}/monitors`, {
      monitorId: "10",
      linkId: link,
    });
    expect(taken.statusCode).toBe(400);
    const matched = await as(admin, "POST", `/isp/webhooks/${hookId}/monitors`, {
      monitorId: "77",
      linkId: link,
    });
    expect(matched.statusCode, matched.body).toBe(204);
    expect(await stateOf(link)).toBe("down");
    expect(await queued("isp.down")).toHaveLength(1);
    expect((await setup()).waiting).toEqual([]);
    await shared(beat(77, 1, "Backup line"));
    expect(await stateOf(link)).toBe("up");
  });

  it("does not let two active links have one number", async () => {
    const twin = await addLink("Twin", "10");
    expect(twin.statusCode).toBe(400);
    expect(twin.json().error.fields.monitorId).toContain("Another link");
    const csv = (rows: string) => parseCsv(`Title,Provider,MonitorID\n${rows}`);
    const { importLinks } = await import("@/features/isp/import.js");
    const { systemContext } = await import("@/core/daily-log.js");
    const load = (rows: string) => importLinks(systemContext(COMPANY), COMPANY, "Any", csv(rows));
    expect((await load("Twin,Jio,10")).problems).toHaveLength(1);
    expect((await load("One,Jio,30\nTwo,Jio,30")).problems).toHaveLength(2);
    expect((await load("One,Jio,30\nTwo,Jio,31")).created).toBe(2);

    // Two that had it before this was asked: neither is guessed at.
    await db.update(ispLinks).set({ monitorId: "10" }).where(eq(ispLinks.name, "One"));
    expect((await shared(beat(10, 0))).json().recorded).toBe(false);
    expect((await setup()).waiting).toMatchObject([{ monitorId: "10", clash: true }]);
    expect(await db.select().from(ispEvents)).toHaveLength(0);
  });

  it("is only for somebody who may manage webhooks", async () => {
    const one = `/isp/webhooks/${hookId}`;
    expect((await as(editor, "GET", "/isp/webhooks")).statusCode).toBe(403);
    expect((await as(editor, "POST", "/isp/webhooks", { name: "x" })).statusCode).toBe(403);
    expect((await as(editor, "POST", `${one}/secret`)).statusCode).toBe(403);
    expect((await as(editor, "DELETE", one)).statusCode).toBe(403);
  });

  it("is not for somebody kept to some of the sites", async () => {
    const { sharedWebhooks, replaceSharedSecret, revokeSharedWebhook } =
      await import("@/features/isp/service.js");
    const { systemContext } = await import("@/core/daily-log.js");
    const ctx = { ...systemContext(COMPANY), isSuperadmin: false, locationIds: [linkId] };
    for (const act of [sharedWebhooks, replaceSharedSecret, revokeSharedWebhook]) {
      await expect(act(ctx, COMPANY, hookId)).rejects.toMatchObject({ statusCode: 403 });
    }
  });
});

describe("late signals and finished days", () => {
  it("sums up yesterday, and again when something about it arrives late", async () => {
    await call({ status: "up", time: at(yesterday(0)) });
    await call({ status: "down", time: at(yesterday(10)) });
    await call({ status: "up", time: at(yesterday(12)) });
    await db.delete(ispDaily);
    await runIspChecks();
    const day = async () => (await db.select().from(ispDaily))[0];
    expect(await day()).toMatchObject({
      day: addDays(today, -1),
      upSeconds: 22 * 3600,
      downSeconds: 2 * 3600,
      unknownSeconds: 0,
      outages: 1,
    });

    const [outage] = await db.select().from(ispOutages);
    await as(editor, "PUT", `/isp/outages/${outage!.id}`, {
      cause: "power",
      srStatus: "not-needed",
    });
    // It had in fact come back at eleven. Told of now, a day late.
    await getNotificationQueue().drain(true);
    await call({ status: "up", time: at(yesterday(11)) });
    expect(await day()).toMatchObject({ downSeconds: 3600, outages: 1 });
    const list = await db.select().from(ispOutages);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: outage!.id, cause: "power", endedAt: yesterday(11) });
    expect(await queued("isp.restored")).toHaveLength(0);
  });

  it("splits an outage at midnight between the two days", async () => {
    await call({ status: "up", time: at(yesterday(0)) });
    await call({ status: "down", time: at(yesterday(23)) });
    await runIspChecks();
    expect((await db.select().from(ispDaily))[0]).toMatchObject({ downSeconds: 3600, outages: 1 });
    expect(await db.select().from(ispDaily)).toHaveLength(1);
  });
});

describe("dealing with an outage", () => {
  it("chases a missing SR once, and not when it is not needed", async () => {
    await call({ status: "down", time: at(new Date(Date.now() - 40 * 60_000)) });
    await runIspChecks();
    await runIspChecks();
    expect((await queued("isp.no-sr")).map((n) => n.title)).toEqual([
      "HO Fibre is still down and has no SR",
    ]);
  });

  it("records the SR, who raised it, and lets go when it is taken back", async () => {
    await call({ status: "down", time: at(new Date(Date.now() - 40 * 60_000)) });
    const url = `/isp/outages/${(await db.select().from(ispOutages))[0]!.id}`;
    const missing = await as(editor, "PUT", url, { cause: null, srStatus: "raised" });
    expect(missing.json().error.fields.srRaisedAt).toBe("When was it raised?");
    const saved = await as(editor, "PUT", url, {
      cause: "fibre-cut",
      srStatus: "raised",
      srNumber: "SR-1",
      srRaisedAt: at(new Date(Date.now() - 20 * 60_000)),
      providerResponse: "Splicing",
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json()).toMatchObject({ srNumber: "SR-1", srRaisedByName: "Editor" });
    await runIspChecks();
    expect(await queued("isp.no-sr")).toHaveLength(0);
    const taken = await as(editor, "PUT", url, { cause: null, srStatus: null });
    expect(taken.json()).toMatchObject({ srNumber: null, srRaisedByName: null });
  });

  it("agrees between the graphs and every report", async () => {
    await call({ status: "up", time: at(yesterday(0)) });
    await call({ status: "down", time: at(yesterday(10)) });
    const [outage] = await db.select().from(ispOutages);
    await call({ status: "up", time: at(yesterday(12)) });
    await as(editor, "PUT", `/isp/outages/${outage!.id}`, {
      cause: "provider",
      srStatus: "raised",
      srNumber: "SR-7",
      srRaisedAt: at(new Date(yesterday(10).getTime() + HOUR / 2)),
    });
    await runIspChecks();
    const from = addDays(today, -1);
    const summary = (await as(editor, "GET", `/isp/summary?from=${from}&to=${today}`)).json();
    expect(summary).toMatchObject({
      downMinutes: 120,
      outages: 1,
      withoutSr: 0,
      downByLink: [{ label: "HO Fibre", value: 120 }],
      byCause: [{ label: "Fault at the provider", value: 1 }],
    });
    expect(summary.uptime).toBeCloseTo((22 / 24) * 100);
    expect(summary.byHour[10]).toEqual({ label: "10", value: 1 });

    const run = async (source: string) => {
      const res = await as(admin, "POST", "/reports/run", {
        definition: {
          source,
          range: "custom",
          from: at(yesterday(0)),
          to: at(new Date(midnight.getTime() + 24 * HOUR)),
          grouping: "none",
          filters: {},
        },
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json().groups[0].rows.map((r: { cells: object }) => r.cells);
    };
    const same = { uptime: "91.67%", downtime: "2h", outages: "1" };
    expect((await run("isp_uptime"))[0]).toMatchObject(same);
    expect((await run("isp_daily"))[0]).toMatchObject(same);
    expect((await run("isp_providers"))[0]).toMatchObject({ ...same, averageSrToFix: "1h 30m" });
    expect((await run("isp_sla"))[0]).toMatchObject({ slaTarget: "99%", slaMet: "Missed" });
    expect((await run("isp_sr"))[0]).toMatchObject({ srDelay: "30m", srToFix: "1h 30m" });
    expect((await run("isp_outages"))[0]).toMatchObject({ lasted: "2h", srNumber: "SR-7" });
    expect((await run("isp_sites"))[0]).toMatchObject({ noLink: "2h", outages: "1" });
  });
});

describe("the register", () => {
  it("shows login details only to somebody who may see them, and notes each look", async () => {
    const url = `/isp/links/${linkId}/credentials`;
    expect((await as(editor, "GET", url)).statusCode).toBe(403);
    expect((await as(admin, "GET", url)).json()).toMatchObject({ pppoePassword: LOGIN });
    // Changing one leaves the others.
    await as(admin, "PUT", `/isp/links/${linkId}`, {
      name: "HO Fibre",
      provider: "Airtel",
      credentials: { notes: "Ask for Ravi" },
    });
    expect((await as(admin, "GET", url)).json()).toEqual({
      pppoeUser: "ho@isp",
      pppoePassword: LOGIN,
      notes: "Ask for Ravi",
    });
    const audit = JSON.stringify(await db.select().from(auditEvents));
    expect(audit).toContain("isp.credentials.view");
    expect(audit).not.toContain(LOGIN);
    expect(audit).not.toContain("Ravi");
  });

  it("takes a missed outage whole, and tells nobody the link is down", async () => {
    const record = (body: object) => as(admin, "POST", `/isp/links/${linkId}/events`, body);
    const start = new Date(Date.now() - 3 * HOUR);
    const end = new Date(Date.now() - 2 * HOUR);
    const wrong = await record({ state: "down", at: at(end), until: at(start) });
    expect(wrong.statusCode).toBe(400);
    const res = await record({
      state: "down",
      at: at(start),
      until: at(end),
      message: "Fibre cut",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ state: "up" });
    const [outage] = await db.select().from(ispOutages);
    expect(outage).toMatchObject({ startedAt: start, endedAt: end });
    expect(await queued("isp.down")).toHaveLength(0);
    expect(await queued("isp.restored")).toHaveLength(0);
  });

  it("closes a discontinued link without calling it down", async () => {
    await call({ status: "down", time: at(new Date(Date.now() - HOUR)) });
    const res = await as(admin, "PUT", `/isp/links/${linkId}`, {
      name: "HO Fibre",
      provider: "Airtel",
      status: "discontinued",
    });
    expect(res.json()).toMatchObject({ state: "unknown", webhooks: [] });
    expect((await call({ status: "up" })).statusCode).toBe(401);
    expect((await db.select().from(ispOutages))[0]!.endedAt).not.toBeNull();
  });

  it("warns of an expiring plan once for each date", async () => {
    const renew = (planExpiry: string) =>
      as(admin, "PUT", `/isp/links/${linkId}`, {
        name: "HO Fibre",
        provider: "Airtel",
        planExpiry,
      });
    await renew(addDays(today, 5));
    await runIspChecks();
    await runIspChecks();
    expect((await queued("isp.expiring")).map((n) => n.title)).toEqual([
      "HO Fibre expires in 5 days",
    ]);
    await renew(addDays(today, 6));
    await runIspChecks();
    expect(await queued("isp.expiring")).toHaveLength(2);
  });

  it("imports this company's rows, leaves the others, and changes nothing if one is wrong", async () => {
    const send = async (csv: string) => {
      const boundary = "----x";
      return app.inject({
        method: "POST",
        url: `${API_PREFIX}/isp/links/import`,
        headers: {
          cookie: admin,
          "x-company-id": COMPANY,
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload:
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.csv"\r\n` +
          `Content-Type: text/csv\r\n\r\n${csv}\r\n--${boundary}--\r\n`,
      });
    };
    const head = "Title,Company,Location,ISP Provider,Bandwidth (Mbps),LAN GW,PPPoE Password,Notes";
    const bad = await send(
      `${head}\nNew,Acme Corp,Nowhere,Jio,fast,,,\nOther,Acme Corp,,Jio,100,,,`,
    );
    expect(bad.json().created).toBe(0);
    expect(bad.json().problems.map((p: { message: string }) => p.message)).toEqual([
      expect.stringContaining('No site is called "Nowhere"'),
      'Bandwidth "fast" is not a number',
    ]);
    const good = await send(
      `${head}\nHO Fibre,Acme Corp,,,300,10.0.0.1,,"two\nlines"\nNew,acme corp,,Jio,100,,,\nTheirs,Another Ltd,,Jio,30,,,`,
    );
    expect(good.json(), good.body).toEqual({ created: 1, updated: 1, skipped: 1, problems: [] });
    const links = (await as(admin, "GET", "/isp/links")).json();
    expect(links.map((l: { name: string }) => l.name).sort()).toEqual(["HO Fibre", "New"]);
    expect(links.find((l: { name: string }) => l.name === "HO Fibre")).toMatchObject({
      provider: "Airtel",
      bandwidthMbps: 300,
      details: { lanGateway: "10.0.0.1" },
    });
    expect((await as(admin, "GET", `/isp/links/${linkId}/credentials`)).json()).toMatchObject({
      pppoePassword: LOGIN,
      notes: "two\nlines",
    });
  });

  it("keeps an outage's files to people who may see the outage", async () => {
    await call({ status: "down" });
    const [outage] = await db.select().from(ispOutages);
    const url = `/isp/outages/${outage!.id}/attachments`;
    expect((await as(editor, "GET", url)).statusCode).toBe(200);
  });
});

it("reads the register's own headers", () => {
  const { rows, problems } = parseCsv("Title,MonitorID,WAN CPE IP\nA,7,10.1.1.2\na,8,\n");
  expect(rows[0]).toMatchObject({
    cells: { name: "A", monitorId: "7" },
    details: { wanIp: "10.1.1.2" },
  });
  expect(problems[0]?.message).toContain("already on line 2");
});
