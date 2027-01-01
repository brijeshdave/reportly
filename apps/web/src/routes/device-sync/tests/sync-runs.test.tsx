// Author: Brijesh Dave <https://github.com/brijeshdave>
// Sync now: who sees it, and that it waits for a sync already running.
import type { DeviceSyncConfig } from "@reportly/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { SyncRuns } from "@/routes/device-sync/sync-runs.js";
import { syncNow } from "@/services/device-sync.js";

const may = vi.hoisted(() => ({ run: true }));
vi.mock("@/services/device-sync.js", () => ({
  applySync: vi.fn(),
  fetchSyncRun: vi.fn(),
  fetchSyncRuns: vi.fn().mockResolvedValue([]),
  previewSync: vi.fn(),
  restoreSync: vi.fn(),
  syncNow: vi.fn(),
}));
vi.mock("@/components/can.js", () => ({ usePermission: () => may.run }));
vi.mock("@tanstack/react-router", () => ({ Link: () => null }));

const config = {
  tokenSet: true,
  dailyHour: null,
  everyHours: 4,
  running: false,
  paused: false,
  lastCheckedAt: null,
  nextRunAt: null,
  lastError: null,
} as unknown as DeviceSyncConfig;

const show = (over: Partial<DeviceSyncConfig> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SyncRuns config={{ ...config, ...over }} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  may.run = true;
  vi.mocked(syncNow).mockReset().mockResolvedValue(config);
});

it("asks first, then starts one", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Sync now" }));
  expect(syncNow).not.toHaveBeenCalled();
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Sync now" }));
  await waitFor(() => expect(syncNow).toHaveBeenCalledOnce());
});

it("cannot start another while one is running", async () => {
  show({ running: true });
  expect(await screen.findByText(/A sync is running/)).toBeTruthy();
  for (const name of ["Sync now", "Preview a sync"]) {
    expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
  }
});

it("shows the schedule, but no button, to somebody who may only look", async () => {
  may.run = false;
  show();
  expect(await screen.findByText(/every 4 hours/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Sync now" })).toBeNull();
});
