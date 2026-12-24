// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memos: a written reminder or warning from a manager to one person, and their answer.
// Notes: what a manager jotted down beforehand, which a memo can then rest on.
import { z } from "zod";

import { unknownPlaceholders } from "@/entities/memo-template.js";
import { logDaySchema } from "@/entities/print-log.js";

export const MEMO_LEVELS = ["reminder", "warning", "final"] as const;
export type MemoLevel = (typeof MEMO_LEVELS)[number];
export const MEMO_LEVEL_LABELS: Record<MemoLevel, string> = {
  reminder: "Reminder",
  warning: "Warning",
  final: "Final warning",
};

/** Draft is its writer's alone. Once issued the words are fixed. */
export const MEMO_STATUSES = ["draft", "issued", "acknowledged", "closed", "withdrawn"] as const;
export type MemoStatus = (typeof MEMO_STATUSES)[number];
export const MEMO_STATUS_LABELS: Record<MemoStatus, string> = {
  draft: "Draft",
  issued: "Not read yet",
  acknowledged: "Acknowledged",
  closed: "Closed",
  withdrawn: "Withdrawn",
};

/** What can be attached from the record. Copied as it stood on the day of issue. */
export const MEMO_EVIDENCE_KINDS = ["tasks", "late", "routines", "activity"] as const;
export type MemoEvidenceKind = (typeof MEMO_EVIDENCE_KINDS)[number];

export const memoEvidenceSchema = z.object({
  from: logDaySchema,
  to: logDaySchema,
  /** Null where it was not chosen, which is not the same as nothing found. */
  tasks: z.array(z.object({ title: z.string(), dueOn: z.string() })).nullable(),
  /** Finished, but after the day they were due. */
  late: z
    .array(z.object({ title: z.string(), dueOn: z.string(), doneOn: z.string() }))
    .nullable()
    .default(null),
  routines: z.array(z.object({ title: z.string(), day: z.string() })).nullable(),
  activity: z
    .object({
      entriesFiled: z.number().int(),
      lastEntry: z.string().nullable(),
      lastTask: z.string().nullable(),
      lastRoutine: z.string().nullable(),
    })
    .nullable(),
});
export type MemoEvidence = z.infer<typeof memoEvidenceSchema>;

export const memoEvidenceQuerySchema = z
  .object({ from: logDaySchema, to: logDaySchema })
  .refine((v) => v.from <= v.to, { message: "The first day is after the last.", path: ["to"] })
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) <= 92 * 86_400_000, {
    message: "Three months at most.",
    path: ["from"],
  });

/** After a look at how it went. Null while nobody has said. */
export const MEMO_OUTCOMES = ["improved", "not_improved"] as const;
export type MemoOutcome = (typeof MEMO_OUTCOMES)[number];
export const MEMO_OUTCOME_LABELS: Record<MemoOutcome, string> = {
  improved: "Improved",
  not_improved: "Not improved",
};

const memoWords = z.object({
  type: z.string().trim().min(1, "What is it about?").max(60),
  level: z.enum(MEMO_LEVELS),
  subject: z.string().trim().min(1, "Give it a subject.").max(200),
  body: z.string().trim().min(1, "Write the memo.").max(10_000),
  evidence: z
    .object({
      from: logDaySchema,
      to: logDaySchema,
      kinds: z.array(z.enum(MEMO_EVIDENCE_KINDS)),
    })
    .nullable()
    .default(null)
    .refine((v) => v === null || memoEvidenceQuerySchema.safeParse(v).success, {
      message: "Choose a span of three months at most.",
    }),
  /** The day an answer is expected by, shown on the memo. */
  replyBy: logDaySchema.nullable().default(null),
  /** The day the writer will look again. Also shown. */
  followUpOn: logDaySchema.nullable().default(null),
  /** Notes to rest it on. With several people, each memo takes the ones about its own. */
  noteIds: z.array(z.guid()).max(200).default([]),
  /** The memo this one comes after. */
  followsId: z.guid().nullable().default(null),
});

function checkWords(
  v: { subject: string; body: string; replyBy: string | null; followUpOn: string | null },
  ctx: z.RefinementCtx,
): void {
  for (const key of ["subject", "body"] as const) {
    const unknown = unknownPlaceholders(v[key]);
    if (unknown.length > 0) {
      const message = `Reportly cannot fill in ${unknown.join(", ")}.`;
      ctx.addIssue({ code: "custom", path: [key], message });
    }
  }
  if (v.replyBy && v.followUpOn && v.followUpOn < v.replyBy) {
    const message = "Look again on or after the day the reply is due.";
    ctx.addIssue({ code: "custom", path: ["followUpOn"], message });
  }
}

export const saveMemoSchema = memoWords
  .extend({ recipientId: z.string().min(1, "Who is it for?") })
  .superRefine(checkWords);
export type SaveMemo = z.input<typeof saveMemoSchema>;
export type MemoInput = z.output<typeof saveMemoSchema>;

/** The same words to several people, each getting a memo of their own. */
export const saveMemosSchema = memoWords
  .omit({ followsId: true })
  .extend({
    recipientIds: z.array(z.string().min(1)).min(1, "Who is it for?").max(100, "100 at most."),
  })
  .superRefine(checkWords);
export type SaveMemos = z.input<typeof saveMemosSchema>;
export type MemosInput = z.output<typeof saveMemosSchema>;

export const acknowledgeMemoSchema = z.object({
  reply: z.string().trim().max(5000).nullable().default(null),
});
export const replyMemoSchema = z.object({
  reply: z.string().trim().min(1, "Write a reply.").max(5000),
});
export const closeMemoSchema = z.object({
  outcome: z.enum(MEMO_OUTCOMES).nullable().default(null),
  note: z.string().trim().max(2000).nullable().default(null),
});
export const withdrawMemoSchema = z.object({
  reason: z.string().trim().min(1, "Say why it is withdrawn.").max(2000),
});

export const memoSchema = z.object({
  id: z.string(),
  /** Given on issue, counting up within the company. */
  number: z.number().int().nullable(),
  status: z.enum(MEMO_STATUSES),
  type: z.string(),
  level: z.enum(MEMO_LEVELS),
  subject: z.string(),
  recipientId: z.string().nullable(),
  recipientName: z.string(),
  issuerId: z.string().nullable(),
  issuerName: z.string(),
  createdAt: z.string(),
  issuedAt: z.string().nullable(),
  acknowledgedAt: z.string().nullable(),
  repliedAt: z.string().nullable(),
  replyBy: z.string().nullable(),
  followUpOn: z.string().nullable(),
  outcome: z.enum(MEMO_OUTCOMES).nullable(),
  /** Shared by memos written together. Only their writer is told. */
  batchId: z.string().nullable(),
});
export type Memo = z.infer<typeof memoSchema>;

export const memoDetailSchema = memoSchema.extend({
  companyName: z.string(),
  recipientDesignation: z.string().nullable(),
  issuerDesignation: z.string().nullable(),
  body: z.string(),
  /** While a draft, what was asked for. Afterwards, null. */
  evidenceWanted: z
    .object({
      from: logDaySchema,
      to: logDaySchema,
      kinds: z.array(z.enum(MEMO_EVIDENCE_KINDS)),
    })
    .nullable(),
  /** While a draft, as it stands now. Afterwards, as it stood on issue. */
  evidence: memoEvidenceSchema.nullable(),
  /** Notes it rests on: live while a draft, as they stood afterwards. */
  notes: z.array(z.object({ id: z.string(), day: z.string(), type: z.string(), text: z.string() })),
  /** The earlier memo this one comes after. */
  follows: z.object({ id: z.string(), number: z.number().int().nullable() }).nullable(),
  reply: z.string().nullable(),
  closedAt: z.string().nullable(),
  closedNote: z.string().nullable(),
  withdrawnAt: z.string().nullable(),
  withdrawnReason: z.string().nullable(),
  /** What the reader may do with it now. */
  may: z.object({
    edit: z.boolean(),
    acknowledge: z.boolean(),
    reply: z.boolean(),
    close: z.boolean(),
    withdraw: z.boolean(),
    /** Write the next one, resting on this. */
    followUp: z.boolean(),
  }),
});
export type MemoDetail = z.infer<typeof memoDetailSchema>;

export const memoPersonSchema = z.object({
  id: z.string(),
  name: z.string(),
  designation: z.string().nullable(),
});
export type MemoPerson = z.infer<typeof memoPersonSchema>;

export const memoSettingsSchema = z.object({
  /** What a memo can be about. Renaming one never changes a memo already written. */
  types: z
    .array(z.string().trim().min(1).max(60))
    .min(1, "Keep at least one.")
    .max(30)
    .default([
      "Work not done",
      "Instructions not followed",
      "Delayed or incomplete task",
      "Irregularity",
      "Conduct",
      "Other",
    ]),
  /** Days unread before the person is reminded, once. Null never does. */
  remindAfterDays: z.number().int().min(1).max(30).nullable().default(3),
  /** What a new memo offers for the reply and for looking again. */
  replyWithinDays: z.number().int().min(1).max(60).default(3),
  followUpAfterDays: z.number().int().min(1).max(180).default(14),
  /** This many notes, late tasks or missed routines in 30 days puts somebody on the list. */
  attentionAfter: z.number().int().min(1).max(50).default(3),
});
export type MemoSettings = z.infer<typeof memoSettingsSchema>;

/* ----------------------------------- notes ---------------------------------- */

const noteWords = z.object({
  type: z.string().trim().min(1, "What is it about?").max(60),
  day: logDaySchema,
  text: z.string().trim().min(1, "Say what happened.").max(2000),
});
export const saveMemoNotesSchema = noteWords.extend({
  personIds: z.array(z.string().min(1)).min(1, "Who is it about?").max(100, "100 at most."),
});
export type SaveMemoNotes = z.infer<typeof saveMemoNotesSchema>;
export const updateMemoNoteSchema = noteWords;
export type UpdateMemoNote = z.infer<typeof updateMemoNoteSchema>;

export const memoNoteSchema = z.object({
  id: z.string(),
  personId: z.string(),
  personName: z.string(),
  authorName: z.string(),
  type: z.string(),
  day: z.string(),
  text: z.string(),
  createdAt: z.string(),
  /** The memo it was used in, once it was. */
  memoId: z.string().nullable(),
  mayEdit: z.boolean(),
});
export type MemoNote = z.infer<typeof memoNoteSchema>;

/* ---------------------------------- people ---------------------------------- */

/** How far back a figure about somebody looks, and how long a memo raises the next one. */
export const MEMO_FIGURE_DAYS = 30;
export const MEMO_LEVEL_DAYS = 180;

export const memoFiguresSchema = memoPersonSchema.extend({
  /** In the last 30 days. Notes only count until a memo has used them. */
  notes: z.number().int(),
  overdueTasks: z.number().int(),
  lateTasks: z.number().int(),
  missedRoutines: z.number().int(),
  /** Issued in the last six months and not withdrawn, that the reader may read. */
  memos: z.number().int(),
  lastLevel: z.enum(MEMO_LEVELS).nullable(),
  /** One step above the highest of those. Only ever a suggestion. */
  suggestedLevel: z.enum(MEMO_LEVELS),
  attention: z.boolean(),
});
export type MemoFigures = z.infer<typeof memoFiguresSchema>;

/** The level to suggest next, from the levels somebody has had lately. */
export function nextMemoLevel(had: MemoLevel[]): MemoLevel {
  const highest = Math.max(-1, ...had.map((level) => MEMO_LEVELS.indexOf(level)));
  return MEMO_LEVELS[Math.min(highest + 1, MEMO_LEVELS.length - 1)]!;
}

export const memoPersonRecordSchema = z.object({
  figures: memoFiguresSchema,
  notes: z.array(memoNoteSchema),
  memos: z.array(memoSchema),
});
export type MemoPersonRecord = z.infer<typeof memoPersonRecordSchema>;

export const memoSummaryQuerySchema = z
  .object({ from: logDaySchema, to: logDaySchema })
  .refine((v) => v.from <= v.to, { message: "The first day is after the last.", path: ["to"] })
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) <= 366 * 86_400_000, {
    message: "A year at most.",
    path: ["from"],
  });

const tally = {
  notes: z.number().int(),
  reminders: z.number().int(),
  warnings: z.number().int(),
  finals: z.number().int(),
};
export const memoSummarySchema = z.object({
  people: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      ...tally,
      replied: z.number().int(),
      improved: z.number().int(),
      notImproved: z.number().int(),
    }),
  ),
  types: z.array(z.object({ type: z.string(), ...tally })),
  months: z.array(z.object({ month: z.string(), ...tally })),
});
export type MemoSummary = z.infer<typeof memoSummarySchema>;

export const issuedBatchSchema = z.object({
  issued: z.number().int(),
  /** Those that could not be, and why. They stay drafts. */
  failed: z.array(z.object({ name: z.string(), message: z.string() })),
});
export type IssuedBatch = z.infer<typeof issuedBatchSchema>;
