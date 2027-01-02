// Author: Brijesh Dave <https://github.com/brijeshdave>
// The daily printer log: today's sheet, the graphs, and which printers are on it.
import { PERMISSIONS } from "@reportly/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { FileText } from "lucide-react";

import { usePermission } from "@/components/can.js";
import { PageTabs, TabPanel } from "@/components/page-tabs.js";
import { PageHeader } from "@/components/ui/primitives.js";
import { PrintSetup } from "@/routes/print-log/print-setup.js";
import { PrintSheetTab } from "@/routes/print-log/print-sheet.js";
import { PrintTrends } from "@/routes/print-log/print-trends.js";

const TABS = [
  { id: "sheet", label: "Daily sheet" },
  { id: "trends", label: "Graphs" },
  { id: "setup", label: "Setup" },
];

export function PrintLogPage({ tab }: { tab: string }) {
  const navigate = useNavigate({ from: "/print-log" });
  const canManage = usePermission(PERMISSIONS.PRINT_LOG_MANAGE);
  const canReport = usePermission(PERMISSIONS.REPORTS_VIEW_PRINT_LOG_DAILY);
  const tabs = canManage ? TABS : TABS.filter((t) => t.id !== "setup");
  const active = tabs.some((t) => t.id === tab) ? tab : "sheet";
  return (
    <>
      <PageHeader
        title="Print log"
        description="Read each printer's page counter once a day. The pages printed are worked out from it."
        actions={
          canReport ? (
            <Link
              to="/reports"
              search={{ tab: "Print log" }}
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
        <PrintSheetTab />
      </TabPanel>
      <TabPanel id="trends" active={active}>
        <PrintTrends />
      </TabPanel>
      <TabPanel id="setup" active={active}>
        <PrintSetup />
      </TabPanel>
    </>
  );
}
