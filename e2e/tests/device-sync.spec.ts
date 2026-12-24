// Author: Brijesh Dave <https://github.com/brijeshdave>
// Connecting to Snipe-IT, matching a name, applying and undoing — the way a person
// does it, against a stand-in that answers like the real one.
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test } from "@playwright/test";

import { unique } from "./helpers.js";

let snipe: Server;
let address: string;
const tag = unique("RZ");
const name = `SW & Core ${tag}`;

test.beforeAll(async () => {
  const lists: Record<string, unknown[]> = {
    "/api/v1/hardware": [
      {
        id: 1,
        name: name.replace("&", "&amp;"),
        asset_tag: tag,
        serial: "S-1",
        location: { id: 1, name: "HO Surat" },
        status_label: { name: "Ready", status_type: "deployable" },
        custom_fields: {},
      },
    ],
    "/api/v1/fields": [{ id: 1, name: "Department (Asset)" }],
    "/api/v1/companies": [{ id: 1, name: "Example Ltd" }],
    "/api/v1/categories": [{ id: 1, name: "Switch" }],
  };
  snipe = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const rows = lists[url.pathname] ?? [];
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ total: rows.length, rows }));
  });
  await new Promise<void>((done) => snipe.listen(0, "127.0.0.1", done));
  address = `http://127.0.0.1:${(snipe.address() as AddressInfo).port}`;
});
test.afterAll(() => {
  snipe.close();
});

test("a device comes in from Snipe-IT, and goes again when the sync is undone", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const company = page.getByLabel("Active company");
  await company.selectOption({ index: 1 });
  const companyName = (await company.locator("option").nth(1).textContent())!.trim();

  await page.goto("/settings/features");
  // Already on when the settings cache outlives a rebuilt database, as in two runs close
  // together. What matters here is that it is on, not who switched it.
  const toggle = page.getByRole("button", {
    name: new RegExp(`Switch Snipe-IT sync (on|off) for ${companyName}`),
  });
  await expect(toggle).toBeVisible();
  if (/sync on for/.test((await toggle.getAttribute("aria-label")) ?? "")) await toggle.click();
  await expect(
    page.getByRole("button", { name: `Switch Snipe-IT sync off for ${companyName}` }),
  ).toBeVisible();

  await page.goto("/device-sync?tab=setup");
  await page.getByLabel("Snipe-IT address").fill(address);
  await page.getByLabel("API token").fill("token");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Connected to Snipe-IT.")).toBeVisible();
  await page.screenshot({ path: "test-results/device-sync-setup.png", fullPage: true });
  await page.getByText("Only update these categories").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/device-sync-update-only.png" });

  await page.getByRole("tab", { name: "Sync", exact: true }).click();
  await page.getByRole("button", { name: "Preview a sync" }).click();
  await expect(page.getByText('No site here is called "HO Surat"')).toBeVisible();
  // Read as text, not as the HTML escape it was sent as.
  await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/device-sync-preview.png", fullPage: true });

  await page.getByRole("link", { name: "Match the names" }).click();
  await page.getByRole("button", { name: "Site HO Surat means" }).click();
  await page.getByRole("option", { name: "Remote" }).click();
  await page.screenshot({ path: "test-results/device-sync-matching.png", fullPage: true });
  await page.getByRole("button", { name: "Save matches" }).click();
  await expect(page.getByText("Saved. Preview again")).toBeVisible();
  await page.getByRole("tab", { name: "Sync", exact: true }).click();
  await page.getByRole("button", { name: "Preview a sync" }).click();
  await expect(page.getByText("No site here is called")).toHaveCount(0);

  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("button", { name: "Undo this sync" })).toBeVisible();
  await page.goto("/devices");
  await expect(page.getByRole("link", { name })).toBeVisible();

  await page.goto("/device-sync");
  await page.getByRole("button", { name: "Undo this sync" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone", { exact: true })).toBeVisible();
  await page.goto("/devices");
  await expect(page.getByRole("button", { name: "Export" })).toBeVisible();
  await expect(page.getByRole("link", { name })).toHaveCount(0);
});
