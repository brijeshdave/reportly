// Author: Brijesh Dave <https://github.com/brijeshdave>
// Whether a link is up, in one word and one colour.
import type { IspState } from "@reportly/shared";

import { Badge } from "@/components/ui/primitives.js";

const TONES = { up: "success", down: "danger", unknown: "neutral" } as const;
const WORDS = { up: "Up", down: "Down", unknown: "No signal yet" };

export function StateBadge({ state }: { state: IspState }) {
  return <Badge tone={TONES[state]}>{WORDS[state]}</Badge>;
}
