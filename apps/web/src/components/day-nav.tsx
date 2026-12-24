// Author: Brijesh Dave <https://github.com/brijeshdave>
// Step through the days of a daily sheet, never past today.
import { addDays } from "@reportly/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Input } from "@/components/ui/form.js";
import { Button } from "@/components/ui/primitives.js";

export function DayNav({
  day,
  today,
  onDay,
}: {
  day: string;
  today: string;
  onDay: (day: string) => void;
}) {
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-label="The day before"
        onClick={() => onDay(addDays(day, -1))}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden />
      </Button>
      <Input
        type="date"
        aria-label="Day"
        className="w-44"
        value={day}
        max={today}
        onChange={(e) => {
          if (e.target.value) onDay(e.target.value);
        }}
      />
      <Button
        variant="secondary"
        size="sm"
        aria-label="The day after"
        disabled={day >= today}
        onClick={() => onDay(addDays(day, 1))}
      >
        <ChevronRight className="h-4 w-4" aria-hidden />
      </Button>
    </>
  );
}
