// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memos: who may write to whom, who may read, and what may still change.
//
// Read by the person it is to, the person who wrote it, that writer's managers, and
// anybody with memos:read-all. To everyone else it does not exist, so every refusal to
// read is a 404: that somebody has been given a warning is itself private. For the same
// reason a notification never says what a memo is about.
import {
  type AuthContext,
  ERROR_CODES,
  type FieldErrors,
  MEMO_SETTINGS,
  type Memo,
  type MemoDetail,
  type MemoEvidence,
  type MemoInput,
  type MemoPerson,
  type MemoSettings,
  PERMISSIONS,
  addDays,
  can,
  civilDay,
} from "@reportly/shared";

import { AppError } from "@/core/errors.js";
import { logger } from "@/core/logger.js";
import { notify } from "@/core/queue/notifications.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { getCompanySetting, getSystemSetting, setCompanySetting } from "@/core/settings/service.js";
import { startOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";
import { downlineOf } from "@/features/departments/repo.js";
import * as repo from "@/features/memos/repo.js";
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

const toMemo = (row: repo.MemoRow): Memo => ({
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
});

export async function list(ctx: AuthContext, companyId: string): Promise<Memo[]> {
  const issuers = can(ctx, PERMISSIONS.MEMOS_READ_ALL) ? null : await below(ctx.userId);
  return (await repo.listMemos(companyId, ctx.userId, issuers)).map(toMemo);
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
  return {
    ...toMemo(row),
    companyName: row.companyName,
    recipientDesignation: row.recipientDesignation,
    issuerDesignation: row.issuerDesignation,
    body: row.body,
    evidenceWanted: draft ? wanted : null,
    evidence:
      draft && wanted && row.recipientId
        ? await gather(companyId, row.recipientId, wanted)
        : row.evidence,
    reply: row.reply,
    closedAt: iso(row.closedAt),
    closedNote: row.closedNote,
    withdrawnAt: iso(row.withdrawnAt),
    withdrawnReason: row.withdrawnReason,
    may: {
      edit: draft && mine,
      acknowledge: toMe && row.status === "issued",
      reply: toMe && row.status === "acknowledged" && row.reply === null,
      close: inCharge && row.status === "acknowledged",
      withdraw: inCharge && ["issued", "acknowledged", "closed"].includes(row.status),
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

/** Refuses anybody outside `recipients`, and answers with both names as they are now. */
async function checked(ctx: AuthContext, companyId: string, recipientId: string) {
  const to = (await recipients(ctx, companyId)).find((p) => p.id === recipientId);
  if (!to) {
    const message = can(ctx, PERMISSIONS.MEMOS_ISSUE_ANY)
      ? "Choose somebody in this company."
      : "You can only write to people in your reporting line.";
    throw invalid(message, { recipientId: message });
  }
  const from = await repo.personById(ctx.userId);
  return {
    recipientName: to.name,
    recipientDesignation: to.designation,
    issuerName: from?.name ?? "",
    issuerDesignation: from?.designation ?? null,
  };
}

async function checkType(companyId: string, type: string): Promise<void> {
  const { types } = await settings(companyId);
  if (!types.includes(type)) {
    const message = `Choose one of: ${types.join(", ")}.`;
    throw invalid(message, { type: message });
  }
}

export async function create(
  ctx: AuthContext,
  companyId: string,
  input: MemoInput,
): Promise<MemoDetail> {
  const names = await checked(ctx, companyId, input.recipientId);
  await checkType(companyId, input.type);
  const id = await repo.insertDraft(companyId, ctx.userId, input, names);
  return detail(ctx, companyId, id);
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
  if (!(await repo.updateDraft(id, input, names))) throw changed();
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
  const evidence = row.evidenceWanted
    ? await gather(companyId, row.recipientId!, row.evidenceWanted)
    : null;
  const number = await repo.issueDraft(companyId, id, {
    ...names,
    evidence,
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
  note: string | null,
): Promise<MemoDetail> {
  await inCharge(ctx, companyId, id);
  const moved = await repo.change(id, ["acknowledged"], {
    status: "closed",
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
  const [late, occurrences, filed, last] = await Promise.all([
    wants("tasks")
      ? repo.overdueTasks(companyId, userId, start, new Date(Math.min(end.getTime(), Date.now())))
      : null,
    wants("routines") ? myOccurrences(companyId, userId, from, addDays(to, 1)) : null,
    wants("activity") ? repo.entriesFiled(companyId, userId, start, end) : null,
    wants("activity") ? lastActivityFor([userId], companyId) : null,
  ]);
  const seen = last?.get(userId);
  const day = (at: Date | undefined) => (at ? civilDay(at, timeZone) : null);
  return {
    from,
    to,
    tasks: late?.map((t) => ({ title: t.title, dueOn: civilDay(t.dueAt!, timeZone) })) ?? null,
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
  return gather(companyId, userId, { from, to, kinds: ["tasks", "routines", "activity"] });
}

/* ---------------------------------- reminder -------------------------------- */

/** Remind people of memos they have not opened, once each. */
export async function runMemoReminders(now = new Date()): Promise<{ reminded: number }> {
  let reminded = 0;
  for (const companyId of await repo.companiesWaiting()) {
    try {
      if (!(await isFeatureOn("memos", companyId))) continue;
      const { remindAfterDays } = await settings(companyId);
      if (remindAfterDays === null) continue;
      const before = new Date(now.getTime() - remindAfterDays * 86_400_000);
      for (const row of await repo.takeUnread(companyId, before)) {
        reminded += 1;
        await tell(
          "memo.unread",
          companyId,
          null,
          row.recipientId,
          row.id,
          `Memo ${row.number} is waiting for you to acknowledge it`,
        );
      }
    } catch (err) {
      logger.error({ err, feature: "memos", companyId }, "Memo reminders failed");
    }
  }
  return { reminded };
}
