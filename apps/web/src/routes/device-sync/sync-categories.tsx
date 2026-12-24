// Author: Brijesh Dave <https://github.com/brijeshdave>
// What a sync does with each Snipe-IT category, one row each, all of them in view.
import { type DeviceSyncConfig, type SnipeOptions, saveDeviceSyncSchema } from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { SegmentedTabs } from "@/components/segmented-tabs.js";
import { useUnsavedChanges } from "@/components/unsaved-changes.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Input, Spinner } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fetchSnipeOptions, saveSyncConfig } from "@/services/device-sync.js";

type Choice = "sync" | "update" | "off";
const CHOICES: { value: Choice; label: string; means: string }[] = [
  { value: "sync", label: "Sync", means: "add, update and retire devices" },
  {
    value: "update",
    label: "Only update",
    means: "keep known devices up to date and nothing else. Use this for printers",
  },
  { value: "off", label: "Leave out", means: "do not touch these devices" },
];

export function SyncCategories({ config }: { config: DeviceSyncConfig }) {
  const options = useQuery({
    queryKey: ["device-sync", "options", config.baseUrl],
    queryFn: fetchSnipeOptions,
    enabled: config.tokenSet,
    retry: false,
    staleTime: 60_000,
  });

  if (!config.tokenSet) {
    return (
      <Alert tone="info" className="mt-6">
        Connect to Snipe-IT on the{" "}
        <Link to="/device-sync" search={{ tab: "setup" }} className="font-medium underline">
          Setup
        </Link>{" "}
        tab first. Its categories are then listed here.
      </Alert>
    );
  }
  if (options.error) return <ErrorAlert error={options.error} />;
  // Never edited without the live list: with it missing, "everything" would mean nothing.
  if (!options.data) return <Spinner />;
  return <Editor config={config} live={options.data.categories} />;
}

/** What is stored for one category. An empty list of categories means all of them. */
function storedChoice(config: DeviceSyncConfig, name: string): Choice {
  if (config.categories.length > 0 && !config.categories.includes(name)) return "off";
  return config.updateOnly.includes(name) ? "update" : "sync";
}

function Editor({ config, live }: { config: DeviceSyncConfig; live: SnipeOptions["categories"] }) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<Choice | "all">("all");
  const [saved, setSaved] = useState(false);

  // One Snipe-IT has since renamed or deleted still shows, or it would be dropped unseen.
  const known = new Set(live.map((c) => c.name));
  const rows = [
    ...live,
    ...[...new Set([...config.categories, ...config.updateOnly])]
      .filter((name) => !known.has(name))
      .map((name) => ({ name, assets: null })),
  ];
  const { tokenSet: _tokenSet, ...stored } = config;

  const form = useForm({
    schema: saveDeviceSyncSchema,
    /** Only what was changed here; everything else shows what is saved. */
    initial: { picked: {} as Record<string, Choice> },
    toPayload: ({ picked }) => {
      const choice = (name: string) => picked[name] ?? storedChoice(config, name);
      const names = rows.map((r) => r.name);
      const wanted = names.filter((name) => choice(name) !== "off");
      return {
        ...stored,
        // Empty means all of them, including any Snipe-IT gains later.
        categories: wanted.length === names.length ? [] : wanted,
        updateOnly: names.filter((name) => choice(name) === "update"),
      };
    },
    submit: saveSyncConfig,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["device-sync", "config"] });
      form.set("picked", {});
      setSaved(true);
    },
  });
  const { picked } = form.values;
  const choiceOf = (name: string) => picked[name] ?? storedChoice(config, name);
  const changed = rows.filter((r) => choiceOf(r.name) !== storedChoice(config, r.name)).length;
  useUnsavedChanges("categories", changed > 0);

  const count = (choice: Choice) => rows.filter((r) => choiceOf(r.name) === choice).length;
  const shown = rows.filter(
    (r) =>
      r.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      (only === "all" || choiceOf(r.name) === only),
  );
  const pick = (names: string[], choice: Choice) => {
    setSaved(false);
    form.set("picked", { ...picked, ...Object.fromEntries(names.map((n) => [n, choice])) });
  };
  const nothing = rows.length > 0 && count("off") === rows.length;

  return (
    <form {...form.formProps} className="flex max-w-4xl flex-col gap-4 pt-6">
      <dl className="space-y-1 text-sm">
        {CHOICES.map((c) => (
          <div key={c.value}>
            <dt className="inline font-semibold">{c.label}:</dt>{" "}
            <dd className="inline text-muted-foreground">{c.means}.</dd>
          </div>
        ))}
        <p className="pt-1 text-muted-foreground">
          A device with cartridges or counters is only ever updated, whatever is chosen here.
        </p>
      </dl>

      {form.formError ? <ErrorAlert error={form.formError} /> : null}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Input
            type="search"
            aria-label="Find a category"
            placeholder="Find a category"
            className="w-full sm:w-56"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <SegmentedTabs
            ariaLabel="Show"
            value={only}
            onChange={setOnly}
            segments={[
              { value: "all", label: `All ${rows.length}` },
              ...CHOICES.map((c) => ({ value: c.value, label: `${c.label} ${count(c.value)}` })),
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/40 px-4 py-2 text-sm">
          <span className="text-muted-foreground">
            Set {shown.length === rows.length ? `all ${rows.length}` : `these ${shown.length}`} to
          </span>
          {CHOICES.map((c) => (
            <Button
              key={c.value}
              type="button"
              size="sm"
              variant="secondary"
              disabled={shown.length === 0}
              aria-label={`Set all shown to ${c.label}`}
              onClick={() =>
                pick(
                  shown.map((r) => r.name),
                  c.value,
                )
              }
            >
              {c.label}
            </Button>
          ))}
        </div>
        <ul className="divide-y divide-border">
          {shown.map((row) => (
            <li
              key={row.name}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium">{row.name}</div>
                <div className="text-xs text-muted-foreground">
                  {row.assets === null
                    ? "Not in Snipe-IT now"
                    : `${row.assets.toLocaleString()} ${row.assets === 1 ? "asset" : "assets"}`}
                </div>
              </div>
              <SegmentedTabs
                ariaLabel={`What to do with ${row.name}`}
                value={choiceOf(row.name)}
                onChange={(choice) => pick([row.name], choice)}
                segments={CHOICES.map(({ value, label }) => ({ value, label }))}
              />
            </li>
          ))}
        </ul>
        {shown.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">No category matches that.</p>
        ) : null}
      </Card>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
        <Button type="submit" disabled={form.submitting || changed === 0 || nothing}>
          {form.submitting ? <Spinner /> : null}
          Save categories
        </Button>
        <p className="text-sm text-muted-foreground" role="status">
          {nothing
            ? "Choose at least one category to sync or update."
            : changed > 0
              ? `${changed} changed, not saved yet.`
              : saved
                ? "Saved. Preview a sync to see what it would do."
                : count("off") === 0
                  ? "A category added to Snipe-IT later is synced too."
                  : "A category added to Snipe-IT later is left out until you choose it here."}
        </p>
      </div>
    </form>
  );
}
