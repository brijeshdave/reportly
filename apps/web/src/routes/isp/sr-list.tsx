// Author: Brijesh Dave <https://github.com/brijeshdave>
// Every service request raised with a provider, open ones and closed.
import { type IspSr, PERMISSIONS, formatDateTime } from "@reportly/shared";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { Can } from "@/components/can.js";
import { DataTable, type TableColumn } from "@/components/data-table/data-table.js";
import type { FilterDef } from "@/components/data-table/filter-sidebar.js";
import { Button, PageHeader } from "@/components/ui/primitives.js";
import { useListResource } from "@/hooks/use-list-resource.js";
import { SrStatusBadge } from "@/routes/isp/outage-badges.js";
import { RaiseSr } from "@/routes/isp/raise-sr.js";
import { linkFilters, useLinks } from "@/routes/isp/use-isp.js";

const none = <span className="text-muted-foreground">—</span>;

const SrLink = ({ sr }: { sr: IspSr }) => (
  <Link
    to="/isp/requests/$srId"
    params={{ srId: sr.id }}
    className="font-medium text-foreground hover:underline"
  >
    {sr.number ?? "No number yet"}
  </Link>
);

const columns: TableColumn<IspSr>[] = [
  {
    id: "number",
    accessorKey: "number",
    header: "SR number",
    cell: ({ row }) => <SrLink sr={row.original} />,
  },
  {
    id: "status",
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => <SrStatusBadge status={row.original.status} />,
  },
  { id: "linkName", accessorKey: "linkName", header: "Link" },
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
    id: "raisedAt",
    accessorKey: "raisedAt",
    header: "Raised",
    cell: ({ row: { original: sr } }) => (
      <>
        {formatDateTime(sr.raisedAt)}
        <span className="block text-xs text-muted-foreground">{sr.raisedByName}</span>
      </>
    ),
  },
  {
    id: "lastUpdateAt",
    accessorKey: "lastUpdateAt",
    header: "Last update",
    enableSorting: false,
    cell: ({ row }) => formatDateTime(row.original.lastUpdateAt),
  },
  { id: "outages", accessorKey: "outages", header: "Outages", enableSorting: false },
  {
    id: "contact",
    accessorKey: "contact",
    header: "Spoke to",
    cell: ({ row }) => row.original.contact ?? none,
  },
  {
    id: "closedAt",
    accessorKey: "closedAt",
    header: "Closed",
    cell: ({ row: { original: sr } }) =>
      sr.closedAt ? (
        <>
          {formatDateTime(sr.closedAt)}
          <span className="block text-xs text-muted-foreground">{sr.closedByName}</span>
        </>
      ) : (
        none
      ),
  },
];

const OWN_FILTERS: FilterDef[] = [
  { field: "raisedAt", label: "Raised", kind: "daterange" },
  { field: "number", label: "SR number", kind: "text" },
  { field: "raisedBy", label: "Raised by", kind: "people" },
  { field: "contact", label: "Spoke to", kind: "text" },
  { field: "closedAt", label: "Closed", kind: "daterange" },
  { field: "closedBy", label: "Closed by", kind: "people" },
];

export function IspSrsPage() {
  const list = useListResource<IspSr>({
    resource: "isp-requests",
    path: "/isp/requests",
    initial: { sortBy: "raisedAt", sortDir: "desc" },
  });
  const links = useLinks().data;
  const [raising, setRaising] = useState(false);
  const filterDefs = useMemo(() => [...OWN_FILTERS, ...linkFilters(links ?? [])], [links]);
  return (
    <>
      <PageHeader
        title="Service requests"
        description="Every SR or support case raised with a provider, and what has happened to it."
        actions={
          <Can permission={PERMISSIONS.ISP_LOG}>
            <Button size="sm" onClick={() => setRaising(true)}>
              <Plus className="h-4 w-4" aria-hidden />
              Raise SR
            </Button>
          </Can>
        }
      />
      <DataTable
        {...list}
        columns={columns}
        filterDefs={filterDefs}
        quickSearch={{ field: "search", placeholder: "Number, link, circuit ID, any update…" }}
        quickToggle={{
          field: "status",
          label: "Open or closed",
          options: [
            { value: "open", label: "Open" },
            { value: "closed", label: "Closed" },
          ],
        }}
        initialColumnVisibility={{ circuitId: false, contact: false }}
        emptyTitle="No service requests"
        emptyDescription="Raise one here, or from the outage it is about."
        renderCard={(sr) => (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <SrLink sr={sr} />
              <p className="text-xs text-muted-foreground">
                {sr.linkName} · {formatDateTime(sr.raisedAt)}
              </p>
            </div>
            <SrStatusBadge status={sr.status} />
          </div>
        )}
      />
      {raising ? <RaiseSr onClose={() => setRaising(false)} /> : null}
    </>
  );
}
