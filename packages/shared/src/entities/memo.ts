// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memos: a written reminder or warning from a manager to one person, and their answer.
import { z } from "zod";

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
export const MEMO_EVIDENCE_KINDS = ["tasks", "routines", "activity"] as const;
export type MemoEvidenceKind = (typeof MEMO_EVIDENCE_KINDS)[number];

export const memoEvidenceSchema = z.object({
  from: logDaySchema,
  to: logDaySchema,
  /** Null where it was not chosen, which is not the same as nothing found. */
  tasks: z.array(z.object({ title: z.string(), dueOn: z.string() })).nullable(),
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

export const saveMemoSchema = z.object({
  recipientId: z.string().min(1, "Who is it for?"),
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
});
export type SaveMemo = z.input<typeof saveMemoSchema>;
export type MemoInput = z.output<typeof saveMemoSchema>;

export const acknowledgeMemoSchema = z.object({
  reply: z.string().trim().max(5000).nullable().default(null),
});
export const replyMemoSchema = z.object({
  reply: z.string().trim().min(1, "Write a reply.").max(5000),
});
export const closeMemoSchema = z.object({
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
    .default(["Work not done", "Irregularity", "Conduct", "Other"]),
  /** Days unread before the person is reminded, once. Null never does. */
  remindAfterDays: z.number().int().min(1).max(30).nullable().default(3),
});
export type MemoSettings = z.infer<typeof memoSettingsSchema>;
