// Author: Brijesh Dave <https://github.com/brijeshdave>
// How full a volume is, coloured by its own limits.
import type { StorageLevel } from "@reportly/shared";

import { Badge } from "@/components/ui/primitives.js";

const TONES = { ok: "success", warning: "warning", critical: "danger" } as const;
const WORDS = { ok: "", warning: " · Warning", critical: " · Critical" };

export function LevelBadge({ level, percent }: { level: StorageLevel; percent: number }) {
  return (
    <Badge tone={TONES[level]}>
      {percent.toFixed(1)}%{WORDS[level]}
    </Badge>
  );
}
