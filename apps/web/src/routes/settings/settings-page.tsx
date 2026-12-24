// Author: Brijesh Dave <https://github.com/brijeshdave>
// Admin settings, grouped by what they are about. Every form is generated from the shared
// registry, so a new setting appears here the moment it is declared. Writes take
// effect immediately: the API reloads auth, logging and debug in place.
import {
  DEBUG_MODE,
  NOTIFICATION_DELIVERY,
  NOTIFICATION_LANE_OVERRIDES,
  NOTIFICATION_MATRIX,
  defaultFor,
  type NotificationDeliverySettings,
  type NotificationLaneOverrides,
  type NotificationMatrix,
  PERMISSIONS,
  type SettingDef,
  formatDateTime,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { usePermission } from "@/components/can.js";
import { SETTING_SECTIONS } from "@/components/settings/setting-titles.js";
import { SettingsNav } from "@/components/settings/settings-nav.js";
import { SettingForm } from "@/components/settings/setting-form.js";
import { NotificationMatrixCard } from "@/routes/settings/notification-matrix.js";
import { Alert, Spinner } from "@/components/ui/form.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Badge, Button, Card, PageHeader } from "@/components/ui/primitives.js";
import { errorMessage } from "@/lib/error-message.js";
import { ChannelTestCard } from "@/routes/settings/channel-test-card.js";
import { SystemRolesNotice } from "@/routes/settings/system-roles-card.js";
import { debugQuery, queryKeys } from "@/lib/queries.js";
import { disableDebug, enableDebug } from "@/services/debug.js";
import { fetchAllSettings, saveSystemSetting, type SettingRecord } from "@/services/settings.js";

/**
 * Debug is toggled through its own endpoints, and the notification matrix is a grid the
 * generated form would draw as comma-separated strings. Both have a card of their own.
 */
const hasOwnCard = (def: SettingDef) =>
  def.namespace === "debug" || def.key === NOTIFICATION_MATRIX.key;

export function SettingsPage({ tab }: { tab: string }) {
  const navigate = useNavigate({ from: "/settings" });
  const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
  const queryClient = useQueryClient();

  const settings = useQuery({ queryKey: ["settings"], queryFn: fetchAllSettings });

  const save = useMutation({
    mutationFn: ({ def, value }: { def: SettingDef; value: unknown }) =>
      saveSystemSetting(def.namespace, def.key, value),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      // A theme or table-default change alters the caller's own effective values.
      await queryClient.invalidateQueries({ queryKey: queryKeys.preferences });
    },
  });

  if (settings.isLoading) return <Spinner />;
  if (settings.error) return <ErrorAlert error={settings.error} />;

  const section = SETTING_SECTIONS.find((s) => s.id === tab) ?? SETTING_SECTIONS[0]!;
  const activeTab = section.id;
  const byKey = new Map(
    (settings.data ?? []).map((record: SettingRecord) => [
      `${record.namespace}.${record.key}`,
      record.value,
    ]),
  );

  return (
    <>
      <PageHeader
        title="Settings"
        description="Organisation-wide defaults. Changes apply immediately, without a restart."
        actions={canManage ? undefined : <Badge>Read only</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10">
        <SettingsNav
          active={activeTab}
          onSelect={(id) => void navigate({ search: { tab: id }, replace: true })}
        />
        <div className="flex min-w-0 max-w-3xl flex-col gap-4">
          <h2 className="text-lg font-semibold">{section.label}</h2>
          {activeTab === "features" ? (
            <p className="text-sm text-muted-foreground">
              What a company has until somebody chooses for it. Each company is set on the{" "}
              <Link to="/settings/features" className="font-medium text-primary underline">
                Features
              </Link>{" "}
              page.
            </p>
          ) : null}
          {activeTab === "debug" ? (
            <DebugCard />
          ) : (
            <>
              {activeTab === "access" ? <SystemRolesNotice /> : null}
              {section.defs
                .filter((def) => !hasOwnCard(def))
                .map((def) => (
                  <SettingForm
                    key={`${def.namespace}.${def.key}`}
                    def={def}
                    value={
                      (byKey.get(`${def.namespace}.${def.key}`) ?? {}) as Record<string, unknown>
                    }
                    disabled={!canManage}
                    onSave={(value) => save.mutateAsync({ def, value })}
                  />
                ))}
              {/* Only where the channels are configured — it is a way to send mail
                from this installation's server, so it sits with that. */}
              {activeTab === "channels" ? <ChannelTestCard disabled={!canManage} /> : null}
              {activeTab === "notifications" ? (
                <NotificationMatrixCard
                  // Whatever is stored, else the catalogue's own defaults — so the
                  // grid shows what is actually being sent today, not a blank slate.
                  matrix={
                    (byKey.get(
                      `${NOTIFICATION_MATRIX.namespace}.${NOTIFICATION_MATRIX.key}`,
                    ) as NotificationMatrix) ?? {}
                  }
                  delivery={
                    (byKey.get(
                      `${NOTIFICATION_DELIVERY.namespace}.${NOTIFICATION_DELIVERY.key}`,
                    ) as NotificationDeliverySettings) ?? defaultFor(NOTIFICATION_DELIVERY)
                  }
                  lanes={
                    (byKey.get(
                      `${NOTIFICATION_LANE_OVERRIDES.namespace}.${NOTIFICATION_LANE_OVERRIDES.key}`,
                    ) as NotificationLaneOverrides) ?? {}
                  }
                  disabled={!canManage}
                  onSave={(value) => save.mutateAsync({ def: NOTIFICATION_MATRIX, value })}
                  onSaveLanes={(value) =>
                    save.mutateAsync({ def: NOTIFICATION_LANE_OVERRIDES, value })
                  }
                />
              ) : null}
            </>
          )}
        </div>
      </div>
    </>
  );
}

const DURATIONS = [15, 60, 240];

function DebugCard() {
  const canToggle = usePermission(PERMISSIONS.DEBUG_TOGGLE);
  const [minutes, setMinutes] = useState(60);
  const queryClient = useQueryClient();

  const status = useQuery(debugQuery);

  const toggle = useMutation({
    mutationFn: (on: boolean) => (on ? enableDebug("system", minutes) : disableDebug("system")),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.debug });
    },
  });

  if (status.isLoading) return <Spinner />;

  const system = status.data?.system;
  const on = Boolean(system?.enabled);

  return (
    <Card className="max-w-lg p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">System debug mode</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Verbose request logging with query counts, for everyone. It always expires on its own,
            so it can't be left on by accident.
          </p>
        </div>
        <Badge tone={on ? "warning" : "neutral"}>{on ? "On" : "Off"}</Badge>
      </div>

      {on && system?.expiresAt ? (
        <Alert tone="info" className="mt-4">
          Turns off automatically at {formatDateTime(system.expiresAt)}.
        </Alert>
      ) : null}

      {toggle.error ? (
        <Alert tone="error" className="mt-4">
          {errorMessage(toggle.error)}
        </Alert>
      ) : null}

      <div className="mt-4 flex items-end gap-3">
        {!on ? (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            For
            <select
              value={minutes}
              onChange={(event) => setMinutes(Number(event.target.value))}
              disabled={!canToggle}
              className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
              aria-label="Debug duration in minutes"
            >
              {DURATIONS.map((option) => (
                <option key={option} value={option}>
                  {option} minutes
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <Button
          size="sm"
          variant={on ? "destructive" : "primary"}
          disabled={!canToggle || toggle.isPending}
          onClick={() => toggle.mutate(!on)}
        >
          {toggle.isPending ? <Spinner /> : null}
          {on ? "Turn off debug" : "Turn on debug"}
        </Button>
      </div>

      {DEBUG_MODE.description ? (
        <p className="mt-4 text-xs text-muted-foreground">{DEBUG_MODE.description}</p>
      ) : null}
    </Card>
  );
}
