// Author: Brijesh Dave <https://github.com/brijeshdave>
// Internet links: what is up now, what went down, the graphs, and the setup.
import { PERMISSIONS } from "@reportly/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { FileText } from "lucide-react";

import { usePermission } from "@/components/can.js";
import { PageTabs, TabPanel } from "@/components/page-tabs.js";
import { PageHeader } from "@/components/ui/primitives.js";
import { AlertSettings } from "@/routes/isp/alert-settings.js";
import { LinksTab } from "@/routes/isp/links-tab.js";
import { OutagesTab } from "@/routes/isp/outages-tab.js";
import { IspTrends } from "@/routes/isp/isp-trends.js";

const TABS = [
  { id: "links", label: "Links" },
  { id: "outages", label: "Outages" },
  { id: "trends", label: "Graphs" },
  { id: "setup", label: "Setup" },
];

export function IspPage({ tab }: { tab: string }) {
  const navigate = useNavigate({ from: "/isp" });
  const canManage = usePermission(PERMISSIONS.ISP_MANAGE);
  const canReport = usePermission(PERMISSIONS.REPORTS_VIEW_ISP_UPTIME);
  const tabs = canManage ? TABS : TABS.filter((t) => t.id !== "setup");
  const active = tabs.some((t) => t.id === tab) ? tab : "links";
  return (
    <>
      <PageHeader
        title="Internet links"
        description="Which links are up, what went down, and what was done about it."
        actions={
          canReport ? (
            <Link
              to="/reports"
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
      <TabPanel id="links" active={active}>
        <LinksTab />
      </TabPanel>
      <TabPanel id="outages" active={active}>
        <OutagesTab />
      </TabPanel>
      <TabPanel id="trends" active={active}>
        <IspTrends />
      </TabPanel>
      <TabPanel id="setup" active={active}>
        <AlertSettings />
      </TabPanel>
    </>
  );
}
