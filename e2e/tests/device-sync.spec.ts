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
    "/api/v1/categories": [
      { id: 1, name: "Switch", category_type: "asset", assets_count: 1 },
      { id: 2, name: "Laser printers", category_type: "asset", assets_count: 42 },
      { id: 3, name: "Label printers", category_type: "asset", assets_count: 9 },
      { id: 4, name: "Laptops", category_type: "asset", assets_count: 310 },
      { id: 5, name: "Office licences", category_type: "license", assets_count: 0 },
    ],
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

  // Every printer category at once, by searching for them, and one left out.
  await page.getByRole("tab", { name: "Categories" }).click();
  await expect(page.getByText("Laptops", { exact: true })).toBeVisible();
  await expect(page.getByText("Office licences")).toHaveCount(0);
  await page.getByLabel("Find a category").fill("printers");
  await page.getByRole("button", { name: "Set all shown to Only update" }).click();
  await page.getByLabel("Find a category").fill("");
  await page
    .getByRole("group", { name: "What to do with Laptops" })
    .getByRole("button", { name: "Leave out" })
    .click();
  await expect(page.getByText("3 changed, not saved yet.")).toBeVisible();
  await page.screenshot({ path: "test-results/device-sync-categories.png", fullPage: true });
  await page.getByRole("button", { name: "Save categories" }).click();
  await expect(page.getByText(/^Saved\. Preview a sync/)).toBeVisible();

  // The Setup tab was open all along. Saving it must not put the old choices back.
  await page.getByRole("tab", { name: "Setup" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Connected to Snipe-IT.")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.goto("/device-sync?tab=categories");
  const chosen = (name: string) =>
    page.getByRole("group", { name: `What to do with ${name}` }).locator('[aria-pressed="true"]');
  await expect(chosen("Laser printers")).toHaveText("Only update");
  await expect(chosen("Laptops")).toHaveText("Leave out");
  await expect(chosen("Switch")).toHaveText("Sync");
  // The stand-in's one asset has no category, so everything has to be in for it to arrive.
  await page.getByRole("button", { name: "Set all shown to Sync" }).click();
  await page.getByRole("button", { name: "Save categories" }).click();
  await expect(page.getByText(/^Saved\. Preview a sync/)).toBeVisible();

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

  // In the background, and with nothing new to list, since nothing has changed over there.
  await page.goto("/device-sync");
  await page.getByRole("button", { name: "Sync now" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/Syncs only by hand\. Last synced/)).toBeVisible();

  await page.goto("/device-sync?tab=setup");
  await page.getByLabel("Sync automatically").selectOption("Every 4 hours");
  await page.screenshot({ path: "test-results/device-sync-interval.png", fullPage: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("tab", { name: "Sync", exact: true }).click();
  await expect(page.getByText(/Syncs by itself every 4 hours/)).toBeVisible();
  await page.screenshot({ path: "test-results/device-sync-now.png", fullPage: true });

  await page.getByRole("button", { name: "Undo this sync" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone", { exact: true })).toBeVisible();
  await expect(page.getByText(/Automatic syncs are paused/)).toBeVisible();
  await page.goto("/devices");
  await expect(page.getByRole("button", { name: "Export" })).toBeVisible();
  await expect(page.getByRole("link", { name })).toHaveCount(0);
});
