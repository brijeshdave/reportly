// Author: Brijesh Dave <https://github.com/brijeshdave>
// Pick devices for a filter, out of a register too long to download.
//
// The search runs on the server. Loading one page and searching that hid every
// device after the first hundred.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { MultiSelect } from "@/components/multi-select.js";
import { useDebounced } from "@/hooks/use-debounced.js";
import { deviceHint } from "@/lib/device-hint.js";
import { fetchDevicesByIds, searchDevices } from "@/services/assets.js";

export function DeviceFilter({
  values,
  onChange,
  locationIds,
}: {
  values: string[];
  /** The sites the report is narrowed to; only their devices are offered. */
  locationIds: string[];
  onChange: (values: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const term = useDebounced(query, 250);

  const matches = useQuery({
    queryKey: ["devices", "filter", term, locationIds],
    queryFn: () => searchDevices(term, locationIds),
    staleTime: 30_000,
  });
  // A saved report names devices that need not be among the matches. Without this the
  // box would only say how many there are.
  const chosen = useQuery({
    queryKey: ["devices", "chosen", values],
    queryFn: () => fetchDevicesByIds(values),
    enabled: values.length > 0,
    placeholderData: (previous) => previous,
  });

  const picked = (chosen.data ?? []).filter((d) => values.includes(d.id));
  const rows = [
    ...picked,
    ...(matches.data ?? []).filter((d) => !picked.some((p) => p.id === d.id)),
  ];

  return (
    <MultiSelect
      ariaLabel="Device"
      values={values}
      onChange={onChange}
      options={rows.map((d) => ({ value: d.id, label: d.name, hint: deviceHint(d) }))}
      onQueryChange={setQuery}
      placeholder="Any device"
    />
  );
}
