// Author: Brijesh Dave <https://github.com/brijeshdave>
// Internet links: what is up now and the setup, with the outages and the graphs as pages
// of their own.
import { PERMISSIONS } from "@reportly/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { FileText } from "lucide-react";

import { usePermission } from "@/components/can.js";
import { PageTabs, TabPanel } from "@/components/page-tabs.js";
import { PageHeader } from "@/components/ui/primitives.js";
import { AlertSettings } from "@/routes/isp/alert-settings.js";
import { IspGraphs } from "@/routes/isp/isp-graphs.js";
import { LinksTab } from "@/routes/isp/links-tab.js";
import { OutageList } from "@/routes/isp/outage-list.js";
import { SharedWebhooks } from "@/routes/isp/shared-webhook.js";

const TABS = [
  { id: "links", label: "Links" },
  { id: "setup", label: "Setup" },
];

function Header({ title, description }: { title: string; description: string }) {
  const canReport = usePermission(PERMISSIONS.REPORTS_VIEW_ISP_UPTIME);
  return (
    <PageHeader
      title={title}
      description={description}
      actions={
        canReport ? (
          <Link
            to="/reports"
            search={{ tab: "Internet links" }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <FileText className="h-4 w-4" aria-hidden />
            Reports
          </Link>
        ) : undefined
      }
    />
  );
}

export function IspPage({ tab }: { tab: string }) {
  const navigate = useNavigate({ from: "/isp" });
  const canManage = usePermission(PERMISSIONS.ISP_MANAGE);
  const canHook = usePermission(PERMISSIONS.ISP_WEBHOOKS);
  const active = canManage && tab === "setup" ? "setup" : "links";
  return (
    <>
      <Header title="Internet links" description="Every connection, and whether it is up now." />
      {canManage ? (
        <PageTabs
          tabs={TABS}
          active={active}
          onSelect={(id) => void navigate({ search: { tab: id }, replace: true })}
        />
      ) : null}
      {active === "setup" ? (
        <TabPanel id="setup" active={active}>
          {canHook ? <SharedWebhooks /> : null}
          <AlertSettings />
        </TabPanel>
      ) : (
        <TabPanel id="links" active={active}>
          <LinksTab />
        </TabPanel>
      )}
    </>
  );
}

export function IspOutagesPage() {
  return (
    <>
      <Header
        title="Internet outages"
        description="Which links went down, for how long, and what was done about it."
      />
      <OutageList />
    </>
  );
}

export function IspGraphsPage() {
  return (
    <>
      <Header
        title="Uptime graphs"
        description="How the internet links did day by day, and why they went down."
      />
      <IspGraphs />
    </>
  );
}
