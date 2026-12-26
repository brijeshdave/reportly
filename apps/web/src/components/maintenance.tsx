// Author: Brijesh Dave <https://github.com/brijeshdave>
// What maintenance mode looks like: the page for those it keeps out, and the strip over
// every screen for those working inside it or about to be stopped by it.
import {
  type Maintenance,
  PERMISSIONS,
  formatDateTime,
  formatDurationMinutes,
} from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Construction } from "lucide-react";
import { useEffect, useState } from "react";

import { usePermission } from "@/components/can.js";
import { Alert } from "@/components/ui/form.js";
import { Button } from "@/components/ui/primitives.js";
import { maintenanceQuery } from "@/lib/queries.js";

/** The facts somebody kept out wants: what is going on, and until when. */
function Details({ state }: { state: Maintenance }) {
  return (
    <>
      {state.message ? <p className="whitespace-pre-wrap">{state.message}</p> : null}
      <p className="text-muted-foreground">
        {state.expectedEnd
          ? `Expected back ${formatDateTime(state.expectedEnd)}.`
          : "No end time has been given yet."}
      </p>
    </>
  );
}

/** Instead of the whole app, for anybody who may not work during it. */
export function MaintenancePage({
  state,
  onSignOut,
}: {
  state: Maintenance;
  onSignOut: () => void;
}) {
  const queryClient = useQueryClient();
  // Left when the app opens again. What was asked for meanwhile was refused.
  useEffect(() => () => void queryClient.invalidateQueries(), [queryClient]);
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <Construction className="mx-auto h-10 w-10 text-warning" aria-hidden />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Closed for maintenance</h1>
        <div className="mt-4 space-y-3 text-sm">
          <Details state={state} />
          <p className="text-muted-foreground">
            {state.startsAt ? `Closed since ${formatDateTime(state.startsAt)}. ` : ""}
            This page opens by itself when it is over.
          </p>
        </div>
        <Button variant="secondary" size="sm" className="mt-6" onClick={onSignOut}>
          Sign out
        </Button>
      </div>
    </main>
  );
}

/** Seconds left, counted here between two answers from the server. */
function useSecondsLeft(state: Maintenance | undefined, answeredAt: number): number {
  const [now, setNow] = useState(Date.now);
  const planned = state?.phase === "planned";
  useEffect(() => {
    if (!planned) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [planned]);
  const passed = Math.max(0, Math.floor((now - answeredAt) / 1000));
  return Math.max(0, (state?.startsInSeconds ?? 0) - passed);
}

const inWords = (seconds: number) =>
  seconds >= 60 ? `in ${formatDurationMinutes(Math.ceil(seconds / 60))}` : `in ${seconds} seconds`;

/** Over every screen, so nobody inside forgets that nobody else is. */
export function MaintenanceBanner() {
  const { data: state, dataUpdatedAt } = useQuery(maintenanceQuery);
  const canManage = usePermission(PERMISSIONS.MAINTENANCE_MANAGE);
  const left = useSecondsLeft(state, dataUpdatedAt);
  if (!state || state.phase === "off") return null;
  return (
    <div
      role="status"
      aria-label="Maintenance mode"
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-warning/40 bg-warning/20 px-4 py-2 text-sm"
    >
      <Construction className="h-4 w-4 shrink-0" aria-hidden />
      {state.phase === "planned" ? (
        <span>
          <strong>Maintenance starts {left > 0 ? inWords(left) : "now"}.</strong> Save your work.
        </span>
      ) : state.restoring ? (
        <span>
          <strong>The database is being restored.</strong> Nothing can be opened or saved until it
          is done.
        </span>
      ) : (
        <span>
          <strong>Maintenance mode is on.</strong> Only people allowed to work during it are in.
        </span>
      )}
      {state.message ? <span>{state.message}</span> : null}
      {state.expectedEnd ? <span>Until {formatDateTime(state.expectedEnd)}.</span> : null}
      {canManage ? (
        <Link to="/settings/maintenance" className="font-medium underline underline-offset-2">
          {state.phase === "planned" ? "Change" : "Change or end"}
        </Link>
      ) : null}
    </div>
  );
}

/** On the sign-in screens, before anybody types a password to find out. */
export function MaintenanceNotice() {
  const { data: state } = useQuery(maintenanceQuery);
  if (state?.phase !== "on") return null;
  return (
    <Alert tone="warning" className="mb-4">
      <div className="space-y-1">
        <p className="font-medium">
          {state.restoring
            ? "The database is being restored. You can sign in when it is done."
            : "Closed for maintenance. Only people allowed to work during it can go further."}
        </p>
        <Details state={state} />
      </div>
    </Alert>
  );
}
