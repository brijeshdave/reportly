// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memo templates: the ready-made ones, a company's own, and the blanks they leave.
import { z } from "zod";

/** The blanks Reportly fills in for each person when a draft is saved. */
export const MEMO_PLACEHOLDERS = {
  name: "Their name",
  designation: "Their designation",
  manager: "Your name",
  company: "The company",
  period: "The days looked at",
  reply_by: "The day a reply is due",
  overdue_tasks: "A list of their overdue tasks",
  late_tasks: "A list of tasks finished late",
  missed_routines: "A list of missed routines",
} as const;
export type MemoPlaceholder = keyof typeof MEMO_PLACEHOLDERS;

const BLANK = /\{([^{}\n]{1,40})\}/g;
/** {Overdue tasks} means the same as {overdue_tasks}. */
const keyOf = (typed: string) =>
  typed
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "_");
const isPlaceholder = (key: string): key is MemoPlaceholder => key in MEMO_PLACEHOLDERS;

export function placeholdersIn(text: string): MemoPlaceholder[] {
  return [...new Set([...text.matchAll(BLANK)].map((m) => keyOf(m[1]!)).filter(isPlaceholder))];
}

/** Blanks nothing would fill, which would otherwise be sent as they are. */
export function unknownPlaceholders(text: string): string[] {
  return [
    ...new Set(
      [...text.matchAll(BLANK)].filter((m) => !isPlaceholder(keyOf(m[1]!))).map((m) => m[0]),
    ),
  ];
}

export function fillPlaceholders(
  text: string,
  values: Partial<Record<MemoPlaceholder, string>>,
): string {
  return text.replace(BLANK, (whole, typed: string) => {
    const key = keyOf(typed);
    const value = isPlaceholder(key) ? values[key] : undefined;
    // A task may itself be named with braces, which must not read as a blank later.
    return value === undefined ? whole : value.replace(/\{/g, "(").replace(/\}/g, ")");
  });
}

const LEVELS = ["reminder", "warning", "final"] as const;
const KINDS = ["tasks", "late", "routines", "activity"] as const;

const words = z.object({
  name: z.string().trim().min(1, "Give it a name.").max(80),
  type: z.string().trim().min(1, "What is it about?").max(60),
  level: z.enum(LEVELS),
  subject: z.string().trim().min(1, "Give it a subject.").max(200),
  body: z.string().trim().min(1, "Write the memo.").max(10_000),
  /** What to attach from the record when it is used. */
  evidenceKinds: z.array(z.enum(KINDS)).default([]),
  /** Off keeps it but stops offering it. */
  isActive: z.boolean().default(true),
});

export const saveMemoTemplateSchema = words
  /** The ready-made one this replaces for the company. */
  .extend({ readyId: z.string().max(60).nullable().default(null) })
  .superRefine((v, ctx) => {
    for (const key of ["subject", "body"] as const) {
      const unknown = unknownPlaceholders(v[key]);
      if (unknown.length > 0) {
        const message = `Reportly cannot fill in ${unknown.join(", ")}.`;
        ctx.addIssue({ code: "custom", path: [key], message });
      }
    }
  });
export type SaveMemoTemplate = z.input<typeof saveMemoTemplateSchema>;
export type MemoTemplateInput = z.output<typeof saveMemoTemplateSchema>;

export const memoTemplateSchema = words.extend({
  /** Null for a ready-made one nobody here has changed. */
  id: z.string().nullable(),
  readyId: z.string().nullable(),
});
export type MemoTemplate = z.infer<typeof memoTemplateSchema>;

const ready = (
  readyId: string,
  name: string,
  type: string,
  level: (typeof LEVELS)[number],
  subject: string,
  evidenceKinds: (typeof KINDS)[number][],
  ...paragraphs: string[]
): MemoTemplate => ({
  id: null,
  readyId,
  name,
  type,
  level,
  subject,
  evidenceKinds,
  isActive: true,
  body: ["Dear {name},", ...paragraphs, "{manager}"].join("\n\n"),
});

const EXPLAIN = "Please reply by {reply_by}, saying what happened and what you will do about it.";

/** Offered to every company until it writes its own version or switches one off. */
export const READY_MEMO_TEMPLATES: MemoTemplate[] = [
  ready(
    "work-not-done",
    "Work not done properly",
    "Work not done",
    "reminder",
    "Work not done to the standard expected",
    ["activity"],
    "Work given to you during {period} was not done properly. The details are below or attached.",
    "I expect assigned work to be finished correctly the first time, and to be told early if something stands in the way.",
    EXPLAIN,
  ),
  ready(
    "instructions",
    "Instructions not followed",
    "Instructions not followed",
    "warning",
    "Instructions not followed",
    [],
    "You were given clear instructions and did not follow them. The details are below or attached.",
    "If an instruction is unclear or cannot be followed, tell me before acting differently, not afterwards.",
    EXPLAIN,
  ),
  ready(
    "late-tasks",
    "Tasks delayed or not completed",
    "Delayed or incomplete task",
    "reminder",
    "Tasks delayed or not completed",
    ["tasks", "late"],
    "These tasks assigned to you are past their due date:",
    "{overdue_tasks}",
    "Please finish them, or tell me today what is stopping you and when each will be done.",
    EXPLAIN,
  ),
  ready(
    "missed-routines",
    "Routine work missed",
    "Irregularity",
    "reminder",
    "Routine work missed",
    ["routines"],
    "These routines were not done on the days they were due during {period}:",
    "{missed_routines}",
    "Routine work protects everybody who depends on it. It has to be done on the day, every time.",
    EXPLAIN,
  ),
  ready(
    "irregularity",
    "Irregular attendance or timing",
    "Irregularity",
    "warning",
    "Irregularity at work",
    ["activity"],
    "You have been irregular at work during {period}. The dates are below or attached.",
    "Please keep to your working hours, and tell me beforehand if you will be late or absent.",
    EXPLAIN,
  ),
  ready(
    "conduct",
    "Conduct",
    "Conduct",
    "warning",
    "Your conduct at work",
    [],
    "Your conduct was not acceptable. The details are below or attached.",
    "I expect you to treat colleagues with respect and to follow company rules at all times.",
    EXPLAIN,
  ),
  ready(
    "final",
    "Final warning after repeats",
    "Conduct",
    "final",
    "Final warning",
    ["tasks", "late", "routines", "activity"],
    "You have been told before, and the same problem has continued. This is a final warning.",
    "If there is no clear and lasting improvement, the matter will be taken further under company policy.",
    EXPLAIN,
  ),
];
