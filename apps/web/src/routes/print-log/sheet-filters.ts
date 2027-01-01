// Author: Brijesh Dave <https://github.com/brijeshdave>
// Narrowing the day's sheet. Done here and not by the server, because the whole sheet is
// already loaded and a counter being typed must not be lost to a refetch.
import type { Filter, PrintSheetRow } from "@reportly/shared";

import type { FilterDef } from "@/components/data-table/filter-sidebar.js";

const NONE = "—";

const readers: Record<string, (row: PrintSheetRow) => string | null | undefined> = {
  name: (r) => r.name,
  assetTag: (r) => r.assetTag,
  identifier: (r) => r.identifier,
  model: (r) => r.model,
  type: (r) => r.typeName,
  site: (r) => r.locationName,
  department: (r) => r.departmentName,
  enteredBy: (r) => r.reading?.readByName,
  state: (r) => (r.reading ? "read" : "unread"),
  search: (r) =>
    [r.name, r.model, r.assetTag, r.identifier, r.typeName, r.locationName, r.departmentName]
      .filter(Boolean)
      .join(" "),
};

/** The same filters as the device list, offering only what is on this sheet. */
export function sheetFilterDefs(rows: PrintSheetRow[]): FilterDef[] {
  const many = (field: string, label: string): FilterDef => ({
    field,
    label,
    kind: "multiselect",
    options: [...new Set(rows.map((row) => readers[field]!(row) ?? NONE))]
      .sort((a, b) => a.localeCompare(b))
      .map((value) => ({ value, label: value === NONE ? "Not set" : value })),
  });
  return [
    { field: "name", label: "Printer", kind: "text" },
    { field: "assetTag", label: "Asset ID", kind: "text" },
    { field: "identifier", label: "Serial", kind: "text" },
    many("model", "Model"),
    many("type", "Type"),
    many("site", "Site"),
    many("department", "Department"),
    {
      field: "state",
      label: "Counter",
      kind: "select",
      options: [
        { value: "unread", label: "Still to read" },
        { value: "read", label: "Read" },
      ],
    },
    many("enteredBy", "Entered by"),
  ];
}

export function matchesSheetFilters(row: PrintSheetRow, filters: Filter[]): boolean {
  return filters.every(({ field, value }) => {
    const held = readers[field]?.(row) ?? NONE;
    if (Array.isArray(value)) return value.map(String).includes(held);
    if (field === "state") return held === value;
    return held.toLowerCase().includes(String(value).trim().toLowerCase());
  });
}
