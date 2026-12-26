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

describe("notes", () => {
  const note = (cookie: string, personIds: string[], more: object = {}) =>
    as(cookie, "POST", "/memos/notes", {
      personIds,
      type: "Work not done",
      day: today,
      text: "Left the rack unlabelled",
      ...more,
    });
  const recordOf = async (cookie: string, id = worker.id) =>
    (await as(cookie, "GET", `/memos/people/${id}/record`)).json();

  it("are read by the writer and those above, and never by the person", async () => {
    // The worker is given every right there is, and still must not find it.
    const [admins] = await db.select().from(roles).where(eq(roles.name, "Memo admin"));
    const [group] = await db.insert(groups).values({ name: "Everything" }).returning();
    await db.insert(groupRoles).values({ groupId: group!.id, roleId: admins!.id });
    await db.insert(groupUsers).values([
      { groupId: group!.id, userId: worker.id },
      { groupId: group!.id, userId: head.id },
    ]);
    expect((await note(manager.cookie, [worker.id])).json()).toEqual({ added: 1 });
    const { notes } = await recordOf(manager.cookie);
    expect(notes).toMatchObject([{ text: "Left the rack unlabelled", mayEdit: true }]);
    expect((await recordOf(head.cookie)).notes).toMatchObject([{ mayEdit: false }]);

    const { id } = notes[0];
    const words = { type: "Conduct", day: today, text: "x" };
    expect((await as(worker.cookie, "PUT", `/memos/notes/${id}`, words)).statusCode).toBe(404);
    expect((await as(worker.cookie, "DELETE", `/memos/notes/${id}`)).statusCode).toBe(404);
    expect((await as(worker.cookie, "GET", `/memos/people/${worker.id}/record`)).statusCode).toBe(
      404,
    );
    const span = `/memos/summary?from=${addDays(today, -5)}&to=${today}`;
    expect((await as(worker.cookie, "GET", span)).json().people).toEqual([]);
    expect(await queued()).toEqual([]);
    expect(JSON.stringify(await db.select().from(auditEvents))).not.toContain("unlabelled");
  });

  it("stay inside the reporting line, and cannot be about tomorrow", async () => {
    expect((await note(manager.cookie, [worker.id, peer.id])).statusCode).toBe(400);
    expect((await note(manager.cookie, [worker.id], { day: addDays(today, 1) })).statusCode).toBe(
      400,
    );
    expect(await recordOf(manager.cookie)).toMatchObject({ notes: [] });
  });

  it("are copied into the memo that uses them, and fixed from then on", async () => {
    await note(manager.cookie, [worker.id]);
    const [{ id }] = (await recordOf(manager.cookie)).notes;
    const made = await as(manager.cookie, "POST", "/memos", draft(worker.id, { noteIds: [id] }));
    expect(made.json().notes).toMatchObject([{ id, text: "Left the rack unlabelled" }]);
    // Taken, so a second memo cannot rest on it too.
    const second = await as(manager.cookie, "POST", "/memos", draft(worker.id, { noteIds: [id] }));
    expect(second.json().error.fields.noteIds).toContain("no longer free");
    // Still the draft's own to keep when it is saved again.
    const url = `/memos/${made.json().id}`;
    const again = await as(manager.cookie, "PUT", url, draft(worker.id, { noteIds: [id] }));
    expect(again.json().notes).toHaveLength(1);
    await as(manager.cookie, "POST", `${url}/issue`);
    expect((await as(worker.cookie, "GET", url)).json().notes).toMatchObject([
      { text: "Left the rack unlabelled" },
    ]);
    expect((await as(manager.cookie, "DELETE", `/memos/notes/${id}`)).statusCode).toBe(409);
    // Withdrawn, it keeps its copy and the note can go in the one written instead.
    await as(manager.cookie, "POST", `${url}/withdraw`, { reason: "Wrong date" });
    expect((await as(manager.cookie, "GET", "/memos/notes")).json()).toMatchObject([
      { id, memoId: null },
    ]);
    expect((await as(worker.cookie, "GET", url)).json().notes).toHaveLength(1);
  });

  it("are free again when the draft is thrown away", async () => {
    await note(manager.cookie, [worker.id]);
    const [{ id }] = (await recordOf(manager.cookie)).notes;
    const made = await as(manager.cookie, "POST", "/memos", draft(worker.id, { noteIds: [id] }));
    await as(manager.cookie, "DELETE", `/memos/${made.json().id}`);
    expect((await recordOf(manager.cookie)).notes).toMatchObject([{ memoId: null }]);
  });

  it("put somebody on the list, and the last memo raises the next level", async () => {
    const mine = async () => (await as(manager.cookie, "GET", "/memos/people/figures")).json()[0];
    expect(await mine()).toMatchObject({ attention: false, suggestedLevel: "reminder" });
    for (let i = 0; i < 3; i += 1) await note(manager.cookie, [worker.id]);
    expect(await mine()).toMatchObject({ notes: 3, attention: true });
    const id = await issued({ level: "reminder" });
    expect(await mine()).toMatchObject({ lastLevel: "reminder", suggestedLevel: "warning" });
    await as(manager.cookie, "POST", `/memos/${id}/withdraw`, { reason: "Mistake" });
    expect(await mine()).toMatchObject({ memos: 0, suggestedLevel: "reminder" });
  });
});

describe("several people at once", () => {
  let other: Person;
  beforeEach(async () => {
    other = await person("Second", null);
    const [line] = await db
      .select()
      .from(departmentUsers)
      .where(eq(departmentUsers.userId, worker.id));
    await db
      .insert(departmentUsers)
      .values({ departmentId: line!.departmentId, userId: other.id, reportsToId: manager.id });
  });
  const several = (ids: string[], more: object = {}) => {
    const { recipientId: _one, ...words } = draft("");
    return as(manager.cookie, "POST", "/memos/batches", { ...words, recipientIds: ids, ...more });
  };

  it("gives each their own, filled in, and tells nobody about the others", async () => {
    const made = await several([worker.id, other.id, worker.id], {
      subject: "For {name}",
      body: "Dear {Name},\n{overdue tasks}\n{manager}",
    });
    expect(made.json()).toMatchObject({ memos: 2 });
    const url = `/memos/batches/${made.json().batchId}`;
    const drafts = (await as(manager.cookie, "GET", url)).json();
    expect(drafts.map((m: { subject: string }) => m.subject)).toEqual(["For Second", "For Worker"]);
    expect(drafts[0].body).toBe("Dear Second,\nnone on record\nManager");
    // Another manager's batch is not there, even for the one above.
    expect((await as(peer.cookie, "GET", url)).statusCode).toBe(404);

    expect((await as(manager.cookie, "POST", `${url}/issue`)).json()).toEqual({
      issued: 2,
      failed: [],
    });
    const theirs = (await as(worker.cookie, "GET", "/memos")).json();
    expect(theirs).toMatchObject([{ recipientName: "Worker", batchId: null }]);
    expect(JSON.stringify(theirs)).not.toContain("Second");
    expect((await queued()).map((j) => j.userIds)).toHaveLength(2);
  });

  it("writes none if one is out of reach, and issues the rest if one moves away", async () => {
    const refused = await several([worker.id, peer.id]);
    expect(refused.json().error.fields.recipientIds).toContain("your reporting line");
    expect(await db.select().from(memos)).toEqual([]);

    const { batchId } = (await several([worker.id, other.id])).json();
    await db
      .update(departmentUsers)
      .set({ reportsToId: head.id })
      .where(eq(departmentUsers.userId, other.id));
    const result = await as(manager.cookie, "POST", `/memos/batches/${batchId}/issue`);
    expect(result.json()).toMatchObject({ issued: 1, failed: [{ name: "Second" }] });
  });

  it("refuses a blank it cannot fill", async () => {
    const res = await several([worker.id], { body: "Dear {nmae}" });
    expect(res.json().error.fields.body).toContain("{nmae}");
  });
});

describe("templates", () => {
  const all = async (cookie: string) => (await as(cookie, "GET", "/memos/templates")).json();
  it("start ready-made, take a company's version, and go back", async () => {
    const before = await all(manager.cookie);
    expect(before.length).toBeGreaterThanOrEqual(7);
    const one = before.find((t: { readyId: string }) => t.readyId === "conduct");
    const { id: _id, ...words } = one;
    expect((await as(manager.cookie, "POST", "/memos/templates", words)).statusCode).toBe(403);
    expect((await as(worker.cookie, "GET", "/memos/templates")).statusCode).toBe(403);

    const saved = await as(admin, "POST", "/memos/templates", { ...words, isActive: false });
    expect(saved.statusCode, saved.body).toBe(201);
    // Off for those who write, still there for those who look after them.
    expect(await all(manager.cookie)).toHaveLength(before.length - 1);
    expect(await all(admin)).toHaveLength(before.length);
    expect((await as(admin, "POST", "/memos/templates", words)).statusCode).toBe(409);
    await as(admin, "DELETE", `/memos/templates/${saved.json().id}`);
    expect(await all(manager.cookie)).toEqual(before);
  });

  it("can be added, with a subject of their own that a memo may then use", async () => {
    const own = {
      ...{ name: "Phone use", type: "Phone at work", level: "reminder" },
      ...{ subject: "Phone", body: "Dear {name}" },
    };
    expect((await as(admin, "POST", "/memos/templates", own)).statusCode).toBe(201);
    const twice = await as(admin, "POST", "/memos/templates", { ...own, name: "phone USE" });
    expect(twice.statusCode).toBe(409);
    const memo = await as(
      manager.cookie,
      "POST",
      "/memos",
      draft(worker.id, { type: "Phone at work" }),
    );
    expect(memo.statusCode, memo.body).toBe(201);
  });
});

describe("after it is issued", () => {
  it("chases the reply, tells the writer none came, then says to look again", async () => {
    const replyBy = addDays(today, 2);
    const followUpOn = addDays(today, 5);
    const id = await issued({ replyBy, followUpOn });
    await as(worker.cookie, "POST", `/memos/${id}/acknowledge`, {});
    const noon = startOfDayIn(today, await timezoneFor(COMPANY)).getTime() + 12 * 3_600_000;
    const on = async (days: number, hours = 0) => {
      await getNotificationQueue().drain(true);
      const at = new Date(noon + days * 86_400_000 + hours * 3_600_000);
      await runMemoReminders(at);
      return (await queued()).map((j) => [j.type, j.userIds]);
    };
    expect(await on(1)).toEqual([]);
    expect(await on(2, -6)).toEqual([]); // not at six in the morning
    expect(await on(2)).toEqual([["memo.reply-due", [worker.id]]]);
    expect(await on(2, 1)).toEqual([]);
    expect(await on(3)).toEqual([["memo.no-reply", [manager.id]]]);
    expect(await on(5)).toEqual([["memo.follow-up", [manager.id]]]);
    expect(await on(6)).toEqual([]);
  });

  it("says nothing of a reply that came", async () => {
    const id = await issued({ replyBy: today });
    await as(worker.cookie, "POST", `/memos/${id}/acknowledge`, { reply: "Sorry" });
    await getNotificationQueue().drain(true);
    await runMemoReminders(new Date(Date.now() + 2 * 86_400_000));
    expect(await queued()).toEqual([]);
  });

  it("closes with how it went, even unanswered once the day comes, and leads to the next", async () => {
    const id = await issued({ followUpOn: addDays(today, 5) });
    const close = () =>
      as(manager.cookie, "POST", `/memos/${id}/close`, { outcome: "not_improved" });
    expect((await close()).statusCode).toBe(409);
    await db.update(memos).set({ followUpOn: today }).where(eq(memos.id, id));
    expect((await close()).json()).toMatchObject({ status: "closed", outcome: "not_improved" });

    const next = await as(manager.cookie, "POST", "/memos", draft(worker.id, { followsId: id }));
    expect(next.json().follows).toMatchObject({ id, number: 1 });
    const span = `/memos/summary?from=${addDays(today, -40)}&to=${today}`;
    expect((await as(manager.cookie, "GET", span)).json()).toMatchObject({
      people: [{ id: worker.id, warnings: 1, notImproved: 1 }],
      types: [{ type: "Irregularity", warnings: 1 }],
      months: [{ month: today.slice(0, 7), warnings: 1 }],
    });
    expect((await as(peer.cookie, "GET", span)).json().people).toEqual([]);
  });

  it("still opens one issued before any of this existed", async () => {
    const id = await issued({ evidence: { from: today, to: today, kinds: ["tasks"] } });
    const old = { from: today, to: today, tasks: [], routines: null, activity: null };
    await db
      .update(memos)
      .set({ evidence: old as never, notes: null })
      .where(eq(memos.id, id));
    const res = await as(worker.cookie, "GET", `/memos/${id}`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ notes: [], evidence: { late: null } });
  });

  it("will not issue with a reply day that has passed", async () => {
    const made = await as(manager.cookie, "POST", "/memos", draft(worker.id, { replyBy: today }));
    await db
      .update(memos)
      .set({ replyBy: addDays(today, -1) })
      .where(eq(memos.id, made.json().id));
    const res = await as(manager.cookie, "POST", `/memos/${made.json().id}/issue`);
    expect(res.json().error.fields.replyBy).toContain("has passed");
  });
});

describe("the reports", () => {
  const run = (cookie: string, source: string) =>
    as(cookie, "POST", "/reports/run", {
      definition: {
        source,
        range: "custom",
        from: `${addDays(today, -5)}T00:00:00.000Z`,
        to: `${addDays(today, 2)}T00:00:00.000Z`,
        grouping: "none",
        filters: {},
      },
    });
  const rows = async (cookie: string, source: string) => {
    const res = await run(cookie, source);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.body).not.toContain(SECRET);
    return res
      .json()
      .groups.flatMap((g: { rows: { cells: object }[] }) => g.rows.map((r) => r.cells));
  };

  it("hold what the reader may read, and never a memo to the reader", async () => {
    const first = await issued();
    await issued({ level: "reminder" });
    await as(manager.cookie, "POST", `/memos/${first}/withdraw`, { reason: "Wrong person" });

    // Withdrawn stays on the register, and counts for nothing.
    expect(await rows(manager.cookie, "memo_register")).toMatchObject([
      { memoNo: "1", person: "Worker", level: "Warning", status: "Withdrawn", issuedBy: "Manager" },
      { memoNo: "2", person: "Worker", level: "Reminder", status: "Not read yet", outcome: "—" },
    ]);
    expect(await rows(manager.cookie, "memo_people")).toMatchObject([
      { person: "Worker", reminders: "1", warnings: "0" },
    ]);
    // A peer holds the same role and is told nothing.
    expect(await rows(peer.cookie, "memo_register")).toEqual([]);

    // Even with every right there is, the person finds nothing about themselves.
    expect((await run(worker.cookie, "memo_register")).statusCode).toBe(403);
    const [all] = await db.select().from(roles).where(eq(roles.name, "Memo admin"));
    const [group] = await db.insert(groups).values({ name: "Everything" }).returning();
    await db.insert(groupRoles).values({ groupId: group!.id, roleId: all!.id });
    await db.insert(groupUsers).values({ groupId: group!.id, userId: worker.id });
    expect(await rows(worker.cookie, "memo_register")).toEqual([]);
    expect(await rows(worker.cookie, "memo_people")).toEqual([]);
  });

  it("are listed only while the feature is on", async () => {
    const listed = async () =>
      (await as(manager.cookie, "GET", "/report-views"))
        .json()
        .map((v: { name: string }) => v.name);
    expect(await listed()).toEqual(expect.arrayContaining(["Memo register", "Memos by person"]));
    await as(admin, "PUT", `/companies/${COMPANY}/features/memos`, { enabled: false });
    expect(await listed()).not.toContain("Memo register");
    expect((await run(manager.cookie, "memo_register")).statusCode).toBe(404);
  });
});
