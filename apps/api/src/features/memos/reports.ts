// Author: Brijesh Dave <https://github.com/brijeshdave>
// The two memo reports, as rows for the report engine. They hold what the reader could
// open one by one on the Memos page and nothing else: never a memo to the reader, nor what
// a memo or a note says.
import {
  type AuthContext,
  MEMO_LEVEL_LABELS,
  MEMO_OUTCOME_LABELS,
  MEMO_PEOPLE_COLUMNS,
  MEMO_REGISTER_COLUMNS,
  MEMO_STATUS_LABELS,
  type MemoLevel,
  type MemoOutcome,
  type MemoStatus,
  type ReportRow,
  type ReportSource,
  civilDay,
  formatDate,
} from "@reportly/shared";

import { timezoneFor } from "@/core/timezone.js";
import { register, summary } from "@/features/memos/people-service.js";

export async function memoReport(
  ctx: AuthContext,
  companyId: string,
  source: ReportSource,
  from: string,
  to: string,
): Promise<{ label: string; rows: ReportRow[]; columns: readonly string[] }> {
  if (source === "memo_people") {
    const { people } = await summary(ctx, companyId, from, to);
    return {
      label: "Memos by person",
      columns: MEMO_PEOPLE_COLUMNS,
      rows: people.map(({ id, name, ...counts }) => ({
        id,
        reportId: null,
        cells: {
          person: name,
          ...Object.fromEntries(Object.entries(counts).map(([key, n]) => [key, String(n)])),
        },
      })),
    };
  }

  const timeZone = await timezoneFor(companyId);
  const day = (at: Date | null) => (at ? formatDate(civilDay(at, timeZone)) : "—");
  const memos = await register(ctx, companyId, from, to);
  return {
    label: "Memo register",
    columns: MEMO_REGISTER_COLUMNS,
    rows: memos.map((memo) => ({
      id: memo.id,
      reportId: null,
      cells: {
        memoNo: String(memo.number ?? "—"),
        issuedOn: day(memo.issuedAt),
        person: memo.recipientName,
        level: MEMO_LEVEL_LABELS[memo.level as MemoLevel],
        about: memo.type,
        subject: memo.subject,
        issuedBy: memo.issuerName,
        status: MEMO_STATUS_LABELS[memo.status as MemoStatus],
        repliedOn: day(memo.repliedAt),
        outcome: memo.outcome ? MEMO_OUTCOME_LABELS[memo.outcome as MemoOutcome] : "—",
      },
    })),
  };
}
