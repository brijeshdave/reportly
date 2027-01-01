// Author: Brijesh Dave <https://github.com/brijeshdave>
// Where Snipe-IT is, and which of its fields fills which of ours.
//
// The connection is saved first: the companies, categories and custom fields offered
// below it are read from the live server, which needs somewhere to ask.
import {
  type DeviceSyncConfig,
  SNIPE_FIELDS,
  SYNC_INTERVALS,
  SYNC_TARGETS,
  SYNC_TARGET_LABELS,
  type SyncTarget,
  saveDeviceSyncSchema,
} from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { MultiSelect } from "@/components/multi-select.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Input, Select, Spinner } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fetchSnipeOptions, fetchSyncTargets, saveSyncConfig } from "@/services/device-sync.js";

export function SyncSetup({ config }: { config: DeviceSyncConfig }) {
  const queryClient = useQueryClient();
  const options = useQuery({
    queryKey: ["device-sync", "options", config.baseUrl],
    queryFn: fetchSnipeOptions,
    enabled: config.tokenSet,
    retry: false,
    staleTime: 60_000,
  });

  const targets = useQuery({ queryKey: ["device-sync", "targets"], queryFn: fetchSyncTargets });

  const { tokenSet, ...stored } = config;
  const form = useForm({
    schema: saveDeviceSyncSchema,
    initial: { ...stored, token: "" },
    toPayload: (v) => ({
      ...v,
      baseUrl: v.baseUrl.trim(),
      token: v.token.trim() || undefined,
      // Kept on tabs of their own. This form's copies are as old as the page.
      categories: config.categories,
      updateOnly: config.updateOnly,
      aliases: config.aliases,
    }),
    submit: saveSyncConfig,
    onSuccess: async () => {
      form.set("token", "");
      await queryClient.invalidateQueries({ queryKey: ["device-sync"] });
    },
  });
  const { values } = form;

  const setRule = (target: SyncTarget, rule: Partial<DeviceSyncConfig["fieldMap"][SyncTarget]>) =>
    form.set("fieldMap", {
      ...values.fieldMap,
      [target]: { ...values.fieldMap[target], ...rule },
    });

  // Whatever is stored stays offered, even while Snipe-IT cannot be asked — or the
  // select would show something else and the next save would quietly change it.
  const customFields = [
    ...new Set([
      ...(options.data?.customFields ?? []),
      ...SYNC_TARGETS.flatMap((t) => {
        const source = values.fieldMap[t].source;
        return source?.startsWith("custom:") ? [source.slice(7)] : [];
      }),
    ]),
  ];
  const choices = (live: string[] | undefined, chosen: string[]) =>
    [...new Set([...(live ?? []), ...chosen])].map((name) => ({ value: name, label: name }));

  return (
    <form {...form.formProps} className="flex max-w-4xl flex-col gap-4 pt-6">
      {form.formError ? <ErrorAlert error={form.formError} /> : null}

      <Card className="space-y-4 p-6">
        <h2 className="text-sm font-semibold">Connection</h2>
        <Field label="Snipe-IT address" required error={form.errorFor("baseUrl")}>
          {(props) => (
            <Input
              {...props}
              placeholder="https://assets.example.com"
              {...form.register("baseUrl")}
            />
          )}
        </Field>
        <Field
          label="API token"
          required={!tokenSet}
          error={form.errorFor("token")}
          hint={
            tokenSet
              ? "One is saved. Leave this blank to keep it."
              : "In Snipe-IT: your name → Manage API Keys → Create New Token. Reading assets is all it needs."
          }
        >
          {(props) => (
            <Input {...props} type="password" autoComplete="off" {...form.register("token")} />
          )}
        </Field>
        {options.isFetching ? <Spinner /> : null}
        {options.error ? <ErrorAlert error={options.error} /> : null}
        {options.data ? <Alert tone="success">Connected to Snipe-IT.</Alert> : null}
      </Card>

      <Card className="space-y-4 p-6">
        <div>
          <h2 className="text-sm font-semibold">Which assets</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Everything that matches comes into the company you are working in. Leave this empty for
            every Snipe-IT company.
          </p>
        </div>
        <Field label="Snipe-IT companies">
          {(props) => (
            <MultiSelect
              {...props}
              values={values.companies}
              onChange={(next) => form.set("companies", next)}
              options={choices(options.data?.companies, values.companies)}
              placeholder="All companies"
            />
          )}
        </Field>
        <p className="text-sm">
          What happens to each category is on the{" "}
          <Link
            to="/device-sync"
            search={{ tab: "categories" }}
            className="font-medium text-primary underline"
          >
            Categories
          </Link>{" "}
          tab.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={values.createNew}
            onChange={(e) => form.set("createNew", e.target.checked)}
          />
          Add assets Reportly does not have yet
        </label>
      </Card>

      <Card className="space-y-4 p-6">
        <div>
          <h2 className="text-sm font-semibold">Fields</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Sites and departments have to exist here already. Match different names on the Matching
            tab. A blank in Snipe-IT never erases what is here.
          </p>
        </div>
        <div className="space-y-2">
          {SYNC_TARGETS.map((target) => {
            const rule = values.fieldMap[target];
            const label = SYNC_TARGET_LABELS[target];
            return (
              <div key={target} className="grid items-center gap-2 sm:grid-cols-[8rem_1fr_14rem]">
                <span className="text-sm font-medium">{label}</span>
                <Select
                  aria-label={`${label} comes from`}
                  value={rule.source ?? ""}
                  onChange={(e) => setRule(target, { source: e.target.value || null })}
                >
                  <option value="">Do not sync</option>
                  <optgroup label="Snipe-IT fields">
                    {SNIPE_FIELDS.map((field) => (
                      <option key={field.key} value={field.key}>
                        {field.label}
                      </option>
                    ))}
                  </optgroup>
                  {customFields.length > 0 ? (
                    <optgroup label="Custom fields">
                      {customFields.map((name) => (
                        <option key={name} value={`custom:${name}`}>
                          {name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </Select>
                <Select
                  aria-label={`When ${label} differs`}
                  value={rule.mode}
                  disabled={!rule.source}
                  onChange={(e) =>
                    setRule(target, { mode: e.target.value as "overwrite" | "fill" })
                  }
                >
                  <option value="overwrite">Snipe-IT wins</option>
                  <option value="fill">Only fill if empty</option>
                </Select>
              </div>
            );
          })}
        </div>
        <Field
          label="Create missing types in"
          error={form.errorFor("newTypesDepartmentId")}
          hint="A Snipe-IT category with no matching type becomes a new device type in this department."
        >
          {(props) => (
            <Select
              {...props}
              className="w-72"
              value={values.newTypesDepartmentId ?? ""}
              onChange={(e) => form.set("newTypesDepartmentId", e.target.value || null)}
            >
              <option value="">Do not create types</option>
              {(targets.data?.departmentId ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </Card>

      <Card className="space-y-4 p-6">
        <h2 className="text-sm font-semibold">Running</h2>
        <Field
          label="Sync automatically"
          error={form.errorFor("everyHours")}
          hint="Preview and apply one sync by hand first. Sync now works whichever you choose."
        >
          {(props) => (
            <Select
              {...props}
              className="w-72"
              value={values.dailyHour !== null ? "daily" : (values.everyHours ?? "")}
              onChange={(e) => {
                const choice = e.target.value;
                form.set("dailyHour", choice === "daily" ? 1 : null);
                form.set(
                  "everyHours",
                  SYNC_INTERVALS.find((hours) => String(hours) === choice) ?? null,
                );
              }}
            >
              <option value="">Only by hand</option>
              {SYNC_INTERVALS.map((hours) => (
                <option key={hours} value={hours}>
                  {hours === 1 ? "Every hour" : `Every ${hours} hours`}
                </option>
              ))}
              <option value="daily">Every day at a set time</option>
            </Select>
          )}
        </Field>
        {values.dailyHour !== null ? (
          <Field
            label="Every day at"
            error={form.errorFor("dailyHour")}
            hint="In this company's time zone."
          >
            {(props) => (
              <Select
                {...props}
                className="w-48"
                value={values.dailyHour ?? ""}
                onChange={(e) => form.set("dailyHour", Number(e.target.value))}
              >
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={hour}>
                    {String(hour).padStart(2, "0")}:00
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
        <Field label="When a synced device is no longer in Snipe-IT">
          {(props) => (
            <Select
              {...props}
              className="w-72"
              value={values.missing}
              onChange={(e) => form.set("missing", e.target.value as "flag" | "deactivate")}
            >
              <option value="flag">List it, change nothing</option>
              <option value="deactivate">Mark it inactive</option>
            </Select>
          )}
        </Field>
      </Card>

      <div>
        <Button type="submit" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          Save
        </Button>
      </div>
    </form>
  );
}
