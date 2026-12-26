// Author: Brijesh Dave <https://github.com/brijeshdave>
// Task business logic: who may be handed work, who may change it, and the hand-off
// from a completed task to the report that records the work.
//
// Assignment follows the reporting line and nothing else — you may give work to
// yourself or to someone below you. That is the same `downlineUserIds` walk report
// visibility uses, deliberately: an org where you can see someone's reports but not
// hand them a job (or the reverse) has two different answers to "who works for me".
import {
  type AuthContext,
  type CreateTask,
  ERROR_CODES,
  type HandoverTask,
  PERMISSIONS,
  can,
  type Task,
  type TaskAssignee,
  type TaskHandover,
  type TaskPrefill,
  TASK_CLOSED_STATES,
  TASK_DUE_SETTINGS,
  TASK_POINTS,
  dueDaysFor,
  type TaskLimits,
  type TaskPriority,
  type TaskRow,
  type TaskState,
  type PaginatedResult,
  type ResolvedListQuery,
  type UpdateTask,
  toPaginatedResult,
} from "@reportly/shared";

import { AppError } from "@/core/errors.js";
import { mayUseLocation, withLocationsNullable } from "@/core/db/scoped.js";
import { tasks as tasksTable } from "@/core/db/schema.js";
import { getEffectiveSetting } from "@/core/settings/service.js";
import { notify } from "@/core/queue/notifications.js";
import { clearTags, tagsFor, tagsForMany } from "@/features/vocabulary/repo.js";
import { applyTags } from "@/features/vocabulary/service.js";
// The leaf cleanup module, not the attachments service: that service imports this
// one to ask who may see a task, and the two must not import each other in a circle.
import { removeAttachmentsFor } from "@/features/attachments/cleanup.js";
import { downlineUserIds } from "@/features/journal/hierarchy.js";
// The journal's own reopen, so a task going back to work clears the points its
// entry paid by the same path the journal uses when an entry is reopened directly.
import { reopenReport } from "@/features/journal/service.js";
import {
  assigneesFor,
  assigneesForMany,
  deleteTaskRow,
  getTask as getRow,
  handOver,
  handoversFor,
  insertTask,
  listTasks as listRows,
  type NewTask,
  openTasksAssignedBy,
  reportsForTask,
  setAssignees,
  type TaskPatch,
  type TaskPerson,
  type TaskRowRaw,
  updateTaskRow,
} from "@/features/tasks/repo.js";

const asState = (s: string): TaskState =>
  s === "in_progress" || s === "done" || s === "cancelled" ? s : "open";
const asPriority = (p: string): TaskPriority =>
  p === "low" || p === "high" || p === "urgent" ? p : "normal";

const asAssignee = (p: TaskPerson): TaskAssignee => ({
  id: p.userId,
  name: p.name,
  released: p.released,
});

function serializeRow(
  row: TaskRowRaw,
  tags: { id: string; name: string; color: string }[] = [],
  people: TaskPerson[] = [],
): TaskRow {
  return {
    tags,
    id: row.id,
    companyId: row.companyId,
    title: row.title,
    assignees: people.map(asAssignee),
    // The assigner is nullable in the database (their account may be gone) but the
    // contract promises a name, so say what happened rather than show an empty cell.
    assignerId: row.assignerId ?? "",
    assignerName: row.assignerName ?? "(removed)",
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    locationId: row.locationId,
    locationName: row.locationName,
    dueAt: row.dueAt?.toISOString() ?? null,
    // Postgres hands `numeric` back as a string; the cast alone would be an
    // assertion, which is the trap this codebase has fallen into twice.
    maxPoints: Number(row.maxPoints),
    priority: asPriority(row.priority),
    state: asState(row.state),
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * A task may not be worth more than the installation allows.
 *
 * The whole reason the ceiling exists: "if any user creates his own task and start
 * giving any number of points it should not be good". Checked on the way in rather
 * than clamped silently — a task saved as 100 when 500 was typed is a number
 * somebody will later swear they set differently.
 */
async function assertWithinCeiling(points: number | undefined, companyId: string): Promise<void> {
  if (points === undefined) return;
  const { maxPoints } = await getEffectiveSetting(TASK_POINTS, { companyId });
  if (points <= maxPoints) return;
  throw new AppError(
    400,
    ERROR_CODES.VALIDATION_ERROR,
    `A task can be worth at most ${maxPoints} points. Ask an administrator to raise the limit if this job really is bigger.`,
  );
}

/** Whole days from today to `date`, by the calendar rather than by the clock: a
 *  task due late tonight and one due early tomorrow are one day apart, not zero. */
function daysAhead(date: Date): number {
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const then = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.round((then - today) / 86_400_000);
}

/**
 * How far ahead a task may be due, by its priority.
 *
 * Asked for from use: "due date should be within limit… for low priority to critical
 * --> more days to less days". The point is not tidiness — an urgent job dated three
 * months out is not urgent, and a priority that costs nothing to claim stops sorting
 * anything.
 *
 * Refused on the way in rather than clamped, like the points ceiling above: a date
 * silently moved is a date somebody will swear they set differently. A superadmin is
 * exempt unless the setting says otherwise, matching the journal's grace period.
 */
async function assertDueWithinLimit(
  dueAt: Date,
  priority: TaskPriority,
  companyId: string,
  ctx: AuthContext,
): Promise<void> {
  const settings = await getEffectiveSetting(TASK_DUE_SETTINGS, { companyId });
  if (ctx.isSuperadmin && !settings.limitAppliesToSuperadmins) return;
  const limit = dueDaysFor(settings, priority);
  const ahead = daysAhead(dueAt);
  // A date in the past is somebody catching up on work that was already due, which
  // is not what this limit is about; only the far future is refused.
  if (ahead <= limit) return;
  const days = `${limit} ${limit === 1 ? "day" : "days"}`;
  // "An urgent", "A high" — the only one of the four that takes the other article,
  // and a message that reads as a typo is a message people trust less.
  const article = priority === "urgent" ? "An" : "A";
  throw new AppError(
    400,
    ERROR_CODES.VALIDATION_ERROR,
    `${article} ${priority} task must be due within ${days}. Lower the priority, or ask an administrator to change the limit.`,
  );
}

/**
 * Raising work for a site you cannot reach is refused rather than filtered, the same
 * way filing a report there is: a task nobody at that site can be shown is work
 * planned into a place it cannot be done from.
 */
function assertMayRaiseAt(locationId: string | null, ctx: AuthContext): void {
  if (!mayUseLocation(ctx, locationId)) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "You cannot raise a task at that location");
  }
}

/**
 * The limits the editor draws itself from: what a task may be worth, and how far
 * ahead each priority may be due.
 *
 * `dueLimitApplies` says whether this caller is bound at all, so the form can drop
 * the ceiling for somebody the setting exempts rather than showing a limit that
 * would not have been enforced.
 */
export async function taskLimits(ctx: AuthContext): Promise<TaskLimits> {
  const companyId = ctx.companyId ?? undefined;
  const [points, due] = await Promise.all([
    getEffectiveSetting(TASK_POINTS, { companyId }),
    getEffectiveSetting(TASK_DUE_SETTINGS, { companyId }),
  ]);
  return {
    maxPoints: points.maxPoints,
    dueDays: {
      low: due.lowDays,
      normal: due.normalDays,
      high: due.highDays,
      urgent: due.urgentDays,
    },
    dueLimitApplies: !ctx.isSuperadmin || due.limitAppliesToSuperadmins,
  };
}

/** Everyone the caller may hand work to: themselves plus their whole downline. */
async function assignableTo(ctx: AuthContext): Promise<Set<string>> {
  const below = await downlineUserIds(ctx.userId);
  below.add(ctx.userId);
  return below;
}

/**
 * The task, and only if it belongs to the caller's company — the same reasoning
 * as the journal's `requireReport`: mutations authorise on the reporting line,
 * and the line is what crosses companies. Guard the read, not just the view.
 */
async function requireTask(id: string, ctx: AuthContext): Promise<TaskRowRaw> {
  const row = await getRow(id);
  if (!row || (ctx.companyId !== null && row.companyId !== ctx.companyId)) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Task not found");
  }
  return row;
}

/**
 * Seeing a task: it is yours, you handed it out, or its assignee is below you.
 * A 404 rather than a 403 — "no such task" tells a stranger nothing about who works
 * on what.
 */
async function assertVisible(row: TaskRowRaw, ctx: AuthContext): Promise<void> {
  // The company first, before the reporting line — the same rule, and the same
  // reason, as the journal's (SF-008). `listTasks` already scopes its query by
  // company; this is the by-id read, which is the path that had nothing.
  //
  // The line alone is not a tenant boundary: `downlineUserIds` recurses
  // `department_users` with no company filter, so somebody holding a department
  // in two companies bridges them. A null company on the context is a superadmin
  // across all of them.
  if (ctx.companyId !== null && row.companyId !== ctx.companyId) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Task not found");
  }
  if (ctx.isSuperadmin) return;
  if (row.assignerId === ctx.userId) return;
  // Everybody who has been on it, released or not: somebody who handed a task over
  // must still be able to open it, or they cannot see the work they are owed points
  // for.
  const people = (await assigneesFor(row.id)).map((p) => p.userId);
  if (people.includes(ctx.userId)) return;
  const below = await downlineUserIds(ctx.userId);
  const raisedBelow = row.assignerId !== null && below.has(row.assignerId);
  if (!raisedBelow && !people.some((id) => below.has(id))) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Task not found");
  }
  // The site narrows what the line admits, exactly as it does for an entry: managing
  // somebody is not enough to read their work at a plant you cannot open. Checked
  // after the two exemptions above, so a task you raised or are on is still yours.
  if (!mayUseLocation(ctx, row.locationId)) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Task not found");
  }
}

export async function listTasks(
  query: ResolvedListQuery,
  ctx: AuthContext,
): Promise<PaginatedResult<TaskRow>> {
  let visible: string[] | null = null;
  if (!ctx.isSuperadmin) {
    const below = await downlineUserIds(ctx.userId);
    below.add(ctx.userId);
    visible = [...below];
  }
  // Site narrows, it never widens — the rule journal entries follow. A task at a
  // plant this person cannot open is not theirs to read, even where the reporting
  // line would have shown it. The repo keeps the exception: work they raised or are
  // on stays visible whatever its site, because a task assigned to somebody and then
  // hidden from them is worse than any disclosure it prevents.
  const { rows, total } = await listRows(
    query,
    ctx.userId,
    visible,
    ctx.companyId,
    withLocationsNullable(ctx, tasksTable.locationId),
  );
  // One query for every row's tags, and one for every row's people, rather than one
  // of each per row.
  const ids = rows.map((r) => r.id);
  const tagsByTask = await tagsForMany("task", ids);
  const peopleByTask = await assigneesForMany(ids);
  return toPaginatedResult(
    rows.map((row) =>
      serializeRow(row, tagsByTask.get(row.id) ?? [], peopleByTask.get(row.id) ?? []),
    ),
    total,
    query,
  );
}

/**
 * The open tasks the caller assigned to others — their oversight list for the
 * "To review" page, so a manager can chase the work they handed out. Company-scoped
 * to the active company; visibility is inherent (they are the assigner).
 */
export async function assignedOpenTasks(ctx: AuthContext, companyId: string): Promise<TaskRow[]> {
  const rows = await openTasksAssignedBy(ctx.userId, companyId);
  const ids = rows.map((r) => r.id);
  const tagsByTask = await tagsForMany("task", ids);
  const peopleByTask = await assigneesForMany(ids);
  return rows.map((row) =>
    serializeRow(row, tagsByTask.get(row.id) ?? [], peopleByTask.get(row.id) ?? []),
  );
}

export async function getTask(id: string, ctx: AuthContext): Promise<Task> {
  const row = await requireTask(id, ctx);
  await assertVisible(row, ctx);
  return {
    ...serializeRow(row, await tagsFor("task", id), await assigneesFor(id)),
    detail: row.detail,
    reports: await reportsForTask(id),
    handovers: (await handoversFor(id)).map((h): TaskHandover => ({
      ...h,
      handedAt: h.handedAt.toISOString(),
    })),
  };
}

export async function createTask(input: CreateTask, ctx: AuthContext): Promise<Task> {
  if (!ctx.companyId) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "X-Company-Id header is required");
  }
  // Two ways to be here, and they are not the same right.
  //
  // `tasks:create` hands work to yourself or anyone below you — a manager planning
  // their team's day. `tasks:create-own` is the narrow half: your own day and
  // nobody else's, however the reporting line happens to be shaped around you.
  // Asked for exactly that way: "a user should be alowed to create task for him
  // self and can not be assigned to others by him but his upper level can do so."
  //
  // Checked here rather than at the route, because the route guard only decides
  // whether the door opens — it cannot see *which* grant let the caller through.
  const people = [...new Set(input.assigneeIds)];
  if (!ctx.isSuperadmin && !can(ctx, PERMISSIONS.TASKS_CREATE)) {
    // The narrow grant covers a task with nobody on it too: planning your own next
    // job and not naming yourself yet is still only your own work.
    if (people.some((id) => id !== ctx.userId)) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        "You can only create work for yourself. Ask your manager to assign it to somebody else.",
      );
    }
  } else if (!ctx.isSuperadmin) {
    const allowed = await assignableTo(ctx);
    if (people.some((id) => !allowed.has(id))) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        "You can only assign work to yourself or someone below you in the reporting line",
      );
    }
  }

  await assertWithinCeiling(input.maxPoints, ctx.companyId);
  assertMayRaiseAt(input.locationId ?? null, ctx);
  // The date itself is required by the schema; this is how long it may be away for.
  const dueAt = new Date(input.dueAt);
  await assertDueWithinLimit(dueAt, input.priority, ctx.companyId, ctx);

  const values: NewTask = {
    companyId: ctx.companyId,
    title: input.title,
    detail: input.detail ?? null,
    assignerId: ctx.userId,
    departmentId: input.departmentId ?? null,
    locationId: input.locationId ?? null,
    dueAt,
    maxPoints: String(input.maxPoints ?? 10),
    priority: input.priority,
  };
  const id = await insertTask(values);
  if (people.length > 0) await setAssignees(id, people);
  if (input.tagIds?.length) await applyTags("task", id, values.departmentId, input.tagIds);
  // Nobody is told about a task with nobody on it — there is nothing to tell them
  // yet, and a notification saying work is yours when it is not is worse than
  // silence. The telling happens when it is handed out.
  await notifyAssigned(id, people, input.title, input.detail ?? "", ctx);
  return getTask(id, ctx);
}

/** Tell each person named that work is now theirs. Never the person doing the
 *  assigning: being told about your own decision is noise. */
async function notifyAssigned(
  taskId: string,
  userIds: string[],
  title: string,
  body: string,
  ctx: AuthContext,
): Promise<void> {
  for (const userId of userIds) {
    if (userId === ctx.userId) continue;
    await notify({
      type: "task.assigned",
      companyId: ctx.companyId!,
      actorUserId: ctx.userId,
      subjectUserId: userId,
      title: `A task was assigned to you: ${title}`,
      body,
      link: `/tasks`,
      entityKind: "task",
      entityId: taskId,
    });
  }
}

/**
 * Changing a task. The assignee may move it along the workflow; re-assigning it or
 * rewriting it is the assigner's (or someone above them). Split because "mark it
 * done" and "give it to somebody else" are not the same authority, and granting
 * Member `tasks:update` for the first must not hand them the second.
 */
export async function updateTask(id: string, input: UpdateTask, ctx: AuthContext): Promise<Task> {
  const row = await requireTask(id, ctx);
  await assertVisible(row, ctx);

  const people = await assigneesFor(id);
  const onIt = people.filter((p) => !p.released).map((p) => p.userId);
  const isAssignee = onIt.includes(ctx.userId);
  // Somebody above anyone currently on it manages it. An unassigned task has only
  // its creator, which is why planning work in advance does not lose control of it.
  const below = ctx.isSuperadmin ? null : await downlineUserIds(ctx.userId);
  const manages =
    ctx.isSuperadmin ||
    row.assignerId === ctx.userId ||
    [row.assignerId, ...onIt].some((uid) => uid !== null && below!.has(uid));

  const editsBeyondState =
    input.title !== undefined ||
    input.detail !== undefined ||
    input.assigneeIds !== undefined ||
    input.departmentId !== undefined ||
    input.locationId !== undefined ||
    input.dueAt !== undefined ||
    input.maxPoints !== undefined ||
    input.priority !== undefined;

  if (editsBeyondState && !manages) {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only the person who assigned this task, or someone above them, can change it",
    );
  }
  if (input.state !== undefined && !isAssignee && !manages) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "You cannot change this task");
  }

  if (input.assigneeIds !== undefined && !ctx.isSuperadmin) {
    const allowed = await assignableTo(ctx);
    if (input.assigneeIds.some((uid) => !allowed.has(uid))) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        "You can only assign work to yourself or someone below you in the reporting line",
      );
    }
  }

  const fields: TaskPatch = {};
  if (input.title !== undefined) fields.title = input.title;
  if (input.detail !== undefined) fields.detail = input.detail;
  if (input.departmentId !== undefined) fields.departmentId = input.departmentId;
  if (input.locationId !== undefined) {
    assertMayRaiseAt(input.locationId, ctx);
    fields.locationId = input.locationId;
  }
  if (input.dueAt !== undefined) fields.dueAt = new Date(input.dueAt);
  if (input.priority !== undefined) fields.priority = input.priority;
  // The ceiling is judged on what the task will BE, not on what changed: raising an
  // old task's priority to urgent has to re-ask whether its date still fits, and so
  // does moving the date under an unchanged priority.
  const nextDue = fields.dueAt ?? row.dueAt;
  const nextPriority = input.priority ?? asPriority(row.priority);
  if ((input.dueAt !== undefined || input.priority !== undefined) && nextDue) {
    await assertDueWithinLimit(nextDue, nextPriority, row.companyId, ctx);
  }
  if (input.maxPoints !== undefined) {
    // Guarded by `editsBeyondState` above, so only somebody who manages the task
    // reaches here: a person may say what their own new task is worth, and only
    // their manager may change it afterwards.
    await assertWithinCeiling(input.maxPoints, row.companyId);
    fields.maxPoints = String(input.maxPoints);
  }
  if (input.state !== undefined) {
    fields.state = input.state;
    // The completion stamp is derived from the state, never sent by the client — two
    // fields that can disagree about whether something is finished will.
    fields.completedAt = input.state === "done" ? new Date() : null;
  }

  // Replaced wholesale when mentioned, untouched when absent — the same rule the
  // report editor follows, so "save" never silently drops labels.
  if (input.tagIds !== undefined) {
    await applyTags("task", id, fields.departmentId ?? row.departmentId, input.tagIds);
  }

  await updateTaskRow(id, fields);

  // Reopening a task takes back what it paid.
  //
  // "if any task again reopened by manager it's journal and points should also be
  // reverted." The entry filed against it stays — the record of what was done is
  // not a lie because the job turned out to be unfinished — but its scores and its
  // ledger rows go, exactly as they do when the entry itself is reopened. The
  // journal's own reopen is called rather than a second implementation of it, so
  // "this work is not finished after all" means one thing in this codebase.
  const wasClosed = (TASK_CLOSED_STATES as readonly string[]).includes(row.state);
  const nowOpen =
    input.state !== undefined && !(TASK_CLOSED_STATES as readonly string[]).includes(input.state);
  if (wasClosed && nowOpen) {
    for (const entry of await reportsForTask(id)) {
      await reopenReport(entry.id, ctx);
    }
  }

  // Regrading a task changes what somebody's work will earn, so the people doing it
  // are told. Silently is how a person finds out at review time that the job they
  // took on for forty now pays ten.
  if (input.maxPoints !== undefined && input.maxPoints !== Number(row.maxPoints)) {
    const was = Number(row.maxPoints);
    for (const person of onIt) {
      if (person === ctx.userId) continue;
      await notify({
        type: "task.regraded",
        companyId: row.companyId,
        actorUserId: ctx.userId,
        subjectUserId: person,
        title: `${row.title} is now worth ${input.maxPoints} points`,
        body: `It was ${was}. The points are split between everybody who worked it and confirmed by a manager, as before.`,
        link: `/tasks/${id}`,
        entityKind: "task",
        entityId: id,
      });
    }
  }

  if (input.assigneeIds !== undefined) {
    const wanted = [...new Set(input.assigneeIds)];
    await setAssignees(id, wanted);
    // Only the people who were not already on it hear about it.
    await notifyAssigned(
      id,
      wanted.filter((uid) => !onIt.includes(uid)),
      fields.title ?? row.title,
      fields.detail ?? row.detail ?? "",
      ctx,
    );
  }
  return getTask(id, ctx);
}

/**
 * Handing a task on part-way through — "a task was long and the user's shift was
 * finished and he handed it over to someone else. In that case he need to tell his
 * manager to handover the task and points needs to be splited acordingly."
 *
 * So the manager acts, not the worker: `manages` is required, the same authority
 * that assigns the task in the first place. The outgoing person is released rather
 * than removed, which is the whole point — they stay on the task's people, so when
 * the work is finally written up they are on the entry and the author can divide
 * the points between both of them.
 */
export async function handoverTask(
  id: string,
  input: HandoverTask,
  ctx: AuthContext,
): Promise<Task> {
  const row = await requireTask(id, ctx);
  await assertVisible(row, ctx);

  const people = await assigneesFor(id);
  const onIt = people.filter((p) => !p.released).map((p) => p.userId);
  const below = ctx.isSuperadmin ? null : await downlineUserIds(ctx.userId);
  const manages =
    ctx.isSuperadmin ||
    row.assignerId === ctx.userId ||
    [row.assignerId, ...onIt].some((uid) => uid !== null && below!.has(uid));
  if (!manages) {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Ask the person who assigned this task to hand it over",
    );
  }

  if (!onIt.includes(input.fromUserId)) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "That person is not on this task, so there is nothing to hand over",
    );
  }
  if (input.fromUserId === input.toUserId) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Choose somebody else to hand the task to",
    );
  }
  if (!ctx.isSuperadmin && !(await assignableTo(ctx)).has(input.toUserId)) {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      "You can only assign work to yourself or someone below you in the reporting line",
    );
  }

  await handOver(id, input.fromUserId, input.toUserId, ctx.userId, input.reason ?? null);
  await notify({
    type: "task.handover",
    companyId: row.companyId,
    actorUserId: ctx.userId,
    subjectUserId: input.toUserId,
    title: `A task was handed over to you: ${row.title}`,
    body: input.reason ?? row.detail ?? "",
    link: `/tasks/${id}`,
    entityKind: "task",
    entityId: id,
  });
  // And the person who asked for it, so they can see their manager acted — they
  // are still on the task, and the points will be divided with them.
  if (input.fromUserId !== ctx.userId) {
    await notify({
      type: "task.handover",
      companyId: row.companyId,
      actorUserId: ctx.userId,
      subjectUserId: input.fromUserId,
      title: `Your task was handed on: ${row.title}`,
      body: "Somebody else is carrying it now. You stay on the task, so the work you did still counts.",
      link: `/tasks/${id}`,
      entityKind: "task",
      entityId: id,
    });
  }
  return getTask(id, ctx);
}

export async function deleteTask(id: string, ctx: AuthContext): Promise<void> {
  const row = await requireTask(id, ctx);
  await assertVisible(row, ctx);
  const manages = ctx.isSuperadmin || row.assignerId === ctx.userId;
  if (!manages) {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only the person who assigned this task can delete it",
    );
  }
  // The reports it produced survive on purpose (reports.taskId is set null): the
  // record of work done, and the points on it, must not vanish with the request.
  await removeAttachmentsFor("task", id);
  // taggables is polymorphic and has no FK to the task, so its links must be
  // cleared explicitly or they outlive the record they described.
  await clearTags("task", id);
  await deleteTaskRow(id);
}

/**
 * What the report editor opens with when someone completes a task.
 *
 * Built here rather than assembled in the browser so the copied text and the link
 * come from the task itself — a client-built prefill could point its `taskId` at
 * somebody else's task and hang the work off it.
 */
export async function prefillFor(id: string, ctx: AuthContext): Promise<TaskPrefill> {
  const row = await requireTask(id, ctx);
  await assertVisible(row, ctx);
  const people = await assigneesFor(id);
  // Somebody who handed the task on may still write it up: they did part of the
  // work, and the entry has to name them for the points to reach them.
  if (!people.some((person) => person.userId === ctx.userId) && !ctx.isSuperadmin) {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only the people the task was given to can log the work for it",
    );
  }
  return {
    taskId: row.id,
    kind: "work",
    title: row.title,
    workSummary: row.detail,
    departmentId: row.departmentId,
    // The plant the task was at. The entry belongs to the same one, and the person
    // logging it should not have to answer a question the task already answered.
    locationId: row.locationId,
    // Everybody who worked on it, including whoever handed it over, so the author
    // divides the points across the people who actually did the job rather than
    // retyping the list from memory.
    participantIds: people.map((person) => person.userId),
  };
}
