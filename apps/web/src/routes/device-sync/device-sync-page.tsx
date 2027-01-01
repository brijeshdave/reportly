// Author: Brijesh Dave <https://github.com/brijeshdave>
// Snipe-IT sync: see what would change, apply it, take it back — and set it up.
import { PERMISSIONS } from "@reportly/shared";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { usePermission } from "@/components/can.js";
import { PageTabs, TabPanel } from "@/components/page-tabs.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Spinner } from "@/components/ui/form.js";
import { PageHeader } from "@/components/ui/primitives.js";
import { SyncCategories } from "@/routes/device-sync/sync-categories.js";
import { SyncMatching } from "@/routes/device-sync/sync-matching.js";
import { SyncRuns } from "@/routes/device-sync/sync-runs.js";
import { SyncSetup } from "@/routes/device-sync/sync-setup.js";
import { fetchSyncConfig } from "@/services/device-sync.js";

const TABS = [
  { id: "sync", label: "Sync" },
  { id: "categories", label: "Categories" },
  { id: "matching", label: "Matching" },
  { id: "setup", label: "Setup" },
];

export function DeviceSyncPage({ tab }: { tab: string }) {
  const navigate = useNavigate({ from: "/device-sync" });
  const canManage = usePermission(PERMISSIONS.DEVICE_SYNC_MANAGE);
  const config = useQuery({
    queryKey: ["device-sync", "config"],
    queryFn: fetchSyncConfig,
    refetchInterval: (query) => (query.state.data?.running ? 2_000 : 60_000),
  });

  if (config.isLoading) return <Spinner />;
  if (config.error || !config.data) return <ErrorAlert error={config.error} />;

  const active = canManage && TABS.some((t) => t.id === tab) ? tab : "sync";
  return (
    <>
      <PageHeader
        title="Snipe-IT sync"
        description="Fills the device register from Snipe-IT. Nothing is ever written back to it."
      />
      <PageTabs
        tabs={canManage ? TABS : TABS.slice(0, 1)}
        active={active}
        onSelect={(id) => void navigate({ search: { tab: id }, replace: true })}
      />
      <TabPanel id="sync" active={active}>
        <SyncRuns config={config.data} />
      </TabPanel>
      <TabPanel id="categories" active={active}>
        <SyncCategories config={config.data} />
      </TabPanel>
      <TabPanel id="matching" active={active}>
        <SyncMatching config={config.data} />
      </TabPanel>
      <TabPanel id="setup" active={active}>
        <SyncSetup config={config.data} />
      </TabPanel>
    </>
  );
}
