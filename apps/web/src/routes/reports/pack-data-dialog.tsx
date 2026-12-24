// Author: Brijesh Dave <https://github.com/brijeshdave>
// Choosing what of the management pack goes into a data file, and in which format.
import {
  type ManagementPack,
  type PackExportChoice,
  type PackExportFormat,
  type PackSection,
  packPartKeys,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileDown } from "lucide-react";
import { useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Select, Spinner } from "@/components/ui/form.js";
import { Button } from "@/components/ui/primitives.js";
import { preferencesQuery } from "@/lib/queries.js";
import { exportPackData } from "@/services/analytics.js";
import { savePackChoice } from "@/services/settings.js";

const FORMATS: Record<PackExportFormat, string> = {
  json: "JSON — best for an AI",
  md: "Markdown — to paste into a chat",
  xlsx: "Excel",
  csv: "CSV",
};

interface Props {
  pack: ManagementPack;
  month: string;
  locationId?: string;
  departmentId?: string;
  sections: PackSection[];
  onClose: () => void;
}

export function PackDataDialog(props: Props) {
  const preferences = useQuery(preferencesQuery);
  // Waits for last time's choice, so the boxes do not change under somebody's hand.
  if (!preferences.data && !preferences.error) return null;
  return (
    <DetailDrawer
      label="Export the figures"
      header={<h2 className="font-semibold">Export the figures</h2>}
      onClose={props.onClose}
    >
      <Chooser
        {...props}
        initial={preferences.data?.packExport ?? { format: "json", leaveOut: [], names: false }}
      />
    </DetailDrawer>
  );
}

/** Everything in this pack that can be ticked, under the heading it appears under. */
function groupsOf(pack: ManagementPack) {
  const groups = [
    {
      title: "The month in numbers",
      parts: pack.indicators.map((i) => ({ key: i.key, label: i.label })),
    },
    ...pack.sections.map((s) => {
      const keys = packPartKeys(s);
      return {
        title: s.title,
        parts: [
          ...(keys.trend ? [{ key: keys.trend, label: s.trendTitle ?? s.title }] : []),
          ...s.series.map((x) => ({ key: x.key, label: x.title })),
          ...(keys.table ? [{ key: keys.table, label: s.table!.title }] : []),
        ],
      };
    }),
  ];
  if (pack.sites.length > 0) {
    groups.push({
      title: "Site by site",
      parts: [{ key: "sites", label: "The period at each site" }],
    });
  }
  return groups;
}

function Chooser({
  pack,
  month,
  locationId,
  departmentId,
  sections,
  initial,
}: Props & { initial: PackExportChoice }) {
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState(initial);
  const groups = groupsOf(pack);
  const out = new Set(choice.leaveOut);
  const chosen = groups.flatMap((g) => g.parts).filter((p) => !out.has(p.key)).length;
  const include = (keys: string[], on: boolean) =>
    setChoice((now) => ({
      ...now,
      leaveOut: on
        ? now.leaveOut.filter((k) => !keys.includes(k))
        : [...new Set([...now.leaveOut, ...keys])],
    }));

  const run = useMutation({
    mutationFn: async () => {
      await exportPackData({ ...choice, month, locationId, departmentId, sections });
      // Remembering is a kindness. Failing to must not look like a failed export.
      await savePackChoice(choice).catch(() => undefined);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: preferencesQuery.queryKey }),
  });

  return (
    <div className="space-y-5 p-5">
      <p className="text-sm text-muted-foreground">
        {pack.periodLabel}, as on the page. Each figure comes with its unit, the period before and
        what it means.
      </p>
      <Field label="Format">
        {(aria) => (
          <Select
            {...aria}
            value={choice.format}
            onChange={(e) => setChoice({ ...choice, format: e.target.value as PackExportFormat })}
          >
            {Object.entries(FORMATS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={!choice.names}
            onChange={(e) => setChoice({ ...choice, names: !e.target.checked })}
          />
          Replace people&apos;s names with Person 1, Person 2…
        </label>
        {choice.names ? (
          <Alert tone="warning">
            The file will hold real names. Think before giving it to an outside AI.
          </Alert>
        ) : (
          <p className="text-xs text-muted-foreground">
            A name typed into a device, a link or an issue is not replaced.
          </p>
        )}
      </div>
      {groups.map((group) => {
        const keys = group.parts.map((p) => p.key);
        const on = keys.filter((k) => !out.has(k)).length;
        return (
          <fieldset key={group.title} className="rounded-xl border border-border p-3">
            <legend className="px-1">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={on === keys.length}
                  ref={(box) => {
                    if (box) box.indeterminate = on > 0 && on < keys.length;
                  }}
                  onChange={(e) => include(keys, e.target.checked)}
                />
                {group.title}
              </label>
            </legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {group.parts.map((part) => (
                <label key={part.key} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!out.has(part.key)}
                    onChange={(e) => include([part.key], e.target.checked)}
                  />
                  {part.label}
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      {run.error ? <ErrorAlert error={run.error} /> : null}
      <Button disabled={chosen === 0 || run.isPending} onClick={() => run.mutate()}>
        {run.isPending ? <Spinner /> : <FileDown className="h-4 w-4" aria-hidden />}
        Download {chosen} {chosen === 1 ? "part" : "parts"}
      </Button>
    </div>
  );
}
