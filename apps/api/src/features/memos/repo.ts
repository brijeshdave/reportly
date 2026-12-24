// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memo storage. Every change of status names the statuses it may start from, so two
// people acting at once cannot both succeed.
import type { MemoInput, MemoStatus } from "@reportly/shared";
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";

import { db } from "@/core/db/index.js";
import {
  companies,
  designations,
  journalEntries,
  memoNotes,
  memos,
  taskAssignees,
  tasks,
  userCompanies,
  users,
} from "@/core/db/schema.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type MemoRow = typeof memos.$inferSelect;
/** More than anybody reads. The newest are the ones kept. */
const LIST_LIMIT = 500;

/** Memos the reader may see: to them, by them, or by one of `issuers`; null is anybody's. */
export function listMemos(
  companyId: string,
  readerId: string,
  issuers: string[] | null,
  recipientId?: string,
): Promise<MemoRow[]> {
  const theirs = and(
    ne(memos.status, "draft"),
    issuers === null
      ? undefined
      : or(
          eq(memos.recipientId, readerId),
          issuers.length > 0 ? inArray(memos.issuerId, issuers) : undefined,
        ),
  );
  return db
    .select()
    .from(memos)
    .where(
      and(
        eq(memos.companyId, companyId),
        recipientId ? eq(memos.recipientId, recipientId) : undefined,
        or(eq(memos.issuerId, readerId), theirs),
      ),
    )
    .orderBy(desc(sql`coalesce(${memos.issuedAt}, ${memos.createdAt})`))
    .limit(LIST_LIMIT);
}

export async function getMemo(companyId: string, id: string) {
  const [row] = await db
    .select({ ...getTableColumns(memos), companyName: companies.name })
    .from(memos)
    .innerJoin(companies, eq(companies.id, memos.companyId))
    .where(and(eq(memos.companyId, companyId), eq(memos.id, id)));
  return row ?? null;
}

export async function companyName(id: string): Promise<string> {
  const [row] = await db
    .select({ name: companies.name })
    .from(companies)
    .where(eq(companies.id, id));
  return row?.name ?? "";
}

const person = { id: users.id, name: users.name, designation: designations.name };

/** Active people of the company. With `among`, only those of them. */
export async function peopleOf(companyId: string, among?: string[]) {
  if (among?.length === 0) return [];
  return db
    .select(person)
    .from(users)
    .innerJoin(userCompanies, eq(userCompanies.userId, users.id))
    .leftJoin(designations, eq(designations.id, users.designationId))
    .where(
      and(
        eq(userCompanies.companyId, companyId),
        eq(users.status, "active"),
        among ? inArray(users.id, among) : undefined,
      ),
    )
    .orderBy(asc(users.name));
}

export async function personById(id: string) {
  const [row] = await db
    .select(person)
    .from(users)
    .leftJoin(designations, eq(designations.id, users.designationId))
    .where(eq(users.id, id));
  return row ?? null;
}

interface Names {
  recipientName: string;
  recipientDesignation: string | null;
  issuerName: string;
  issuerDesignation: string | null;
}

const draftOf = ({ evidence, noteIds: _noteIds, ...input }: MemoInput, names: Names) => ({
  ...input,
  ...names,
  evidenceWanted: evidence,
});

export async function freeNotes(memoId: string): Promise<void> {
  await db.update(memoNotes).set({ memoId: null }).where(eq(memoNotes.memoId, memoId));
}

export interface NewDraft {
  input: MemoInput;
  names: Names;
}

/** Rest a draft on exactly these notes about its person, letting go of any others. */
async function linkNotes(tx: Tx, memoId: string, input: MemoInput): Promise<void> {
  await tx.update(memoNotes).set({ memoId: null }).where(eq(memoNotes.memoId, memoId));
  if (input.noteIds.length === 0) return;
  await tx
    .update(memoNotes)
    .set({ memoId })
    .where(
      and(
        inArray(memoNotes.id, input.noteIds),
        eq(memoNotes.personId, input.recipientId),
        isNull(memoNotes.memoId),
      ),
    );
}

/** All of them or none, so a slip half way does not leave some people written to twice. */
export async function insertDrafts(
  companyId: string,
  issuerId: string,
  drafts: NewDraft[],
  batchId: string | null,
): Promise<string[]> {
  return db.transaction(async (tx) => {
    const ids: string[] = [];
    for (const { input, names } of drafts) {
      const [row] = await tx
        .insert(memos)
        .values({ companyId, issuerId, batchId, ...draftOf(input, names) })
        .returning({ id: memos.id });
      await linkNotes(tx, row!.id, input);
      ids.push(row!.id);
    }
    return ids;
  });
}

export async function updateDraft(id: string, input: MemoInput, names: Names): Promise<boolean> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(memos)
      .set({ ...draftOf(input, names), updatedAt: new Date() })
      .where(and(eq(memos.id, id), eq(memos.status, "draft")))
      .returning({ id: memos.id });
    if (rows.length > 0) await linkNotes(tx, id, input);
    return rows.length > 0;
  });
}

/** The caller's own memos written together, by name. */
export async function batchIds(companyId: string, issuerId: string, batchId: string) {
  const rows = await db
    .select({ id: memos.id, status: memos.status, name: memos.recipientName })
    .from(memos)
    .where(
      and(eq(memos.companyId, companyId), eq(memos.issuerId, issuerId), eq(memos.batchId, batchId)),
    )
    .orderBy(asc(memos.recipientName));
  return rows;
}

/** Only ever a draft: nobody but its writer has seen it. */
export async function discardDraft(id: string): Promise<boolean> {
  const rows = await db
    .delete(memos)
    .where(and(eq(memos.id, id), eq(memos.status, "draft")))
    .returning({ id: memos.id });
  return rows.length > 0;
}

/** Issue a draft, giving it the company's next number. Null if it is no longer one. */
export async function issueDraft(
  companyId: string,
  id: string,
  set: Names & { evidence: MemoRow["evidence"]; notes: MemoRow["notes"]; issuedAt: Date },
): Promise<number | null> {
  return db.transaction(async (tx) => {
    // Held to the end, so two issued together cannot take the same number.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`memos:${companyId}`}))`);
    const [top] = await tx
      .select({ number: sql<number>`coalesce(max(${memos.number}), 0)::int` })
      .from(memos)
      .where(eq(memos.companyId, companyId));
    const number = (top?.number ?? 0) + 1;
    const rows = await tx
      .update(memos)
      .set({ ...set, number, status: "issued", updatedAt: set.issuedAt })
      .where(and(eq(memos.id, id), eq(memos.status, "draft")))
      .returning({ id: memos.id });
    return rows.length > 0 ? number : null;
  });
}

/** Move a memo on, if it is still where the caller saw it. */
export async function change(
  id: string,
  from: MemoStatus[],
  set: Partial<typeof memos.$inferInsert>,
): Promise<boolean> {
  const rows = await db
    .update(memos)
    .set({ ...set, updatedAt: new Date() })
    .where(and(eq(memos.id, id), inArray(memos.status, from)))
    .returning({ id: memos.id });
  return rows.length > 0;
}

/** One reply, ever: what was answered to must not change after it is read. */
export async function saveReply(id: string, reply: string): Promise<boolean> {
  const rows = await db
    .update(memos)
    .set({ reply, repliedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(memos.id, id), eq(memos.status, "acknowledged"), isNull(memos.reply)))
    .returning({ id: memos.id });
  return rows.length > 0;
}

const OPEN: MemoStatus[] = ["issued", "acknowledged"];

/** Companies with a memo somebody may still have to be told about. */
export async function companiesWaiting(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ companyId: memos.companyId })
    .from(memos)
    .where(inArray(memos.status, OPEN));
  return rows.map((r) => r.companyId);
}

const told = {
  id: memos.id,
  number: memos.number,
  recipientId: memos.recipientId,
  recipientName: memos.recipientName,
  issuerId: memos.issuerId,
};

/** Replies due by today that have not come. Marked, so each person is told once. */
export function takeRepliesDue(companyId: string, today: string) {
  return db
    .update(memos)
    .set({ replyRemindedAt: new Date() })
    .where(
      and(
        eq(memos.companyId, companyId),
        inArray(memos.status, OPEN),
        isNull(memos.reply),
        isNull(memos.replyRemindedAt),
        eq(memos.replyBy, today),
      ),
    )
    .returning(told);
}

export function takeRepliesMissed(companyId: string, today: string) {
  return db
    .update(memos)
    .set({ noReplyToldAt: new Date() })
    .where(
      and(
        eq(memos.companyId, companyId),
        inArray(memos.status, OPEN),
        isNull(memos.reply),
        isNull(memos.noReplyToldAt),
        lt(memos.replyBy, today),
      ),
    )
    .returning(told);
}

export function takeFollowUps(companyId: string, today: string) {
  return db
    .update(memos)
    .set({ followUpToldAt: new Date() })
    .where(
      and(
        eq(memos.companyId, companyId),
        inArray(memos.status, OPEN),
        isNull(memos.followUpToldAt),
        lte(memos.followUpOn, today),
      ),
    )
    .returning(told);
}

/** Mark the unread as reminded and hand them back, so each is only told once. */
export function takeUnread(companyId: string, issuedBefore: Date) {
  return db
    .update(memos)
    .set({ remindedAt: new Date() })
    .where(
      and(
        eq(memos.companyId, companyId),
        eq(memos.status, "issued"),
        isNull(memos.remindedAt),
        lt(memos.issuedAt, issuedBefore),
        isNotNull(memos.recipientId),
      ),
    )
    .returning({ id: memos.id, number: memos.number, recipientId: memos.recipientId });
}

/* --------------------------------- evidence -------------------------------- */

/** Their tasks that fell due in the span and are still open. */
export function overdueTasks(companyId: string, userId: string, from: Date, before: Date) {
  return db
    .select({ title: tasks.title, dueAt: tasks.dueAt })
    .from(tasks)
    .innerJoin(taskAssignees, eq(taskAssignees.taskId, tasks.id))
    .where(
      and(
        eq(tasks.companyId, companyId),
        eq(taskAssignees.userId, userId),
        notInArray(tasks.state, ["done", "cancelled"]),
        gte(tasks.dueAt, from),
        lt(tasks.dueAt, before),
      ),
    )
    .orderBy(asc(tasks.dueAt))
    .limit(50);
}

/** Their tasks finished in the span, after the day they were due. */
export function lateTasks(companyId: string, userId: string, from: Date, before: Date) {
  return db
    .select({ title: tasks.title, dueAt: tasks.dueAt, completedAt: tasks.completedAt })
    .from(tasks)
    .innerJoin(taskAssignees, eq(taskAssignees.taskId, tasks.id))
    .where(
      and(
        eq(tasks.companyId, companyId),
        eq(taskAssignees.userId, userId),
        eq(tasks.state, "done"),
        gt(tasks.completedAt, tasks.dueAt),
        gte(tasks.completedAt, from),
        lt(tasks.completedAt, before),
      ),
    )
    .orderBy(asc(tasks.completedAt))
    .limit(50);
}

export async function entriesFiled(
  companyId: string,
  userId: string,
  from: Date,
  before: Date,
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.companyId, companyId),
        eq(journalEntries.authorId, userId),
        eq(journalEntries.state, "submitted"),
        gte(journalEntries.reportDate, from),
        lt(journalEntries.reportDate, before),
      ),
    );
  return row?.n ?? 0;
}
