// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memos: who may write to whom, who may read, and what may still change.
//
// Read by the person it is to, the person who wrote it, that writer's managers, and
// anybody with memos:read-all. To everyone else it does not exist, so every refusal to
// read is a 404: that somebody has been given a warning is itself private. For the same
// reason a notification never says what a memo is about.
import { randomUUID } from "node:crypto";

import {
  type AuthContext,
  ERROR_CODES,
  type FieldErrors,
  type IssuedBatch,
  MEMO_EVIDENCE_KINDS,
  MEMO_FIGURE_DAYS,
  MEMO_SETTINGS,
  type Memo,
  type MemoDetail,
  type MemoEvidence,
  type MemoInput,
  type MemoPerson,
  type MemoSettings,
  type MemosInput,
  PERMISSIONS,
  addDays,
  can,
  civilDay,
  fillPlaceholders,
  formatDate,
  memoEvidenceSchema,
  placeholdersIn,
} from "@reportly/shared";

import { AppError } from "@/core/errors.js";
import { logger } from "@/core/logger.js";
import { notify } from "@/core/queue/notifications.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { getCompanySetting, getSystemSetting, setCompanySetting } from "@/core/settings/service.js";
import { hourIn, startOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";
import { downlineOf } from "@/features/departments/repo.js";
import { listNotes, notesOf } from "@/features/memos/people-repo.js";
import * as repo from "@/features/memos/repo.js";
import { templates } from "@/features/memos/template-service.js";
import { lastActivityFor } from "@/features/reports/silence-repo.js";
import { myOccurrences } from "@/features/routines/service.js";

const notFound = () => new AppError(404, ERROR_CODES.NOT_FOUND, "Memo not found");
const invalid = (message: string, fields?: FieldErrors) =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, undefined, fields);
const changed = () =>
  new AppError(409, ERROR_CODES.CONFLICT, "This memo has changed. Open it again.");

export async function requireMemos(ctx: AuthContext): Promise<string> {
  if (!ctx.companyId) throw invalid("Pick a company first (X-Company-Id)");
  if (!(await isFeatureOn("memos", ctx.companyId))) throw notFound();
  return ctx.companyId;
}

export const settings = async (companyId: string): Promise<MemoSettings> =>
  (await getCompanySetting(MEMO_SETTINGS, companyId)) ?? (await getSystemSetting(MEMO_SETTINGS));
export function saveSettings(companyId: string, input: MemoSettings): Promise<MemoSettings> {
  const seen = new Set(input.types.map((t) => t.toLowerCase()));
  if (seen.size < input.types.length) {
    throw invalid("Two types have the same name.", { types: "Two types have the same name." });
  }
  return setCompanySetting(MEMO_SETTINGS, companyId, input);
}

const below = async (userId: string) => [
  ...new Set((await downlineOf(userId)).map((r) => r.userId).filter((id) => id !== userId)),
];

/* ---------------------------------- reading --------------------------------- */

const iso = (at: Date | null) => at?.toISOString() ?? null;

/** That others got the same words is for their writer to know, and nobody else. */
export const toMemo = (row: repo.MemoRow, readerId: string): Memo => ({
  id: row.id,
  number: row.number,
  status: row.status as Memo["status"],
  type: row.type,
  level: row.level as Memo["level"],
  subject: row.subject,
  recipientId: row.recipientId,
  recipientName: row.recipientName,
  issuerId: row.issuerId,
  issuerName: row.issuerName,
  createdAt: row.createdAt.toISOString(),
  issuedAt: iso(row.issuedAt),
  acknowledgedAt: iso(row.acknowledgedAt),
  repliedAt: iso(row.repliedAt),
  replyBy: row.replyBy,
  followUpOn: row.followUpOn,
  outcome: row.outcome as Memo["outcome"],
  batchId: row.issuerId === readerId ? row.batchId : null,
});

/** Whose memos and notes the caller reads besides their own. Null is everybody's. */
export const writersFor = async (ctx: AuthContext): Promise<string[] | null> =>
  can(ctx, PERMISSIONS.MEMOS_READ_ALL) ? null : below(ctx.userId);

export async function list(
  ctx: AuthContext,
  companyId: string,
  recipientId?: string,
): Promise<Memo[]> {
  const rows = await repo.listMemos(companyId, ctx.userId, await writersFor(ctx), recipientId);
  return rows.map((row) => toMemo(row, ctx.userId));
}

/** The memo, if this person may know it exists. */
async function readable(ctx: AuthContext, companyId: string, id: string) {
  const row = await repo.getMemo(companyId, id);
  if (!row) throw notFound();
  if (row.issuerId === ctx.userId) return row;
  if (row.status === "draft") throw notFound();
  if (row.recipientId === ctx.userId || can(ctx, PERMISSIONS.MEMOS_READ_ALL)) return row;
  if (row.issuerId && (await below(ctx.userId)).includes(row.issuerId)) return row;
  throw notFound();
}

export async function detail(ctx: AuthContext, companyId: string, id: string): Promise<MemoDetail> {
  const row = await readable(ctx, companyId, id);
  const draft = row.status === "draft";
  const mine = row.issuerId === ctx.userId;
  const toMe = row.recipientId === ctx.userId;
  // Nobody closes or withdraws the memo they were given, whatever else they may do.
  const inCharge = !toMe && (mine || can(ctx, PERMISSIONS.MEMOS_MANAGE));
  const wanted = row.evidenceWanted;
  const lookAgain = row.followUpOn !== null && row.followUpOn <= (await todayFor(companyId));
  const follows = row.followsId ? await repo.getMemo(companyId, row.followsId) : null;
  return {
    ...toMemo(row, ctx.userId),
    companyName: row.companyName,
    recipientDesignation: row.recipientDesignation,
    issuerDesignation: row.issuerDesignation,
    body: row.body,
    evidenceWanted: draft ? wanted : null,
    evidence:
      draft && wanted && row.recipientId
        ? await gather(companyId, row.recipientId, wanted)
        : // Parsed, so one from before a kind of evidence existed reads as not having it.
          row.evidence && memoEvidenceSchema.parse(row.evidence),
    notes: draft ? await notesOf(id) : (row.notes ?? []),
    follows: follows && { id: follows.id, number: follows.number },
    reply: row.reply,
    closedAt: iso(row.closedAt),
    closedNote: row.closedNote,
    withdrawnAt: iso(row.withdrawnAt),
    withdrawnReason: row.withdrawnReason,
    may: {
      edit: draft && mine,
      acknowledge: toMe && row.status === "issued",
      reply: toMe && row.status === "acknowledged" && row.reply === null,
      // Not answering does not stop it being looked at on the day.
      close: inCharge && (row.status === "acknowledged" || (row.status === "issued" && lookAgain)),
      withdraw: inCharge && ["issued", "acknowledged", "closed"].includes(row.status),
      followUp:
        !toMe &&
        can(ctx, PERMISSIONS.MEMOS_ISSUE) &&
        ["issued", "acknowledged", "closed"].includes(row.status),
    },
  };
}

/* ---------------------------------- writing --------------------------------- */

/** Who this person may write to: their reporting line, or the company. Never themselves. */
export async function recipients(ctx: AuthContext, companyId: string): Promise<MemoPerson[]> {
  const people = await repo.peopleOf(
    companyId,
    can(ctx, PERMISSIONS.MEMOS_ISSUE_ANY) ? undefined : await below(ctx.userId),
  );
  return people.filter((p) => p.id !== ctx.userId);
}

/** Refuses anybody outside `recipients`, and answers with the names as they are now. */
async function checkedAll(
  ctx: AuthContext,
  companyId: string,
  recipientIds: string[],
  field = "recipientId",
) {
  const allowed = new Map((await recipients(ctx, companyId)).map((p) => [p.id, p]));
  if (recipientIds.some((id) => !allowed.has(id))) {
    const message = can(ctx, PERMISSIONS.MEMOS_ISSUE_ANY)
      ? "Choose somebody in this company."
      : "You can only write to people in your reporting line.";
    throw invalid(message, { [field]: message });
  }
  const from = await repo.personById(ctx.userId);
  return recipientIds.map((id) => ({
    recipientName: allowed.get(id)!.name,
    recipientDesignation: allowed.get(id)!.designation,
    issuerName: from?.name ?? "",
    issuerDesignation: from?.designation ?? null,
  }));
}
const checked = async (ctx: AuthContext, companyId: string, recipientId: string) =>
  (await checkedAll(ctx, companyId, [recipientId]))[0]!;

export async function checkType(companyId: string, type: string): Promise<void> {
  const { types } = await settings(companyId);
  if (types.includes(type)) return;
  // A template's own subject is as good as one on the list.
  if ((await templates(companyId)).some((t) => t.type === type)) return;
  const message = `Choose one of: ${types.join(", ")}.`;
  throw invalid(message, { type: message });
}

async function checkDays(
  companyId: string,
  { replyBy, followUpOn }: Pick<MemoInput, "replyBy" | "followUpOn">,
): Promise<void> {
  const today = await todayFor(companyId);
  const message = "This day has passed. Choose a later one.";
  if (replyBy && replyBy < today) throw invalid(message, { replyBy: message });
  if (followUpOn && followUpOn < today) throw invalid(message, { followUpOn: message });
}

/** Notes the caller can read, about these people, that no other memo has taken. */
async function checkNotes(
  ctx: AuthContext,
  companyId: string,
  noteIds: string[],
  people: string[],
  memoId: string | null,
): Promise<void> {
  if (noteIds.length === 0) return;
  const ids = [...new Set(noteIds)];
  const found = await listNotes(companyId, ctx.userId, await writersFor(ctx), { ids });
  const usable = found.filter(
    (n) => people.includes(n.personId) && (n.memoId === null || n.memoId === memoId),
  );
  if (usable.length < ids.length) {
    const message = "One of the notes is no longer free to use. Choose again.";
    throw invalid(message, { noteIds: message });
  }
}

/** The words with this person's own particulars in the blanks. */
async function filled(
  companyId: string,
  input: MemoInput,
  names: { recipientName: string; recipientDesignation: string | null; issuerName: string },
): Promise<MemoInput> {
  const blanks = placeholdersIn(`${input.subject}\n${input.body}`);
  if (blanks.length === 0) return input;
  const today = await todayFor(companyId);
  const span = input.evidence ?? { from: addDays(today, 1 - MEMO_FIGURE_DAYS), to: today };
  const kinds = (
    [
      ["overdue_tasks", "tasks"],
      ["late_tasks", "late"],
      ["missed_routines", "routines"],
    ] as const
  ).flatMap(([blank, kind]) => (blanks.includes(blank) ? [kind] : []));
  const found =
    kinds.length > 0
      ? await gather(companyId, input.recipientId, { from: span.from, to: span.to, kinds })
      : null;
  const listed = (rows: string[] | undefined) =>
    rows && rows.length > 0 ? rows.map((row) => `- ${row}`).join("\n") : "none on record";
  const values = {
    name: names.recipientName,
    designation: names.recipientDesignation ?? "",
    manager: names.issuerName,
    company: await repo.companyName(companyId),
    period: `${formatDate(span.from)} to ${formatDate(span.to)}`,
    reply_by: input.replyBy ? formatDate(input.replyBy) : "the end of this week",
    overdue_tasks: listed(found?.tasks?.map((t) => `${t.title}, due ${formatDate(t.dueOn)}`)),
    late_tasks: listed(
      found?.late?.map(
        (t) => `${t.title}, due ${formatDate(t.dueOn)}, finished ${formatDate(t.doneOn)}`,
      ),
    ),
    missed_routines: listed(found?.routines?.map((o) => `${o.title}, ${formatDate(o.day)}`)),
  };
  return {
    ...input,
    subject: fillPlaceholders(input.subject, values).slice(0, 200),
    body: fillPlaceholders(input.body, values),
  };
}

async function checkFollows(ctx: AuthContext, companyId: string, input: MemoInput) {
  if (!input.followsId) return;
  const before = await readable(ctx, companyId, input.followsId);
  if (before.recipientId !== input.recipientId || before.status === "draft") {
    throw invalid("A memo can only come after an earlier one to the same person.");
  }
}

export async function create(
  ctx: AuthContext,
  companyId: string,
  input: MemoInput,
): Promise<MemoDetail> {
  const names = await checked(ctx, companyId, input.recipientId);
  await checkType(companyId, input.type);
  await checkDays(companyId, input);
  await checkFollows(ctx, companyId, input);
  await checkNotes(ctx, companyId, input.noteIds, [input.recipientId], null);
  const draft = { input: await filled(companyId, input, names), names };
  const [id] = await repo.insertDrafts(companyId, ctx.userId, [draft], null);
  return detail(ctx, companyId, id!);
}

/** One draft each for several people, filled in for each, to read through together. */
export async function createSeveral(
  ctx: AuthContext,
  companyId: string,
  { recipientIds, ...input }: MemosInput,
): Promise<{ batchId: string; ids: string[] }> {
  const people = [...new Set(recipientIds)];
  const names = await checkedAll(ctx, companyId, people, "recipientIds");
  await checkType(companyId, input.type);
  await checkDays(companyId, input);
  await checkNotes(ctx, companyId, input.noteIds, people, null);
  const drafts: repo.NewDraft[] = [];
  for (const [i, recipientId] of people.entries()) {
    const theirs: MemoInput = { ...input, recipientId, followsId: null };
    drafts.push({ input: await filled(companyId, theirs, names[i]!), names: names[i]! });
  }
  const batchId = randomUUID();
  return { batchId, ids: await repo.insertDrafts(companyId, ctx.userId, drafts, batchId) };
}

/** Memos the caller wrote together. */
export async function batch(
  ctx: AuthContext,
  companyId: string,
  batchId: string,
): Promise<MemoDetail[]> {
  const rows = await repo.batchIds(companyId, ctx.userId, batchId);
  if (rows.length === 0) throw notFound();
  const found: MemoDetail[] = [];
  for (const { id } of rows) found.push(await detail(ctx, companyId, id));
  return found;
}

/** Issue every draft left in a batch. One that cannot be does not hold up the others. */
export async function issueBatch(
  ctx: AuthContext,
  companyId: string,
  batchId: string,
): Promise<IssuedBatch & { ids: string[] }> {
  const rows = await repo.batchIds(companyId, ctx.userId, batchId);
  if (rows.length === 0) throw notFound();
  const ids: string[] = [];
  const failed: IssuedBatch["failed"] = [];
  for (const row of rows.filter((r) => r.status === "draft")) {
    try {
      await issue(ctx, companyId, row.id);
      ids.push(row.id);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      failed.push({ name: row.name, message: err.message });
    }
  }
  return { issued: ids.length, failed, ids };
}

/** A draft of the caller's own. Nobody else can so much as see one. */
async function ownDraft(ctx: AuthContext, companyId: string, id: string) {
  const row = await readable(ctx, companyId, id);
  if (row.issuerId !== ctx.userId) throw notFound();
  if (row.status !== "draft") {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      "An issued memo cannot be changed. Withdraw it and write another.",
    );
  }
  return row;
}

export async function update(
  ctx: AuthContext,
  companyId: string,
  id: string,
  input: MemoInput,
): Promise<MemoDetail> {
  const row = await ownDraft(ctx, companyId, id);
  const names = await checked(ctx, companyId, input.recipientId);
  if (input.type !== row.type) await checkType(companyId, input.type);
  await checkDays(companyId, input);
  await checkFollows(ctx, companyId, input);
  await checkNotes(ctx, companyId, input.noteIds, [input.recipientId], id);
  if (!(await repo.updateDraft(id, await filled(companyId, input, names), names))) throw changed();
  return detail(ctx, companyId, id);
}

export async function discard(ctx: AuthContext, companyId: string, id: string): Promise<void> {
  await ownDraft(ctx, companyId, id);
  if (!(await repo.discardDraft(id))) throw changed();
}

const tell = (
  type: string,
  companyId: string,
  actorUserId: string | null,
  to: string | null,
  id: string,
  title: string,
) =>
  to
    ? notify({
        type,
        companyId,
        actorUserId,
        userIds: [to],
        title,
        // Where to read it, and nothing of what it says: this goes to inboxes and phones.
        body: "Open it in Reportly to read it.",
        link: `/memos/${id}`,
        entityKind: "memo",
        entityId: id,
      })
    : Promise.resolve();

export async function issue(ctx: AuthContext, companyId: string, id: string): Promise<MemoDetail> {
  const row = await ownDraft(ctx, companyId, id);
  // Checked again: the person may have moved to another manager since it was written.
  const names = await checked(ctx, companyId, row.recipientId ?? "");
  await checkDays(companyId, row);
  const evidence = row.evidenceWanted
    ? await gather(companyId, row.recipientId!, row.evidenceWanted)
    : null;
  const number = await repo.issueDraft(companyId, id, {
    ...names,
    evidence,
    notes: await notesOf(id),
    issuedAt: new Date(),
  });
  if (number === null) throw changed();
  await tell(
    "memo.issued",
    companyId,
    ctx.userId,
    row.recipientId,
    id,
    `${names.issuerName} has sent you a memo`,
  );
  return detail(ctx, companyId, id);
}

export async function acknowledge(
  ctx: AuthContext,
  companyId: string,
  id: string,
  reply: string | null,
): Promise<MemoDetail> {
  const row = await readable(ctx, companyId, id);
  if (row.recipientId !== ctx.userId) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "Only the person it is to can acknowledge it.");
  }
  const now = new Date();
  const moved = await repo.change(id, ["issued"], {
    status: "acknowledged",
    acknowledgedAt: now,
    ...(reply ? { reply, repliedAt: now } : {}),
  });
  if (!moved) throw changed();
  await tell(
    "memo.answered",
    companyId,
    ctx.userId,
    row.issuerId,
    id,
    `${row.recipientName} has ${reply ? "answered" : "acknowledged"} memo ${row.number}`,
  );
  return detail(ctx, companyId, id);
}

export async function reply(
  ctx: AuthContext,
  companyId: string,
  id: string,
  text: string,
): Promise<MemoDetail> {
  const row = await readable(ctx, companyId, id);
  if (row.recipientId !== ctx.userId) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "Only the person it is to can reply.");
  }
  if (!(await repo.saveReply(id, text))) throw changed();
  await tell(
    "memo.answered",
    companyId,
    ctx.userId,
    row.issuerId,
    id,
    `${row.recipientName} has answered memo ${row.number}`,
  );
  return detail(ctx, companyId, id);
}

async function inCharge(ctx: AuthContext, companyId: string, id: string) {
  const row = await readable(ctx, companyId, id);
  const allowed =
    row.recipientId !== ctx.userId &&
    (row.issuerId === ctx.userId || can(ctx, PERMISSIONS.MEMOS_MANAGE));
  if (!allowed) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "Only the person who issued it can do that.");
  }
  return row;
}

export async function close(
  ctx: AuthContext,
  companyId: string,
  id: string,
  { note, outcome }: { note: string | null; outcome: Memo["outcome"] },
): Promise<MemoDetail> {
  const row = await inCharge(ctx, companyId, id);
  const lookAgain = row.followUpOn !== null && row.followUpOn <= (await todayFor(companyId));
  const moved = await repo.change(id, lookAgain ? ["issued", "acknowledged"] : ["acknowledged"], {
    status: "closed",
    outcome,
    closedAt: new Date(),
    closedNote: note,
  });
  if (!moved) throw changed();
  return detail(ctx, companyId, id);
}

export async function withdraw(
  ctx: AuthContext,
  companyId: string,
  id: string,
  reason: string,
): Promise<MemoDetail> {
  const row = await inCharge(ctx, companyId, id);
  const moved = await repo.change(id, ["issued", "acknowledged", "closed"], {
    status: "withdrawn",
    withdrawnAt: new Date(),
    withdrawnReason: reason,
  });
  if (!moved) throw changed();
  // The one written in its place may rest on the same notes. This one keeps its copy.
  await repo.freeNotes(id);
  await tell(
    "memo.withdrawn",
    companyId,
    ctx.userId,
    row.recipientId,
    id,
    `Memo ${row.number} to you has been withdrawn`,
  );
  return detail(ctx, companyId, id);
}

/* ---------------------------------- evidence -------------------------------- */

/** What the record says about somebody over a span, for the kinds asked for. */
async function gather(
  companyId: string,
  userId: string,
  { from, to, kinds }: NonNullable<MemoInput["evidence"]>,
): Promise<MemoEvidence> {
  const timeZone = await timezoneFor(companyId);
  const today = await todayFor(companyId);
  const start = startOfDayIn(from, timeZone);
  const end = startOfDayIn(addDays(to, 1), timeZone);
  const wants = (kind: (typeof kinds)[number]) => kinds.includes(kind);
  const [overdue, late, occurrences, filed, last] = await Promise.all([
    wants("tasks")
      ? repo.overdueTasks(companyId, userId, start, new Date(Math.min(end.getTime(), Date.now())))
      : null,
    wants("late") ? repo.lateTasks(companyId, userId, start, end) : null,
    wants("routines") ? myOccurrences(companyId, userId, from, addDays(to, 1)) : null,
    wants("activity") ? repo.entriesFiled(companyId, userId, start, end) : null,
    wants("activity") ? lastActivityFor([userId], companyId) : null,
  ]);
  const seen = last?.get(userId);
  const day = (at: Date | undefined) => (at ? civilDay(at, timeZone) : null);
  return {
    from,
    to,
    tasks: overdue?.map((t) => ({ title: t.title, dueOn: civilDay(t.dueAt!, timeZone) })) ?? null,
    late:
      late?.map((t) => ({
        title: t.title,
        dueOn: civilDay(t.dueAt!, timeZone),
        doneOn: civilDay(t.completedAt!, timeZone),
      })) ?? null,
    // Nobody did it, on a day that has passed. A shared routine a colleague did is done.
    routines:
      occurrences
        ?.filter((o) => o.state === "missed" && o.date < today)
        .slice(0, 100)
        .map((o) => ({ title: o.routineTitle, day: o.date })) ?? null,
    activity:
      filed === null
        ? null
        : {
            entriesFiled: filed,
            lastEntry: day(seen?.journal),
            lastTask: day(seen?.tasks),
            lastRoutine: day(seen?.routines),
          },
  };
}

/** The evidence for somebody the caller may write to, before anything is written. */
export async function preview(
  ctx: AuthContext,
  companyId: string,
  userId: string,
  from: string,
  to: string,
): Promise<MemoEvidence> {
  await checked(ctx, companyId, userId);
  return gather(companyId, userId, { from, to, kinds: [...MEMO_EVIDENCE_KINDS] });
}

/* ---------------------------------- reminder -------------------------------- */

/** The first hour of the day a date falls on that anybody should hear about it. */
const MORNING = 9;

/**
 * Remind people of memos they have not opened and replies that are due, and tell whoever
 * issued one that no reply came or that it is time to look again. Each is said once.
 */
export async function runMemoReminders(now = new Date()): Promise<{ reminded: number }> {
  let reminded = 0;
  for (const companyId of await repo.companiesWaiting()) {
    const say = async (type: string, to: string | null, id: string, title: string) => {
      reminded += 1;
      await tell(type, companyId, null, to, id, title);
    };
    try {
      if (!(await isFeatureOn("memos", companyId))) continue;
      const { remindAfterDays } = await settings(companyId);
      if (remindAfterDays !== null) {
        const before = new Date(now.getTime() - remindAfterDays * 86_400_000);
        for (const row of await repo.takeUnread(companyId, before)) {
          const title = `Memo ${row.number} is waiting for you to acknowledge it`;
          await say("memo.unread", row.recipientId, row.id, title);
        }
      }
      if (hourIn(await timezoneFor(companyId), now) < MORNING) continue;
      const today = await todayFor(companyId, now);
      for (const row of await repo.takeRepliesDue(companyId, today)) {
        await say(
          "memo.reply-due",
          row.recipientId,
          row.id,
          `Your reply to memo ${row.number} is due today`,
        );
      }
      for (const row of await repo.takeRepliesMissed(companyId, today)) {
        const title = `${row.recipientName} has not replied to memo ${row.number}`;
        await say("memo.no-reply", row.issuerId, row.id, title);
      }
      for (const row of await repo.takeFollowUps(companyId, today)) {
        const title = `Time to look again at memo ${row.number} to ${row.recipientName}`;
        await say("memo.follow-up", row.issuerId, row.id, title);
      }
    } catch (err) {
      logger.error({ err, feature: "memos", companyId }, "Memo reminders failed");
    }
  }
  return { reminded };
}
