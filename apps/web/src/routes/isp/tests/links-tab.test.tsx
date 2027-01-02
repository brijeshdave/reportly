// Author: Brijesh Dave <https://github.com/brijeshdave>
// Finding one link among many, by anything written on it.
import type { IspLink } from "@reportly/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { LinksTab } from "@/routes/isp/links-tab.js";

const link = (over: object) =>
  ({
    provider: "Airtel",
    status: "active",
    priority: "primary",
    state: "up",
    webhooks: [],
    details: {},
    ...over,
  }) as unknown as IspLink;

vi.mock("@/services/isp.js", () => ({
  fetchLinks: () =>
    Promise.resolve([
      link({ id: "a", name: "HO Fibre", circuitId: "CKT-9", details: { lanIp: "10.0.0.2" } }),
      link({ id: "b", name: "Plant radio", provider: "Example", state: "down" }),
      link({ id: "c", name: "Old line", status: "discontinued" }),
    ]),
}));
vi.mock("@/components/can.js", () => ({ usePermission: () => true }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/isp">{children}</a>,
}));

const shown = () =>
  screen.queryAllByRole("listitem").map((li) => li.querySelector("a")!.textContent);

it("searches the circuit ID and addresses, and narrows by state and use", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LinksTab />
    </QueryClientProvider>,
  );
  await screen.findByText("HO Fibre");
  expect(shown()).toEqual(["Plant radio", "HO Fibre"]);
  const search = screen.getByLabelText("Search links");
  fireEvent.change(search, { target: { value: "airtel ckt-9 10.0" } });
  expect(shown()).toEqual(["HO Fibre"]);
  fireEvent.change(screen.getByLabelText("Up or down"), { target: { value: "down" } });
  expect(screen.getByText("No link matches")).toBeTruthy();
  fireEvent.click(screen.getByText("Clear filters"));
  fireEvent.change(screen.getByLabelText("In use"), { target: { value: "" } });
  expect(shown()).toContain("Old line");
});
