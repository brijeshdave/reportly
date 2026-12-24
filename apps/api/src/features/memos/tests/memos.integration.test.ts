// Author: Brijesh Dave <https://github.com/brijeshdave>
// Who may write a memo to whom, who can find out that one exists, and that nothing said
// in one can be changed or leaks out of it.
import { addDays } from "@reportly/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { API_PREFIX, buildApp } from "@/core/app.js";
import { resetSuperadmin } from "@/core/auth/reset-superadmin.js";
import { db } from "@/core/db/index.js";
import {
  auditEvents,
  departments,
  departmentUsers,
  groupRoles,
  groups,
  groupUsers,
  memos,
  roles,
  taskAssignees,
  tasks,
  users,
} from "@/core/db/schema.js";
import { getNotificationQueue } from "@/core/queue/notifications.js";
import { startOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";
import { runMemoReminders } from "@/features/memos/service.js";
import { resetDb } from "../../../../test/reset-db.js";

const COMPANY = "11111111-1111-1111-1111-111111111111";
const PASSWORD = "Str0ng!Passw0rd-77";
const SECRET = "You have missed eleven shifts";

let app: Awaited<ReturnType<typeof buildApp>>;
interface Person {
  id: string;
  cookie: string;
}
let admin: string;
let head: Person;
let manager: Person;
let worker: Person;
let peer: Person;
let today: string;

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
const as = (cookie: string, method: string, url: string, payload?: unknown) =>
  app.inject({
    method: method as "GET",
    url: `${API_PREFIX}${url}`,
    headers: { cookie, "x-company-id": COMPANY },
    payload: payload as object,
  });

async function person(name: string, role: string | null): Promise<Person> {
  const email = `${name.toLowerCase()}@reportly.test`;
  await as(admin, "POST", "/users", {
    name,
    email,
    username: name.toLowerCase(),
    password: PASSWORD,
  });
  const [user] = await db
    .update(users)
    .set({ emailVerified: true, mustChangePassword: false })
    .where(eq(users.email, email))
    .returning({ id: users.id });
  await as(admin, "PUT", `/users/${user!.id}/companies`, { ids: [COMPANY] });
  if (role) {
    const [group] = await db
      .insert(groups)
      .values({ name: `${name} group` })
      .returning();
    const [row] = await db.select().from(roles).where(eq(roles.name, role));
    await db.insert(groupRoles).values({ groupId: group!.id, roleId: row!.id });
    await db.insert(groupUsers).values({ groupId: group!.id, userId: user!.id });
  }
  return { id: user!.id, cookie: await signIn(email, PASSWORD) };
}

const draft = (recipientId: string, more: object = {}) => ({
  recipientId,
  type: "Irregularity",
  level: "warning",
  subject: "About your attendance",
  body: SECRET,
  ...more,
});

async function issued(more: object = {}): Promise<string> {
  const made = await as(manager.cookie, "POST", "/memos", draft(worker.id, more));
  expect(made.statusCode, made.body).toBe(201);
  const res = await as(manager.cookie, "POST", `/memos/${made.json().id}/issue`);
  expect(res.statusCode, res.body).toBe(200);
  return made.json().id;
}
const queued = async () =>
  (await getNotificationQueue().getJobs(["waiting", "delayed"])).map((job) => job.data);

// Head > Manager > Worker, with a peer beside the worker who reports to the head.
beforeEach(async () => {
  await resetDb();
  admin = await signIn("admin@reportly.local", await resetSuperadmin());
  await as(admin, "PUT", `/companies/${COMPANY}/features/memos`, { enabled: true });
  head = await person("Head", null);
  manager = await person("Manager", "Memo issuer");
  worker = await person("Worker", null);
  peer = await person("Peer", "Memo issuer");
  const [dept] = await db
    .insert(departments)
    .values({ companyId: COMPANY, name: "Memo test" })
    .returning();
  await db.insert(departmentUsers).values([
    { departmentId: dept!.id, userId: head.id, reportsToId: null },
    { departmentId: dept!.id, userId: manager.id, reportsToId: head.id },
    { departmentId: dept!.id, userId: peer.id, reportsToId: head.id },
    { departmentId: dept!.id, userId: worker.id, reportsToId: manager.id },
  ]);
  today = await todayFor(COMPANY);
  await getNotificationQueue().drain(true);
});

describe("who may write to whom", () => {
  it("reaches down the reporting line and nowhere else", async () => {
    const people = (await as(manager.cookie, "GET", "/memos/people")).json();
    expect(people.map((p: { id: string }) => p.id)).toEqual([worker.id]);
    for (const other of [head, peer, manager]) {
      const res = await as(manager.cookie, "POST", "/memos", draft(other.id));
      expect(res.statusCode).toBe(400);
      expect(res.json().error.fields.recipientId).toContain("your reporting line");
    }
    expect((await as(worker.cookie, "POST", "/memos", draft(manager.id))).statusCode).toBe(403);
    // The evidence is about a person too, so it keeps the same bounds.
    const about = `/memos/people/${peer.id}/evidence?from=${today}&to=${today}`;
    expect((await as(manager.cookie, "GET", about)).statusCode).toBe(400);
  });

  it("is checked again on issue, in case the person has moved", async () => {
    const { id } = (await as(manager.cookie, "POST", "/memos", draft(worker.id))).json();
    await db
      .update(departmentUsers)
      .set({ reportsToId: head.id })
      .where(eq(departmentUsers.userId, worker.id));
    expect((await as(manager.cookie, "POST", `/memos/${id}/issue`)).statusCode).toBe(400);
  });
});

describe("who can find out", () => {
  it("keeps a draft to its writer, whoever asks", async () => {
    const { id } = (await as(manager.cookie, "POST", "/memos", draft(worker.id))).json();
    for (const cookie of [worker.cookie, head.cookie, peer.cookie, admin]) {
      expect((await as(cookie, "GET", `/memos/${id}`)).statusCode).toBe(404);
      expect((await as(cookie, "GET", "/memos")).json()).toEqual([]);
    }
    expect(await queued()).toEqual([]);
  });

  it("shows an issued one to the person, the writer and those above, and to no one else", async () => {
    const id = await issued();
    for (const cookie of [worker.cookie, manager.cookie, head.cookie, admin]) {
      expect((await as(cookie, "GET", `/memos/${id}`)).json().body).toBe(SECRET);
      expect((await as(cookie, "GET", "/memos")).json()).toHaveLength(1);
    }
    expect((await as(peer.cookie, "GET", `/memos/${id}`)).statusCode).toBe(404);
    expect((await as(peer.cookie, "GET", "/memos")).json()).toEqual([]);
  });

  it("does not tell a colleague by the back door", async () => {
    const id = await issued();
    const tries = [
      as(peer.cookie, "POST", `/memos/${id}/acknowledge`, {}),
      as(peer.cookie, "POST", `/memos/${id}/withdraw`, { reason: "x" }),
      as(peer.cookie, "PUT", `/memos/${id}`, draft(worker.id)),
      as(peer.cookie, "DELETE", `/memos/${id}`),
    ];
    for (const res of await Promise.all(tries)) expect(res.statusCode).toBe(404);
  });

  it("is not there at all while the feature is off", async () => {
    const id = await issued();
    await as(admin, "PUT", `/companies/${COMPANY}/features/memos`, { enabled: false });
    expect((await as(worker.cookie, "GET", `/memos/${id}`)).statusCode).toBe(404);
  });

  it("never puts what it says in a notification or the audit log", async () => {
    const id = await issued();
    await as(worker.cookie, "POST", `/memos/${id}/acknowledge`, { reply: "My son was ill" });
    const jobs = await queued();
    expect(jobs.map((j) => [j.type, j.userIds])).toEqual(
      expect.arrayContaining([
        ["memo.issued", [worker.id]],
        ["memo.answered", [manager.id]],
      ]),
    );
    const written = JSON.stringify([jobs, await db.select().from(auditEvents)]);
    expect(written).toContain("memo.issue");
    for (const words of [SECRET, "About your attendance", "Irregularity", "My son"]) {
      expect(written).not.toContain(words);
    }
  });
});

describe("what may still change", () => {
  it("fixes the words on issue and numbers each in turn", async () => {
    const id = await issued();
    const edit = await as(manager.cookie, "PUT", `/memos/${id}`, draft(worker.id, { body: "x" }));
    expect(edit.statusCode).toBe(409);
    expect((await as(manager.cookie, "DELETE", `/memos/${id}`)).statusCode).toBe(409);
    const more = await Promise.all([issued(), issued(), issued()]);
    const numbers = (await db.select().from(memos)).map((m) => m.number);
    expect(more).toHaveLength(3);
    expect(numbers.sort()).toEqual([1, 2, 3, 4]);
  });

  it("goes from issued to acknowledged, answered once, and closed", async () => {
    const id = await issued();
    const post = (who: Person, what: string, body: object = {}) =>
      as(who.cookie, "POST", `/memos/${id}/${what}`, body);
    expect((await post(manager, "acknowledge")).statusCode).toBe(403);
    expect((await post(manager, "close")).statusCode).toBe(409);
    const read = await post(worker, "acknowledge");
    expect(read.json()).toMatchObject({ status: "acknowledged", may: { reply: true } });
    expect((await post(worker, "reply", { reply: "Sorry" })).json().reply).toBe("Sorry");
    expect((await post(worker, "reply", { reply: "Not sorry" })).statusCode).toBe(409);
    expect((await post(worker, "close")).statusCode).toBe(403);
    // Reading over their shoulder is not being in charge of it.
    expect((await post(head, "close")).statusCode).toBe(403);
    expect((await post(manager, "close", { note: "Better" })).json().status).toBe("closed");
  });

  it("withdraws with a reason, and keeps it on record", async () => {
    const id = await issued();
    const without = await as(manager.cookie, "POST", `/memos/${id}/withdraw`, { reason: " " });
    expect(without.statusCode).toBe(400);
    await as(manager.cookie, "POST", `/memos/${id}/withdraw`, { reason: "Wrong person" });
    expect((await as(worker.cookie, "GET", `/memos/${id}`)).json()).toMatchObject({
      status: "withdrawn",
      withdrawnReason: "Wrong person",
      body: SECRET,
    });
    expect((await as(worker.cookie, "POST", `/memos/${id}/acknowledge`, {})).statusCode).toBe(409);
  });

  it("does not let somebody with every right withdraw their own", async () => {
    const [me] = await db.select().from(users).where(eq(users.email, "admin@reportly.local"));
    const id = await issued();
    await db.update(memos).set({ recipientId: me!.id }).where(eq(memos.id, id));
    const res = await as(admin, "POST", `/memos/${id}/withdraw`, { reason: "Because" });
    expect(res.statusCode).toBe(403);
  });
});

it("copies the record as it stood on the day", async () => {
  const [task] = await db
    .insert(tasks)
    .values({
      companyId: COMPANY,
      title: "Label the rack",
      dueAt: new Date(startOfDayIn(today, await timezoneFor(COMPANY)).getTime() - 3 * 86_400_000),
    })
    .returning();
  await db.insert(taskAssignees).values({ taskId: task!.id, userId: worker.id });
  const evidence = { from: addDays(today, -10), to: today, kinds: ["tasks", "activity"] };
  const id = await issued({ evidence });
  const stood = {
    tasks: [{ title: "Label the rack", dueOn: addDays(today, -3) }],
    routines: null,
    activity: { entriesFiled: 0, lastEntry: null },
  };
  expect((await as(worker.cookie, "GET", `/memos/${id}`)).json().evidence).toMatchObject(stood);
  await db.update(tasks).set({ state: "done" }).where(eq(tasks.id, task!.id));
  expect((await as(worker.cookie, "GET", `/memos/${id}`)).json().evidence).toMatchObject(stood);
});

it("reminds somebody once, and only of what they have not read", async () => {
  await issued();
  const read = await issued();
  await as(worker.cookie, "POST", `/memos/${read}/acknowledge`, {});
  await getNotificationQueue().drain(true);
  await runMemoReminders();
  expect(await queued()).toEqual([]);
  const later = new Date(Date.now() + 4 * 86_400_000);
  await runMemoReminders(later);
  await runMemoReminders(later);
  expect((await queued()).map((j) => [j.type, j.userIds])).toEqual([["memo.unread", [worker.id]]]);
});
