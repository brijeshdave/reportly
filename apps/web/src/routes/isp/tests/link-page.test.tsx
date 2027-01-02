// Author: Brijesh Dave <https://github.com/brijeshdave>
// Saving a link must not wipe a password nobody could see, and one shown can be hidden.
import type { IspLink } from "@reportly/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { IspLinkPage } from "@/routes/isp/link-page.js";
import { fetchCredentials, fetchLinks, updateLink } from "@/services/isp.js";

vi.mock("@/services/isp.js", () => ({
  fetchLinks: vi.fn(),
  fetchEvents: vi.fn().mockResolvedValue([]),
  fetchCredentials: vi.fn(),
  updateLink: vi.fn(),
  createLink: vi.fn(),
  fetchSharedWebhookNames: vi.fn().mockResolvedValue([]),
  createWebhook: vi.fn(),
  revokeWebhook: vi.fn(),
  updateWebhook: vi.fn(),
  replaceSecret: vi.fn(),
  webhookUrl: (path: string) => path,
}));
vi.mock("@/services/locations.js", () => ({ fetchLocations: vi.fn().mockResolvedValue([]) }));
vi.mock("@/components/can.js", () => ({ usePermission: () => true }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/isp">{children}</a>,
  useNavigate: () => vi.fn(),
}));

const link = {
  id: "a",
  name: "HO Fibre",
  provider: "Airtel",
  locationId: null,
  status: "active",
  priority: null,
  bandwidthMbps: 100,
  details: { lanIp: "10.0.0.2" },
  hasCredentials: true,
  state: "up",
  webhooks: [],
  lastSignalAt: null,
} as unknown as IspLink;

beforeEach(() => {
  vi.mocked(fetchLinks).mockResolvedValue([link]);
  vi.mocked(updateLink).mockReset().mockResolvedValue(link);
  vi.mocked(fetchCredentials).mockResolvedValue({
    pppoeUser: "ho",
    pppoePassword: "hidden-one",
    notes: null,
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <IspLinkPage linkId="a" />
    </QueryClientProvider>,
  );
});

it("sends only the login details that were typed", async () => {
  fireEvent.change(await screen.findByLabelText(/^PPPoE user/), { target: { value: "new" } });
  fireEvent.click(screen.getByRole("button", { name: "Save link" }));
  await waitFor(() => expect(updateLink).toHaveBeenCalled());
  expect(vi.mocked(updateLink).mock.calls[0]![1]).toMatchObject({
    bandwidthMbps: 100,
    details: { lanIp: "10.0.0.2" },
    credentials: { pppoeUser: "new" },
  });
  expect(vi.mocked(updateLink).mock.calls[0]![1].credentials).toEqual({ pppoeUser: "new" });
});

it("shows a stored password only when asked, and hides it again", async () => {
  const show = await screen.findByRole("button", { name: "Show" });
  expect(screen.queryByText("hidden-one")).toBeNull();
  fireEvent.click(show);
  expect(await screen.findByText("hidden-one")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide" }));
  expect(screen.queryByText("hidden-one")).toBeNull();
});
