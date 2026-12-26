// Author: Brijesh Dave <https://github.com/brijeshdave>
// Notes about people, and the figures that say who may need a word.
import type { UpdateMemoNote } from "@reportly/shared";
import {
  and,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";

import { db } from "@/core/db/index.js";
import { memoNotes, memos, taskAssignees, tasks, users } from "@/core/db/schema.js";

/**
 * Notes the reader may see: their own, or by one of `authors`; null is anybody's. Never one
 * about the reader, whatever else they may do.
 */
const seenBy = (companyId: string, readerId: string, authors: string[] | null) =>
  and(
    eq(memoNotes.companyId, companyId),
    ne(memoNotes.personId, readerId),
    authors === null
      ? undefined
      : or(
          eq(memoNotes.authorId, readerId),
          authors.length > 0 ? inArray(memoNotes.authorId, authors) : undefined,
        ),
  );

export type NoteRow = Awaited<ReturnType<typeof listNotes>>[number];

export function listNotes(
  companyId: string,
  readerId: string,
  authors: string[] | null,
  only: { ids?: string[]; personId?: string; memoId?: string; from?: string; to?: string } = {},
) {
  return db
    .select({ ...getTableColumns(memoNotes), personName: users.name, memoStatus: memos.status })
    .from(memoNotes)
    .innerJoin(users, eq(users.id, memoNotes.personId))
    .leftJoin(memos, eq(memos.id, memoNotes.memoId))
    .where(
      and(
        seenBy(companyId, readerId, authors),
        only.ids ? inArray(memoNotes.id, only.ids) : undefined,
        only.personId ? eq(memoNotes.personId, only.personId) : undefined,
        only.memoId ? eq(memoNotes.memoId, only.memoId) : undefined,
        only.from ? gte(memoNotes.day, only.from) : undefined,
        only.to ? lte(memoNotes.day, only.to) : undefined,
      ),
    )
    .orderBy(desc(memoNotes.day), desc(memoNotes.createdAt));
}

/** The notes one draft rests on. Its writer chose them, so nobody else is asked for. */
export function notesOf(memoId: string) {
  return db
    .select({
      id: memoNotes.id,
      day: memoNotes.day,
      type: memoNotes.type,
      text: memoNotes.text,
    })
    .from(memoNotes)
    .where(eq(memoNotes.memoId, memoId))
    .orderBy(memoNotes.day, memoNotes.createdAt);
}

export async function insertNotes(values: (typeof memoNotes.$inferInsert)[]): Promise<string[]> {
  const rows = await db.insert(memoNotes).values(values).returning({ id: memoNotes.id });
  return rows.map((r) => r.id);
}

/** Its author's to change, until a memo has been sent on the strength of it. */
const stillOpen = (id: string, authorId: string) =>
  and(
    eq(memoNotes.id, id),
    eq(memoNotes.authorId, authorId),
    sql`NOT EXISTS (SELECT 1 FROM memos m WHERE m.id = memo_notes.memo_id AND m.status <> 'draft')`,
  );

export async function updateNote(id: string, authorId: string, set: UpdateMemoNote) {
  const rows = await db
    .update(memoNotes)
    .set({ ...set, updatedAt: new Date() })
    .where(stillOpen(id, authorId))
    .returning({ id: memoNotes.id });
  return rows.length > 0;
}

export async function deleteNote(id: string, authorId: string): Promise<boolean> {
  const rows = await db
    .delete(memoNotes)
    .where(stillOpen(id, authorId))
    .returning({ id: memoNotes.id });
  return rows.length > 0;
}

/** Issued memos of a span the reader may read, never one to the reader. Light enough to count thousands. */
export function issuedBetween(
  companyId: string,
  readerId: string,
  issuers: string[] | null,
  from: Date,
  before?: Date,
  /** A withdrawn memo counts for nothing, but stays on the register. */
  withdrawnToo = false,
) {
  return db
    .select({
      id: memos.id,
      number: memos.number,
      subject: memos.subject,
      status: memos.status,
      issuerName: memos.issuerName,
      recipientId: memos.recipientId,
      recipientName: memos.recipientName,
      type: memos.type,
      level: memos.level,
      outcome: memos.outcome,
      repliedAt: memos.repliedAt,
      issuedAt: memos.issuedAt,
    })
    .from(memos)
    .where(
      and(
        eq(memos.companyId, companyId),
        inArray(memos.status, [
          ...["issued", "acknowledged", "closed"],
          ...(withdrawnToo ? ["withdrawn"] : []),
        ]),
        or(isNull(memos.recipientId), ne(memos.recipientId, readerId)),
        gte(memos.issuedAt, from),
        before ? lt(memos.issuedAt, before) : undefined,
        issuers === null ? undefined : inArray(memos.issuerId, [readerId, ...issuers]),
      ),
    )
    .orderBy(memos.issuedAt);
}

const perPerson = (rows: { userId: string; n: number }[]) =>
  new Map(rows.map((r) => [r.userId, r.n]));

/** Open tasks each person has that are past due, however long ago. */
export async function overdueByPerson(companyId: string, userIds: string[], now: Date) {
  if (userIds.length === 0) return new Map<string, number>();
  return perPerson(
    await db
      .select({ userId: taskAssignees.userId, n: count() })
      .from(tasks)
      .innerJoin(taskAssignees, eq(taskAssignees.taskId, tasks.id))
      .where(
        and(
          eq(tasks.companyId, companyId),
          inArray(taskAssignees.userId, userIds),
          notInArray(tasks.state, ["done", "cancelled"]),
          lt(tasks.dueAt, now),
        ),
      )
      .groupBy(taskAssignees.userId),
  );
}

/** Tasks each person finished in the span, after they were due. */
export async function lateByPerson(companyId: string, userIds: string[], from: Date) {
  if (userIds.length === 0) return new Map<string, number>();
  return perPerson(
    await db
      .select({ userId: taskAssignees.userId, n: count() })
      .from(tasks)
      .innerJoin(taskAssignees, eq(taskAssignees.taskId, tasks.id))
      .where(
        and(
          eq(tasks.companyId, companyId),
          inArray(taskAssignees.userId, userIds),
          eq(tasks.state, "done"),
          gt(tasks.completedAt, tasks.dueAt),
          gte(tasks.completedAt, from),
        ),
      )
      .groupBy(taskAssignees.userId),
  );
}
