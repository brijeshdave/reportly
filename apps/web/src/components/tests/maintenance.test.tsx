// Author: Brijesh Dave <https://github.com/brijeshdave>
// The strip over every screen: silent when there is nothing to say, and counting down.
import type { Maintenance } from "@reportly/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { MaintenanceBanner, MaintenancePage } from "@/components/maintenance.js";
import { fetchMaintenance } from "@/services/maintenance.js";

vi.mock("@/services/maintenance.js", () => ({ fetchMaintenance: vi.fn() }));
vi.mock("@/components/can.js", () => ({ usePermission: () => false }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

const state = (over: Partial<Maintenance>): Maintenance => ({
  phase: "off",
  startsInSeconds: 0,
  startsAt: null,
  expectedEnd: null,
  message: null,
  reason: "planned",
  restoring: false,
  ...over,
});
const show = (node: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

it("says nothing while the app is open", async () => {
  vi.mocked(fetchMaintenance).mockResolvedValue(state({}));
  show(<MaintenanceBanner />);
  await waitFor(() => expect(fetchMaintenance).toHaveBeenCalled());
  expect(screen.queryByRole("status")).toBeNull();
});

it("counts down to a planned one, and says when a restore is running", async () => {
  vi.mocked(fetchMaintenance).mockResolvedValue(state({ phase: "planned", startsInSeconds: 45 }));
  const { unmount } = show(<MaintenanceBanner />);
  expect(await screen.findByText(/Maintenance starts in 4\d seconds/)).toBeTruthy();
  unmount();
  vi.mocked(fetchMaintenance).mockResolvedValue(state({ phase: "on", restoring: true }));
  show(<MaintenanceBanner />);
  expect(await screen.findByText("The database is being restored.")).toBeTruthy();
});

it("tells somebody kept out why, and that no end was given", () => {
  show(
    <MaintenancePage state={state({ phase: "on", message: "New server" })} onSignOut={vi.fn()} />,
  );
  expect(screen.getByText("New server")).toBeTruthy();
  expect(screen.getByText("No end time has been given yet.")).toBeTruthy();
});
