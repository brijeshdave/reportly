// Author: Brijesh Dave <https://github.com/brijeshdave>
// How serious a memo is, and where it has got to.
import {
  MEMO_LEVEL_LABELS,
  MEMO_STATUS_LABELS,
  type MemoLevel,
  type MemoStatus,
} from "@reportly/shared";

import { Badge } from "@/components/ui/primitives.js";

const LEVEL = { reminder: "info", warning: "warning", final: "danger" } as const;
const STATUS = {
  draft: "outline",
  issued: "warning",
  acknowledged: "success",
  closed: "neutral",
  withdrawn: "neutral",
} as const;

export const LevelBadge = ({ level }: { level: MemoLevel }) => (
  <Badge tone={LEVEL[level]}>{MEMO_LEVEL_LABELS[level]}</Badge>
);
export const StatusBadge = ({ status }: { status: MemoStatus }) => (
  <Badge tone={STATUS[status]}>{MEMO_STATUS_LABELS[status]}</Badge>
);
