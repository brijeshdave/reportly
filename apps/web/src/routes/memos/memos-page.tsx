// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memos to you, your people and their record, the memos given, templates and the setup.
import { type Memo, PERMISSIONS, formatDate } from "@reportly/shared";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Plus, ScrollText } from "lucide-react";
import { useState } from "react";

import { usePermission } from "@/components/can.js";
import { PageTabs, TabPanel } from "@/components/page-tabs.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Input, Spinner } from "@/components/ui/form.js";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives.js";
import { sessionQuery } from "@/lib/queries.js";
import { LevelBadge, StatusBadge } from "@/routes/memos/memo-badges.js";
import { MemoPeople } from "@/routes/memos/memo-people.js";
import { MemoSetup } from "@/routes/memos/memo-setup.js";
import { MemoSummary } from "@/routes/memos/memo-summary.js";
import { MemoTemplates } from "@/routes/memos/memo-templates.js";
import { fetchMemos } from "@/services/memos.js";

export function MemosPage({ tab }: { tab: string }) {
  const navigate = useNavigate({ from: "/memos" });
  const { data: session } = useSuspenseQuery(sessionQuery);
  const mayIssue = usePermission(PERMISSIONS.MEMOS_ISSUE);
  const mayTemplate = usePermission(PERMISSIONS.MEMOS_TEMPLATES);
  const mayManage = usePermission(PERMISSIONS.MEMOS_MANAGE);
  const memos = useQuery({ queryKey: ["memos", "list"], queryFn: fetchMemos });
  const all = memos.data ?? [];
  const received = all.filter((m) => m.recipientId === session.user.id);
  const given = all.filter((m) => m.recipientId !== session.user.id);
  const unread = received.filter((m) => m.status === "issued").length;
  // A manager with no grant of their own still reads what their people issued.
  const tabs = [
    { id: "received", label: unread > 0 ? `To me (${unread} new)` : "To me" },
    ...(mayIssue ? [{ id: "people", label: "People" }] : []),
    ...(mayIssue || given.length > 0 ? [{ id: "given", label: "Given" }] : []),
    ...(mayIssue ? [{ id: "record", label: "Record" }] : []),
    ...(mayTemplate ? [{ id: "templates", label: "Templates" }] : []),
    ...(mayManage ? [{ id: "setup", label: "Setup" }] : []),
  ];
  const active = tabs.some((t) => t.id === tab) ? tab : "received";

  return (
    <>
      <PageHeader
        title="Memos"
        description="Written reminders and warnings, and the answers to them."
        actions={
          mayIssue ? (
            <Link
              to="/memos/$memoId"
              params={{ memoId: "new" }}
              className="brand-gradient inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-medium text-primary-foreground"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Write a memo
            </Link>
          ) : undefined
        }
      />
      <PageTabs
        tabs={tabs}
        active={active}
        onSelect={(id) => void navigate({ search: { tab: id }, replace: true })}
      />
      {memos.error ? <ErrorAlert error={memos.error} className="mt-6" /> : null}
      {memos.isLoading ? <Spinner className="mt-6" /> : null}
      <TabPanel id="received" active={active}>
        <MemoTable memos={received} who="from" loaded={memos.isSuccess} />
      </TabPanel>
      <TabPanel id="people" active={active}>
        <MemoPeople />
      </TabPanel>
      <TabPanel id="given" active={active}>
        <MemoTable memos={given} who="to" loaded={memos.isSuccess} />
      </TabPanel>
      <TabPanel id="record" active={active}>
        <MemoSummary />
      </TabPanel>
      <TabPanel id="templates" active={active}>
        <MemoTemplates />
      </TabPanel>
      <TabPanel id="setup" active={active}>
        <MemoSetup />
      </TabPanel>
    </>
  );
}

function MemoTable({ memos, who, loaded }: { memos: Memo[]; who: "from" | "to"; loaded: boolean }) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const shown = memos.filter((m) =>
    [m.subject, m.recipientName, m.issuerName, m.type, String(m.number ?? "")].some((text) =>
      text.toLowerCase().includes(term),
    ),
  );
  if (loaded && memos.length === 0) {
    return (
      <div className="pt-6">
        <EmptyState
          icon={ScrollText}
          title={who === "from" ? "No memos to you" : "None given yet"}
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 pt-6">
      <Input
        type="search"
        aria-label="Search memos"
        placeholder="Search by person, subject or number"
        className="max-w-sm"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              {["Subject", ...(who === "to" ? ["To", "From"] : ["From"]), "Date", "Status"].map(
                (h) => (
                  <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-2">
                  <Link
                    to="/memos/$memoId"
                    params={{ memoId: m.id }}
                    className="font-medium hover:underline"
                  >
                    {m.subject}
                  </Link>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <LevelBadge level={m.level} />
                    {m.number ? `No. ${m.number} · ` : ""}
                    {m.type}
                  </div>
                </td>
                {who === "to" ? <td className="px-4 py-2">{m.recipientName}</td> : null}
                <td className="px-4 py-2">{m.issuerName}</td>
                <td className="whitespace-nowrap px-4 py-2">
                  {formatDate(m.issuedAt ?? m.createdAt)}
                </td>
                <td className="whitespace-nowrap px-4 py-2">
                  <StatusBadge status={m.status} />
                  {m.repliedAt ? (
                    <div className="mt-1 text-xs text-muted-foreground">Replied</div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loaded && shown.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nothing matches.</p>
        ) : null}
      </Card>
    </div>
  );
}
