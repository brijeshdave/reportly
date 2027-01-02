// Author: Brijesh Dave <https://github.com/brijeshdave>
// Every outage, with filters on all that is known about it and its link.
import {
  ISP_CAUSES,
  ISP_CAUSE_LABELS,
  type IspOutage,
  OUTAGE_SR_LABELS,
  OUTAGE_SR_STATES,
  OUTAGE_STATES,
  OUTAGE_STATE_LABELS,
  formatDateTime,
  formatSeconds,
} from "@reportly/shared";
import { useMemo, useState } from "react";

import { DataTable, type TableColumn } from "@/components/data-table/data-table.js";
import type { FilterDef } from "@/components/data-table/filter-sidebar.js";
import { useListResource } from "@/hooks/use-list-resource.js";
import { ResolvedBadge, SrBadge } from "@/routes/isp/outage-badges.js";
import { OutageDrawer } from "@/routes/isp/outage-drawer.js";
import { RaiseSr } from "@/routes/isp/raise-sr.js";
import { linkFilters, useLinks } from "@/routes/isp/use-isp.js";

const none = <span className="text-muted-foreground">—</span>;

const columnsWith = (open: (outage: IspOutage) => void): TableColumn<IspOutage>[] => [
  {
    id: "linkName",
    accessorKey: "linkName",
    header: "Link",
    cell: ({ row: { original: o } }) => (
      <button
        type="button"
        className="text-left font-medium hover:underline"
        aria-label={`Open the outage of ${o.linkName} at ${formatDateTime(o.startedAt)}`}
        onClick={() => open(o)}
      >
        {o.linkName}
      </button>
    ),
  },
  {
    id: "state",
    accessorKey: "state",
    header: "Resolved",
    cell: ({ row: { original: o } }) => (
      <>
        <ResolvedBadge outage={o} />
        {o.resolvedByName ? (
          <span className="block text-xs text-muted-foreground">{o.resolvedByName}</span>
        ) : null}
      </>
    ),
  },
  {
    id: "srNumber",
    accessorKey: "srNumber",
    header: "SR",
    cell: ({ row }) => <SrBadge outage={row.original} />,
  },
  {
    id: "startedAt",
    accessorKey: "startedAt",
    header: "Went down",
    cell: ({ row }) => formatDateTime(row.original.startedAt),
  },
  {
    id: "endedAt",
    accessorKey: "endedAt",
    header: "Came back",
    cell: ({ row }) => (row.original.endedAt ? formatDateTime(row.original.endedAt) : none),
  },
  {
    id: "seconds",
    accessorKey: "seconds",
    header: "Lasted",
    cell: ({ row }) => formatSeconds(row.original.seconds),
  },
  {
    id: "cause",
    accessorKey: "cause",
    header: "Cause",
    cell: ({ row }) => (row.original.cause ? ISP_CAUSE_LABELS[row.original.cause] : none),
  },
  { id: "provider", accessorKey: "provider", header: "Provider" },
  {
    id: "locationName",
    accessorKey: "locationName",
    header: "Site",
    cell: ({ row }) => row.original.locationName ?? none,
  },
  {
    id: "circuitId",
    accessorKey: "circuitId",
    header: "Circuit ID",
    cell: ({ row }) => row.original.circuitId ?? none,
  },
  {
    id: "resolvedAt",
    accessorKey: "resolvedAt",
    header: "Resolved at",
    cell: ({ row }) => (row.original.resolvedAt ? formatDateTime(row.original.resolvedAt) : none),
  },
  ...(["resolution", "remarks"] as const).map((id): TableColumn<IspOutage> => ({
    id,
    accessorKey: id,
    header: id === "resolution" ? "What fixed it" : "Remarks",
    wrap: true,
    enableSorting: false,
    cell: ({ row }) => row.original[id] ?? none,
  })),
];

const choices = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
  values.map((value) => ({ value, label: labels[value] }));

const OWN_FILTERS: FilterDef[] = [
  { field: "startedAt", label: "Went down", kind: "daterange" },
  {
    field: "state",
    label: "Resolved",
    kind: "multiselect",
    options: choices(OUTAGE_STATES, OUTAGE_STATE_LABELS),
  },
  {
    field: "srState",
    label: "Service request",
    kind: "multiselect",
    options: choices(OUTAGE_SR_STATES, OUTAGE_SR_LABELS),
  },
  { field: "srNumber", label: "SR number", kind: "text" },
  {
    field: "cause",
    label: "Cause",
    kind: "multiselect",
    options: choices(ISP_CAUSES, ISP_CAUSE_LABELS),
  },
  { field: "seconds", label: "Lasted at least (seconds)", kind: "number", op: "gte" },
  { field: "resolvedBy", label: "Resolved by", kind: "people" },
  { field: "endedAt", label: "Came back", kind: "daterange" },
];

export function OutageList() {
  const list = useListResource<IspOutage>({
    resource: "isp-outages",
    path: "/isp/outages",
    initial: { sortBy: "startedAt", sortDir: "desc" },
  });
  const links = useLinks().data;
  const [open, setOpen] = useState<IspOutage | null>(null);
  const [raising, setRaising] = useState<IspOutage | null>(null);
  const columns = useMemo(() => columnsWith(setOpen), []);
  const filterDefs = useMemo(() => [...OWN_FILTERS, ...linkFilters(links ?? [])], [links]);

  return (
    <>
      <DataTable
        {...list}
        columns={columns}
        filterDefs={filterDefs}
        quickSearch={{ field: "search", placeholder: "Link, provider, circuit ID, SR number…" }}
        initialColumnVisibility={{
          circuitId: false,
          resolvedAt: false,
          resolution: false,
          remarks: false,
        }}
        emptyTitle="No outages here"
        emptyDescription="They appear when a monitoring tool, or somebody, says a link is down."
        renderCard={(o) => (
          <button
            type="button"
            className="flex w-full items-start justify-between gap-3 text-left"
            onClick={() => setOpen(o)}
          >
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{o.linkName}</span>
              <span className="text-xs text-muted-foreground">
                {formatDateTime(o.startedAt)} · {formatSeconds(o.seconds)}
              </span>
            </span>
            <span className="flex flex-col items-end gap-1">
              <ResolvedBadge outage={o} />
              <SrBadge outage={o} />
            </span>
          </button>
        )}
      />
      {open ? (
        <OutageDrawer
          key={open.id}
          row={open}
          onClose={() => setOpen(null)}
          onRaise={(outage) => {
            setOpen(null);
            setRaising(outage);
          }}
        />
      ) : null}
      {raising ? <RaiseSr outage={raising} onClose={() => setRaising(null)} /> : null}
    </>
  );
}
