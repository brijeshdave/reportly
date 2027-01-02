// Author: Brijesh Dave <https://github.com/brijeshdave>
// What the internet pages share: reloading everything they show, and link choices.
import type { IspLink } from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { FilterDef } from "@/components/data-table/filter-sidebar.js";
import { fetchLinks } from "@/services/isp.js";

/** A change to an outage shows on its request, its link and the tables, so all reload. */
export function useIspRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => String(queryKey[0]).startsWith("isp"),
    });
}

export const useLinks = (refetchInterval?: number) =>
  useQuery({ queryKey: ["isp", "links"], queryFn: fetchLinks, refetchInterval });

const distinct = (values: (string | null)[]) =>
  [...new Set(values.filter((v) => v !== null))].sort((a, b) => a.localeCompare(b));

export const providersOf = (links: readonly IspLink[]) => distinct(links.map((l) => l.provider));
export const sitesOf = (links: readonly IspLink[]) =>
  [...new Map(links.flatMap((l) => (l.locationId ? [[l.locationId, l.locationName ?? ""]] : [])))]
    .map(([value, label]) => ({ value: value!, label: label! }))
    .sort((a, b) => a.label.localeCompare(b.label));

/** Filters by what a link is, for any table with a row about one. */
export const linkFilters = (links: readonly IspLink[]): FilterDef[] => [
  {
    field: "linkId",
    label: "Link",
    kind: "multiselect",
    options: links.map((l) => ({ value: l.id, label: l.name, hint: l.provider })),
  },
  {
    field: "provider",
    label: "Provider",
    kind: "multiselect",
    options: providersOf(links).map((p) => ({ value: p, label: p })),
  },
  { field: "locationId", label: "Site", kind: "multiselect", options: sitesOf(links) },
  { field: "circuitId", label: "Circuit ID", kind: "text" },
];
