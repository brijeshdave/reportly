// Author: Brijesh Dave <https://github.com/brijeshdave>
// What leads up to a memo and what comes of it: notes, who may need a word, one person's
// record, and the counts over a span.
//
// A note is its writer's and the managers' above them. The person it is about is never
// shown it, nor told that it exists, until a memo uses it.
import {
  type AuthContext,
  ERROR_CODES,
  MEMO_FIGURE_DAYS,
  MEMO_LEVEL_DAYS,
  type MemoFigures,
  type MemoLevel,
  type MemoNote,
  type MemoPerson,
  type MemoPersonRecord,
  type MemoSummary,
  type SaveMemoNotes,
  type UpdateMemoNote,
  addDays,
  civilDay,
  nextMemoLevel,
} from "@reportly/shared";

import { AppError } from "@/core/errors.js";
import { startOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";
import * as repo from "@/features/memos/people-repo.js";
import { personById } from "@/features/memos/repo.js";
import { checkType, list, recipients, settings, writersFor } from "@/features/memos/service.js";
import { missedByPerson } from "@/features/routines/service.js";

const invalid = (message: string, field: string) =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, undefined, { [field]: message });

const toNote = (row: repo.NoteRow, readerId: string): MemoNote => ({
  id: row.id,
  personId: row.personId,
  personName: row.personName,
  authorName: row.authorName,
  type: row.type,
  day: row.day,
  text: row.text,
  createdAt: row.createdAt.toISOString(),
  memoId: row.memoId,
  mayEdit: row.authorId === readerId && (row.memoStatus === null || row.memoStatus === "draft"),
});

/* ----------------------------------- notes ---------------------------------- */

async function checkDay(companyId: string, day: string): Promise<void> {
  if (day > (await todayFor(companyId))) throw invalid("This day has not come yet.", "day");
}

/** Those no sent memo rests on yet, to choose from while writing one. */
export async function openNotes(ctx: AuthContext, companyId: string): Promise<MemoNote[]> {
  const rows = await repo.listNotes(companyId, ctx.userId, await writersFor(ctx));
  return rows
    .filter((n) => n.memoStatus === null || n.memoStatus === "draft")
    .map((n) => toNote(n, ctx.userId));
}

export async function addNotes(
  ctx: AuthContext,
  companyId: string,
  { personIds, ...note }: SaveMemoNotes,
): Promise<string[]> {
  const allowed = new Set((await recipients(ctx, companyId)).map((p) => p.id));
  const people = [...new Set(personIds)];
  if (people.some((id) => !allowed.has(id))) {
    throw invalid("Choose people you may write a memo to.", "personIds");
  }
  await checkType(companyId, note.type);
  await checkDay(companyId, note.day);
  const authorName = (await personById(ctx.userId))?.name ?? "";
  return repo.insertNotes(
    people.map((personId) => ({ companyId, personId, authorId: ctx.userId, authorName, ...note })),
  );
}

/** A note the caller can see, or a 404 that says nothing about whether it is there. */
async function seen(ctx: AuthContext, companyId: string, id: string): Promise<repo.NoteRow> {
  const [row] = await repo.listNotes(companyId, ctx.userId, await writersFor(ctx), { ids: [id] });
  if (!row) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Note not found");
  return row;
}
const fixed = () =>
  new AppError(
    409,
    ERROR_CODES.CONFLICT,
    "Only its writer can change a note, and only until a memo has used it.",
  );

export async function updateNote(
  ctx: AuthContext,
  companyId: string,
  id: string,
  input: UpdateMemoNote,
): Promise<MemoNote> {
  const row = await seen(ctx, companyId, id);
  if (input.type !== row.type) await checkType(companyId, input.type);
  await checkDay(companyId, input.day);
  if (!(await repo.updateNote(id, ctx.userId, input))) throw fixed();
  return toNote(await seen(ctx, companyId, id), ctx.userId);
}

export async function deleteNote(ctx: AuthContext, companyId: string, id: string): Promise<void> {
  await seen(ctx, companyId, id);
  if (!(await repo.deleteNote(id, ctx.userId))) throw fixed();
}

/* ---------------------------------- figures --------------------------------- */

async function figuresFor(
  ctx: AuthContext,
  companyId: string,
  people: MemoPerson[],
): Promise<MemoFigures[]> {
  const today = await todayFor(companyId);
  const timeZone = await timezoneFor(companyId);
  const from = addDays(today, 1 - MEMO_FIGURE_DAYS);
  const start = startOfDayIn(from, timeZone);
  const ids = people.map((p) => p.id);
  const writers = await writersFor(ctx);
  const [{ attentionAfter }, notes, overdue, late, missed, memos] = await Promise.all([
    settings(companyId),
    repo.listNotes(companyId, ctx.userId, writers, { from }),
    repo.overdueByPerson(companyId, ids, new Date()),
    repo.lateByPerson(companyId, ids, start),
    missedByPerson(companyId, from, today),
    repo.issuedBetween(
      companyId,
      ctx.userId,
      writers,
      startOfDayIn(addDays(today, -MEMO_LEVEL_DAYS), timeZone),
    ),
  ]);
  return people.map((person) => {
    const levels = memos
      .filter((m) => m.recipientId === person.id)
      .map((m) => m.level as MemoLevel);
    const counts = {
      // One a sent memo has dealt with is not still asking for one.
      notes: notes.filter(
        (n) => n.personId === person.id && (n.memoStatus === null || n.memoStatus === "draft"),
      ).length,
      overdueTasks: overdue.get(person.id) ?? 0,
      lateTasks: late.get(person.id) ?? 0,
      missedRoutines: missed.get(person.id) ?? 0,
    };
    return {
      ...person,
      ...counts,
      memos: levels.length,
      lastLevel: levels.at(-1) ?? null,
      suggestedLevel: nextMemoLevel(levels),
      attention: Object.values(counts).some((n) => n >= attentionAfter),
    };
  });
}

/** Everybody the caller may write to, those who may need a word first. */
export async function people(ctx: AuthContext, companyId: string): Promise<MemoFigures[]> {
  const all = await figuresFor(ctx, companyId, await recipients(ctx, companyId));
  const weight = (f: MemoFigures) => f.notes + f.overdueTasks + f.lateTasks + f.missedRoutines;
  return all.sort(
    (a, b) =>
      Number(b.attention) - Number(a.attention) ||
      weight(b) - weight(a) ||
      a.name.localeCompare(b.name),
  );
}

export async function record(
  ctx: AuthContext,
  companyId: string,
  userId: string,
): Promise<MemoPersonRecord> {
  const person = (await recipients(ctx, companyId)).find((p) => p.id === userId);
  if (!person) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Person not found");
  const [[figures], notes, memos] = await Promise.all([
    figuresFor(ctx, companyId, [person]),
    repo.listNotes(companyId, ctx.userId, await writersFor(ctx), { personId: userId }),
    list(ctx, companyId, userId),
  ]);
  return { figures: figures!, notes: notes.map((n) => toNote(n, ctx.userId)), memos };
}

/* ---------------------------------- summary --------------------------------- */

/** Every memo of a span the caller may read, withdrawn ones too, oldest first. */
export async function register(ctx: AuthContext, companyId: string, from: string, to: string) {
  const timeZone = await timezoneFor(companyId);
  return repo.issuedBetween(
    companyId,
    ctx.userId,
    await writersFor(ctx),
    startOfDayIn(from, timeZone),
    startOfDayIn(addDays(to, 1), timeZone),
    true,
  );
}

const LEVEL_KEYS = { reminder: "reminders", warning: "warnings", final: "finals" } as const;
const none = () => ({ notes: 0, reminders: 0, warnings: 0, finals: 0 });

/** Counts by person, by what it was about and by month, of what the caller may read. */
export async function summary(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
): Promise<MemoSummary> {
  const timeZone = await timezoneFor(companyId);
  const writers = await writersFor(ctx);
  const [notes, memos] = await Promise.all([
    repo.listNotes(companyId, ctx.userId, writers, { from, to }),
    repo.issuedBetween(
      companyId,
      ctx.userId,
      writers,
      startOfDayIn(from, timeZone),
      startOfDayIn(addDays(to, 1), timeZone),
    ),
  ]);
  const people = new Map<string, MemoSummary["people"][number]>();
  const types = new Map<string, MemoSummary["types"][number]>();
  const months = new Map<string, MemoSummary["months"][number]>();
  const rowsOf = (id: string, name: string, type: string, day: string) => {
    const month = day.slice(0, 7);
    const person = people.get(id) ?? {
      ...{ id, name, ...none() },
      ...{ replied: 0, improved: 0, notImproved: 0 },
    };
    const about = types.get(type) ?? { type, ...none() };
    const when = months.get(month) ?? { month, ...none() };
    people.set(id, person);
    types.set(type, about);
    months.set(month, when);
    return { person, all: [person, about, when] };
  };
  for (const note of notes) {
    for (const row of rowsOf(note.personId, note.personName, note.type, note.day).all) {
      row.notes += 1;
    }
  }
  for (const memo of memos) {
    const day = civilDay(memo.issuedAt!, timeZone);
    // Somebody since deleted is still counted, under the name they were written to by.
    const id = memo.recipientId ?? `gone:${memo.recipientName}`;
    const { person, all } = rowsOf(id, memo.recipientName, memo.type, day);
    for (const row of all) row[LEVEL_KEYS[memo.level as MemoLevel]] += 1;
    if (memo.repliedAt) person.replied += 1;
    if (memo.outcome === "improved") person.improved += 1;
    if (memo.outcome === "not_improved") person.notImproved += 1;
  }
  const total = (t: ReturnType<typeof none>) => t.reminders + t.warnings + t.finals;
  const most = <T extends ReturnType<typeof none>>(rows: Iterable<T>) =>
    [...rows].sort((a, b) => total(b) - total(a) || b.notes - a.notes);
  return {
    people: most(people.values()),
    types: most(types.values()),
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}
