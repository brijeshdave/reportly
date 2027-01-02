// Author: Brijesh Dave <https://github.com/brijeshdave>
// The daily storage log: today's sheet, the graphs, and which volumes are on it.
import { PERMISSIONS } from "@reportly/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { FileText } from "lucide-react";

import { usePermission } from "@/components/can.js";
import { PageTabs, TabPanel } from "@/components/page-tabs.js";
import { PageHeader } from "@/components/ui/primitives.js";
import { StorageSetup } from "@/routes/storage-log/storage-setup.js";
import { StorageSheetTab } from "@/routes/storage-log/storage-sheet.js";
import { StorageTrends } from "@/routes/storage-log/storage-trends.js";

const TABS = [
  { id: "sheet", label: "Daily sheet" },
  { id: "trends", label: "Graphs" },
  { id: "setup", label: "Setup" },
];

export function StorageLogPage({ tab }: { tab: string }) {
  const navigate = useNavigate({ from: "/storage-log" });
  const canManage = usePermission(PERMISSIONS.STORAGE_LOG_MANAGE);
  const canReport = usePermission(PERMISSIONS.REPORTS_VIEW_STORAGE_LOG_DAILY);
  const tabs = canManage ? TABS : TABS.filter((t) => t.id !== "setup");
  const active = tabs.some((t) => t.id === tab) ? tab : "sheet";
  return (
    <>
      <PageHeader
        title="Storage log"
        description="Record how much of each volume is used once a day, and see which will run out first."
        actions={
          canReport ? (
            <Link
              to="/reports"
              search={{ tab: "Storage log" }}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <FileText className="h-4 w-4" aria-hidden />
              Reports
            </Link>
          ) : undefined
        }
      />
      <PageTabs
        tabs={tabs}
        active={active}
        onSelect={(id) => void navigate({ search: { tab: id }, replace: true })}
      />
      <TabPanel id="sheet" active={active}>
        <StorageSheetTab />
      </TabPanel>
      <TabPanel id="trends" active={active}>
        <StorageTrends />
      </TabPanel>
      <TabPanel id="setup" active={active}>
        <StorageSetup />
      </TabPanel>
    </>
  );
}
