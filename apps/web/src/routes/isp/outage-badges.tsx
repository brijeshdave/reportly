// Author: Brijesh Dave <https://github.com/brijeshdave>
// Where an outage and its service request stand, in one word and one colour each.
import {
  type IspOutage,
  OUTAGE_SR_LABELS,
  OUTAGE_STATE_LABELS,
  type SrStatus,
  srName,
} from "@reportly/shared";

import { Badge } from "@/components/ui/primitives.js";

const STATE_TONES = {
  down: "danger",
  open: "warning",
  auto: "neutral",
  manual: "success",
} as const;
const SR_TONES = {
  none: "warning",
  open: "info",
  closed: "success",
  "not-needed": "neutral",
} as const;

export const ResolvedBadge = ({ outage }: { outage: IspOutage }) => (
  <Badge tone={STATE_TONES[outage.state]}>{OUTAGE_STATE_LABELS[outage.state]}</Badge>
);

export function SrBadge({ outage }: { outage: IspOutage }) {
  // Nobody is going to raise one for an outage that closed by itself.
  if (outage.state === "auto" && outage.srState === "none") {
    return <span className="text-muted-foreground">—</span>;
  }
  const closed = outage.srState === "closed" ? " (closed)" : "";
  return (
    <Badge tone={SR_TONES[outage.srState]}>
      {outage.srNumber ? `${srName(outage.srNumber)}${closed}` : OUTAGE_SR_LABELS[outage.srState]}
    </Badge>
  );
}

export const SrStatusBadge = ({ status }: { status: SrStatus }) => (
  <Badge tone={SR_TONES[status]}>{status === "open" ? "Open" : "Closed"}</Badge>
);
