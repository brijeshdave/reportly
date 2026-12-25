// Author: Brijesh Dave <https://github.com/brijeshdave>
// The span and the site a page of graphs covers. Starts on the last thirty days.
import { addDays, daysApart, formatDate, todayIn } from "@reportly/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Alert, Input, Select, Spinner } from "@/components/ui/form.js";
import { sessionQuery } from "@/lib/queries.js";
import { fetchLocations } from "@/services/locations.js";

/**
 * The company's today, which is the day its entries are filed under. The browser's own
 * can be a day behind, and a span ending there leaves out what was just entered.
 */
function useToday(): string {
  const { data } = useQuery(sessionQuery);
  return data?.timeZone ? todayIn(data.timeZone) : new Date().toLocaleDateString("en-CA");
}

export function useSpan() {
  const today = useToday();
  const [to, setTo] = useState(today);
  const [from, setFrom] = useState(() => addDays(today, -29));
  const [locationId, setLocationId] = useState("");
  return {
    from,
    to,
    locationId,
    setFrom,
    setTo,
    setLocationId,
    /** Whether the API will take it: the right way round, and a year at most. */
    usable: from <= to && daysApart(from, to) <= 366,
    label: `${formatDate(from)} to ${formatDate(to)}`,
  };
}

export function SpanFilter({ span, busy }: { span: ReturnType<typeof useSpan>; busy: boolean }) {
  const today = useToday();
  const locations = useQuery({ queryKey: ["locations"], queryFn: fetchLocations });
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          aria-label="From"
          className="w-44"
          value={span.from}
          max={span.to}
          onChange={(e) => e.target.value && span.setFrom(e.target.value)}
        />
        <span className="text-sm text-muted-foreground">to</span>
        <Input
          type="date"
          aria-label="To"
          className="w-44"
          value={span.to}
          max={today}
          onChange={(e) => e.target.value && span.setTo(e.target.value)}
        />
        <Select
          aria-label="Site"
          className="w-48"
          value={span.locationId}
          onChange={(e) => span.setLocationId(e.target.value)}
        >
          <option value="">Every site</option>
          {(locations.data ?? []).map((site) => (
            <option key={site.id} value={site.id}>
              {site.name}
            </option>
          ))}
        </Select>
        {busy ? <Spinner /> : null}
      </div>
      {span.usable ? null : <Alert tone="warning">Choose a span of a year or less.</Alert>}
    </>
  );
}
