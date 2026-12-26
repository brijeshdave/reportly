// Author: Brijesh Dave <https://github.com/brijeshdave>
// Routine definitions: a manager creates recurring duties for their team (anyone in
// their reporting downline), sets the assignees, and edits/pauses them.
// Row scope is the reporting line: a manager manages what they created; a member sees
// what they are assigned. The occurrence + completion flow builds on these.
import {
  ERROR_CODES,
  isOccurrenceLocked,
  isOnTime,
  occurrenceDates,
  type AuthContext,
  type CreateRoutine,
  type Routine,
  type RoutineCadence,
  type RoutineCompletion,
  type RoutineOccurrence,
  type RoutineOccurrenceState,
  type RoutineRecurrence,
  type RoutineStatus,
  type PaginatedResult,
  type ResolvedListQuery,
  type UpdateRoutine,
} from "@reportly/shared";
import { toPaginatedResult } from "@reportly/shared";

import { AppError } from "@/core/errors.js";
import { todayFor } from "@/core/timezone.js";
import { notify } from "@/core/queue/notifications.js";
import { getDepartment } from "@/features/departments/repo.js";
import { mayUseLocation } from "@/core/db/scoped.js";
import { downlineUserIds } from "@/features/journal/hierarchy.js";
import * as completions from "@/features/routines/completion-repo.js";
import type { AwardableRow, CompletionRow } from "@/features/routines/completion-repo.js";
import * as repo from "@/features/routines/repo.js";
import type { RoutineRow } from "@/features/routines/repo.js";

const asCadence = (v: string): RoutineCadence =>
  v === "weekly" || v === "monthly" || v === "quarterly" ? v : "daily";
const asStatus = (v: string): RoutineStatus => (v === "paused" ? "paused" : "active");

/** Who is asking, and everybody below them in the reporting line. */
interface Line {
  userId: string;
  isSuperadmin: boolean;
  below: Set<string>;
}

async function lineOf({ userId, isSuperadmin }: AuthContext): Promise<Line> {
  return { userId, isSuperadmin, below: isSuperadmin ? new Set() : await downlineUserIds(userId) };
}

/**
 * Whoever made a routine, and everybody above them. Not whoever is above the people on
 * it: a routine carries points, and somebody given one by their own manager must not be
 * able to rewrite what it is worth.
 */
const mayEdit = (line: Line, row: RoutineRow) =>
  line.isSuperadmin ||
  row.createdBy === line.userId ||
  (row.createdBy !== null && line.below.has(row.createdBy));

/** Those, the people on it, and everybody above them. */
const maySee = (line: Line, row: RoutineRow, assigneeIds: string[]) =>
  mayEdit(line, row) || assigneeIds.some((id) => id === line.userId || line.below.has(id));

function serialize(
  row: RoutineRow,
  assignees: { userId: string; name: string }[],
  line: Line,
): Routine {
  return {
    id: row.id,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    locationId: row.locationId,
    locationName: row.locationName,
    title: row.title,
    description: row.description,
    cadence: asCadence(row.cadence),
    anchorWeekday: row.anchorWeekday,
    anchorDay: row.anchorDay,
    anchorMonthOfQuarter: row.anchorMonthOfQuarter,
    points: row.points,
    startDate: row.startDate,
    graceDays: row.graceDays,
    status: asStatus(row.status),
    createdBy: row.createdBy,
    createdByName: row.createdByName,
    assignees,
    mayEdit: mayEdit(line, row),
    mayDelete: line.isSuperadmin || row.createdBy === line.userId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Attach assignees to a set of routine rows and serialize them. */
async function withAssignees(rows: RoutineRow[], line: Line): Promise<Routine[]> {
  const byRoutine = new Map<string, { userId: string; name: string }[]>();
  for (const a of await repo.assigneesFor(rows.map((r) => r.id))) {
    byRoutine.set(a.routineId, [
      ...(byRoutine.get(a.routineId) ?? []),
      { userId: a.userId, name: a.name },
    ]);
  }
  return rows.map((r) => serialize(r, byRoutine.get(r.id) ?? [], line));
}

/**
 * The managed list as a table: server-side filters, sort and paging.
 *
 * What the caller made, and what anybody below them made or is on, at any depth.
 * Everything in the company for a superadmin.
 */
export async function listManagedPage(
  query: ResolvedListQuery,
  companyId: string,
  ctx: AuthContext,
): Promise<PaginatedResult<Routine>> {
  const line = await lineOf(ctx);
  const { rows, total } = await repo.listManagedRoutines(
    query,
    companyId,
    line.isSuperadmin ? null : { userId: line.userId, below: [...line.below] },
  );
  return toPaginatedResult(await withAssignees(rows, line), total, query);
}

/** Routines assigned to the caller — the ones they complete. */
export async function listAssigned(companyId: string, ctx: AuthContext): Promise<Routine[]> {
  return withAssignees(await repo.assignedTo(companyId, ctx.userId), await lineOf(ctx));
}

export async function getRoutine(
  id: string,
  companyId: string,
  ctx: AuthContext,
): Promise<Routine> {
  const row = await repo.getRoutine(id, companyId);
  const line = await lineOf(ctx);
  const assignees = (await repo.assigneesFor([id])).map((a) => ({
    userId: a.userId,
    name: a.name,
  }));
  if (
    !row ||
    !maySee(
      line,
      row,
      assignees.map((a) => a.userId),
    )
  ) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Routine not found");
  }
  return serialize(row, assignees, line);
}

/**
 * Assignees must be someone in the caller's reporting downline — and not the
 * caller.
 *
 * A routine carries points, so somebody who can both invent the duty and be the
 * one who completes it is awarding themselves: there is no second person in the
 * loop at any step, which is the thing every other scoring path here has. Work you
 * did for yourself goes in the journal, where somebody above you scores it.
 *
 * `already` is who the routine has on it now, and it is what keeps this from
 * breaking live data: a routine somebody put themselves on before this rule
 * existed stays editable, and the refusal is about *adding* yourself rather than
 * about being there. Empty on create, where there is nothing to grandfather.
 *
 * Superadmins are exempt, as they are from every other check in this file.
 */
async function assertAssignable(
  userId: string,
  isSuperadmin: boolean,
  assigneeIds: string[],
  already: string[] = [],
): Promise<void> {
  if (isSuperadmin) return;
  const allowed = new Set(await downlineUserIds(userId));
  if (already.includes(userId)) allowed.add(userId);

  const outside = assigneeIds.filter((id) => !allowed.has(id));
  if (outside.length === 0) return;

  // Said apart from the team rule because it is a different thing to get wrong,
  // and the person reading it has a different next move: there is no permission
  // that would let them do this.
  const message = outside.includes(userId)
    ? "You cannot put yourself on a routine you are creating — somebody above you assigns it. Log work you did for yourself in the journal instead."
    : "You can only assign routines to your own team";
  throw new AppError(403, ERROR_CODES.FORBIDDEN, message, undefined, { assigneeIds: message });
}

/** The anchor fields a cadence keeps; the others are nulled so a switch stays clean. */
function anchorsFor(input: {
  cadence: RoutineCadence;
  anchorWeekday?: number | null;
  anchorDay?: number | null;
  anchorMonthOfQuarter?: number | null;
}): {
  anchorWeekday: number | null;
  anchorDay: number | null;
  anchorMonthOfQuarter: number | null;
} {
  return {
    anchorWeekday: input.cadence === "weekly" ? (input.anchorWeekday ?? null) : null,
    anchorDay:
      input.cadence === "monthly" || input.cadence === "quarterly"
        ? (input.anchorDay ?? null)
        : null,
    anchorMonthOfQuarter:
      input.cadence === "quarterly" ? (input.anchorMonthOfQuarter ?? null) : null,
  };
}

/**
 * Writing a routine into a site the caller cannot reach is refused rather than
 * filtered, the same way filing an entry or raising a task there is: a duty placed
 * at a plant they can never open again is a record lost on purpose.
 */
function assertMaySiteAt(locationId: string | null, ctx: AuthContext): void {
  if (!mayUseLocation(ctx, locationId)) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "You cannot put a routine at that site");
  }
}

export async function createRoutine(
  companyId: string,
  ctx: AuthContext,
  input: CreateRoutine,
): Promise<Routine> {
  const { userId, isSuperadmin } = ctx;
  await assertAssignable(userId, isSuperadmin, input.assigneeIds);
  if (!(await getDepartment(input.departmentId, companyId))) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "Pick a department for this routine");
  }
  assertMaySiteAt(input.locationId ?? null, ctx);
  const id = await repo.insertRoutine(
    {
      companyId,
      departmentId: input.departmentId,
      locationId: input.locationId ?? null,
      title: input.title,
      description: input.description ?? null,
      cadence: input.cadence,
      ...anchorsFor(input),
      points: input.points,
      startDate: input.startDate,
      graceDays: input.graceDays,
      status: input.status,
      createdBy: userId,
    },
    input.assigneeIds,
  );
  return getRoutine(id, companyId, ctx);
}

export async function updateRoutine(
  id: string,
  companyId: string,
  ctx: AuthContext,
  input: UpdateRoutine,
): Promise<Routine> {
  const { userId, isSuperadmin } = ctx;
  const before = await repo.getRoutine(id, companyId);
  if (!before) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Routine not found");
  if (!mayEdit(await lineOf(ctx), before)) {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only whoever made this routine, or somebody above them, can change it",
    );
  }
  if (input.assigneeIds) {
    // Who is on it already, so somebody who predates this rule is not locked out
    // of their own routine.
    const already = await repo.assigneeIdsOf(id);
    await assertAssignable(userId, isSuperadmin, input.assigneeIds, already);
  }
  if (input.departmentId && !(await getDepartment(input.departmentId, companyId))) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "That department is not in this company");
  }
  if (input.locationId !== undefined) assertMaySiteAt(input.locationId, ctx);

  const cadence = input.cadence ?? asCadence(before.cadence);
  await repo.updateRoutineRow(
    id,
    companyId,
    {
      ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
      ...(input.locationId !== undefined ? { locationId: input.locationId } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.cadence !== undefined ? { cadence: input.cadence } : {}),
      // Re-derive anchors whenever the cadence or an anchor is touched.
      ...(input.cadence !== undefined ||
      input.anchorWeekday !== undefined ||
      input.anchorDay !== undefined ||
      input.anchorMonthOfQuarter !== undefined
        ? anchorsFor({
            cadence,
            anchorWeekday: input.anchorWeekday ?? before.anchorWeekday,
            anchorDay: input.anchorDay ?? before.anchorDay,
            anchorMonthOfQuarter: input.anchorMonthOfQuarter ?? before.anchorMonthOfQuarter,
          })
        : {}),
      ...(input.points !== undefined ? { points: input.points } : {}),
      ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
      ...(input.graceDays !== undefined ? { graceDays: input.graceDays } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    },
    input.assigneeIds ?? null,
  );
  return getRoutine(id, companyId, ctx);
}

export async function deleteRoutine(
  id: string,
  companyId: string,
  userId: string,
  isSuperadmin: boolean,
): Promise<void> {
  const before = await repo.getRoutine(id, companyId);
  if (!before) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Routine not found");
  if (!isSuperadmin && before.createdBy !== userId) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "Only the routine's owner can delete it");
  }
  await repo.deleteRoutineRow(id, companyId);
}

// --- occurrences & completions ---

const recurrenceOf = (row: RoutineRow): RoutineRecurrence => ({
  cadence: asCadence(row.cadence),
  anchorWeekday: row.anchorWeekday,
  anchorDay: row.anchorDay,
  anchorMonthOfQuarter: row.anchorMonthOfQuarter,
  startDate: row.startDate,
});

/**
 * Today, where the installation lives — not where its container does.
 *
 * This was `new Date().toISOString().slice(0, 10)`, which is UTC's day. At +05:30
 * that put every routine logged between midnight and 05:30 against yesterday's
 * occurrence, and expired occurrences five and a half hours early. See the
 * `general.timezone` setting.
 */
const today = (companyId: string | null = null) => todayFor(companyId);

function serializeCompletion(row: CompletionRow, occurrenceDate: string): RoutineCompletion {
  return {
    id: row.id,
    userId: row.userId,
    name: row.userName,
    status: row.status === "completed" ? "completed" : "in_progress",
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    notes: row.notes,
    onTime: isOnTime(occurrenceDate, row.finishedAt),
    awardedPoints: row.awardedPoints,
  };
}

/** An occurrence is done if anyone completed it; in progress if anyone started; else
 *  missed once its day has passed, or pending while it is today or still to come. */
function stateOf(date: string, comps: CompletionRow[], now: string): RoutineOccurrenceState {
  if (comps.some((c) => c.status === "completed")) return "completed";
  if (comps.some((c) => c.status === "in_progress")) return "in_progress";
  return date < now ? "missed" : "pending";
}

/** Build occurrences for a set of routines over [from, to), joined to their completions. */
async function buildOccurrences(
  rows: RoutineRow[],
  from: string,
  to: string,
): Promise<RoutineOccurrence[]> {
  const active = rows.filter((r) => r.status === "active");
  const compRows = await completions.completionsForRoutines(
    active.map((r) => r.id),
    from,
    to,
  );
  const byKey = new Map<string, CompletionRow[]>();
  for (const c of compRows) {
    const key = `${c.routineId}|${c.occurrenceDate}`;
    byKey.set(key, [...(byKey.get(key) ?? []), c]);
  }
  const now = await today(active[0]?.companyId ?? null);
  const out: RoutineOccurrence[] = [];
  for (const r of active) {
    const rec = recurrenceOf(r);
    for (const date of occurrenceDates(rec, from, to)) {
      const comps = byKey.get(`${r.id}|${date}`) ?? [];
      out.push({
        routineId: r.id,
        routineTitle: r.title,
        points: r.points,
        date,
        state: stateOf(date, comps, now),
        locked: isOccurrenceLocked(rec, date, r.graceDays, now),
        completions: comps.map((c) => serializeCompletion(c, date)),
      });
    }
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.routineTitle.localeCompare(b.routineTitle));
  return out;
}

/** The caller's own occurrences (routines assigned to them) over the window. */
export async function myOccurrences(
  companyId: string,
  userId: string,
  from: string,
  to: string,
): Promise<RoutineOccurrence[]> {
  return buildOccurrences(await repo.assignedTo(companyId, userId), from, to);
}

/** How many occurrences nobody did, per person assigned to them, on days now past. */
export async function missedByPerson(
  companyId: string,
  from: string,
  before: string,
): Promise<Map<string, number>> {
  const rows = await repo.allRoutines(companyId);
  const missed = new Map<string, number>();
  for (const o of await buildOccurrences(rows, from, before)) {
    if (o.state === "missed") missed.set(o.routineId, (missed.get(o.routineId) ?? 0) + 1);
  }
  const people = new Map<string, number>();
  for (const { routineId, userId } of await repo.assigneesFor([...missed.keys()])) {
    people.set(userId, (people.get(userId) ?? 0) + missed.get(routineId)!);
  }
  return people;
}

/** One routine's occurrences with every assignee's completion — the compliance view. */
export async function routineOccurrences(
  ctx: AuthContext,
  companyId: string,
  routineId: string,
  from: string,
  to: string,
): Promise<RoutineOccurrence[]> {
  const routine = await repo.getRoutine(routineId, companyId);
  if (!routine) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Routine not found");
  const assignees = await repo.assigneeIdsOf(routineId);
  if (!maySee(await lineOf(ctx), routine, assignees))
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "You cannot see this routine");
  return buildOccurrences([routine], from, to);
}

/** Load the routine, check the caller may log it (an assignee), and that `date` is a real occurrence. */
async function forLogging(
  ctx: AuthContext,
  companyId: string,
  routineId: string,
  date: string,
): Promise<void> {
  const routine = await repo.getRoutine(routineId, companyId);
  if (!routine) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Routine not found");
  const assignees = await repo.assigneeIdsOf(routineId);
  if (!assignees.includes(ctx.userId)) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "You are not assigned to this routine");
  }
  const rec = recurrenceOf(routine);
  const nextDay = new Date(`${date}T00:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  if (!occurrenceDates(rec, date, nextDay.toISOString().slice(0, 10)).includes(date)) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "That day is not an occurrence of this routine",
    );
  }
  if (isOccurrenceLocked(rec, date, routine.graceDays, await today(routine.companyId))) {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      "This occurrence has expired and can no longer be logged",
    );
  }
}

export async function finishOccurrence(
  ctx: AuthContext,
  companyId: string,
  routineId: string,
  date: string,
  startedAt: string | null,
  finishedAt: string,
  notes: string | null,
): Promise<RoutineCompletion> {
  await forLogging(ctx, companyId, routineId, date);
  await completions.finishCompletion(
    routineId,
    date,
    ctx.userId,
    startedAt ? new Date(startedAt) : null,
    new Date(finishedAt),
    notes,
  );
  return serializeCompletion((await completions.getCompletion(routineId, date, ctx.userId))!, date);
}

const halfStep = (n: number) => Math.round(n * 2) / 2;
const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Turn a set of awardable completions into ledger awards and write them for one company:
 * each earns its routine's points if on time, half if late. Idempotent — the rows are
 * already filtered to the unawarded — so any award pass can safely re-run.
 */
async function writeAwardsFor(
  companyId: string,
  rows: AwardableRow[],
): Promise<{ count: number; points: number }> {
  const awards = rows
    .map((r) => ({
      completionId: r.completionId,
      routineId: r.routineId,
      departmentId: r.departmentId,
      beneficiaryUserId: r.userId,
      earnedOn: r.occurrenceDate,
      points: halfStep(
        isOnTime(r.occurrenceDate, r.finishedAt) ? r.routinePoints : r.routinePoints / 2,
      ),
    }))
    .filter((a) => a.points > 0);

  await completions.writeAwards(companyId, awards);

  // One message per person, not per award. A month of daily routines is thirty
  // rows and one piece of news: "your routine points landed".
  const byUser = new Map<string, number>();
  for (const award of awards) {
    byUser.set(award.beneficiaryUserId, (byUser.get(award.beneficiaryUserId) ?? 0) + award.points);
  }
  for (const [userId, total] of byUser) {
    await notify({
      type: "routine.awarded",
      companyId,
      // The month-end run has no actor. Null keeps "Reportly" out of the actor
      // column, where it would be rendered as a person.
      actorUserId: null,
      subjectUserId: userId,
      title: `You earned ${halfStep(total)} points for routine work`,
      body: "Your completed routines were scored.",
      link: "/routines",
      entityKind: "routine",
      entityId: null,
    });
  }

  return { count: awards.length, points: halfStep(awards.reduce((s, a) => s + a.points, 0)) };
}

/**
 * The manual award: a month's points for the routines the caller and their
 * team made (or all, for a superadmin). Used by the Team routines "Award" button.
 */
export async function awardMonth(
  ctx: AuthContext,
  companyId: string,
  year: number,
  month: number,
): Promise<{ count: number; points: number }> {
  const managed = ctx.isSuperadmin
    ? await repo.allRoutines(companyId)
    : await repo.createdByAny(companyId, [ctx.userId, ...(await downlineUserIds(ctx.userId))]);
  const routineIds = managed.map((r) => r.id);
  const monthStart = `${year}-${pad2(month)}-01`;
  const monthEnd = month === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month + 1)}-01`;
  return writeAwardsFor(
    companyId,
    await completions.unawardedInMonth(routineIds, monthStart, monthEnd),
  );
}

/**
 * The scheduled award: every company's routine points for a month, over all of that
 * company's routines. Idempotent, so the monthly job can safely re-run. Run by the
 * routine-award worker for the month that just closed.
 */
export async function awardAllCompaniesForMonth(
  year: number,
  month: number,
): Promise<{ companies: number; count: number; points: number }> {
  const monthStart = `${year}-${pad2(month)}-01`;
  const monthEnd = month === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month + 1)}-01`;
  return awardEveryCompany((routineIds) =>
    completions.unawardedInMonth(routineIds, monthStart, monthEnd),
  );
}

/**
 * The boot catch-up: award every company's still-unawarded completions from before
 * `beforeDate` (the first of the current month), so a monthly run the server was down for
 * is not lost. Idempotent, and never touches the open current month.
 */
export async function awardAllCompaniesBefore(
  beforeDate: string,
): Promise<{ companies: number; count: number; points: number }> {
  return awardEveryCompany((routineIds) => completions.unawardedBefore(routineIds, beforeDate));
}

/** Run an award pass over every company, selecting each one's completions with `pick`. */
async function awardEveryCompany(
  pick: (routineIds: string[]) => Promise<AwardableRow[]>,
): Promise<{ companies: number; count: number; points: number }> {
  const companyIds = await repo.allCompanyIds();
  let count = 0;
  let points = 0;
  for (const companyId of companyIds) {
    const routineIds = (await repo.allRoutines(companyId)).map((r) => r.id);
    if (routineIds.length === 0) continue;
    const res = await writeAwardsFor(companyId, await pick(routineIds));
    count += res.count;
    points += res.points;
  }
  return { companies: companyIds.length, count, points: halfStep(points) };
}
