// Author: Brijesh Dave <https://github.com/brijeshdave>
// An internet link the way it is really used: added, given a webhook, called by a tool
// that is not signed in, and its outage written up.
import { expect, test } from "@playwright/test";

import { unique } from "./helpers.js";

test("a link goes down and up by webhook, and its SR is recorded", async ({ page, playwright }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  const company = page.getByLabel("Active company");
  await company.selectOption({ index: 1 });
  const companyName = (await company.locator("option").nth(1).textContent())!.trim();
  await page.goto("/settings/features");
  const toggle = page.getByRole("button", {
    name: new RegExp(`Switch Internet links (on|off) for ${companyName}`),
  });
  await expect(toggle).toBeVisible();
  if (/links on for/.test((await toggle.getAttribute("aria-label")) ?? "")) await toggle.click();
  await expect(
    page.getByRole("button", { name: `Switch Internet links off for ${companyName}` }),
  ).toBeVisible();

  const name = unique("Fibre");
  await page.goto("/isp");
  await page.getByRole("link", { name: "Add a link" }).click();
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page.getByText("Who provides it?")).toBeVisible();
  await page.getByLabel(/^Name/).fill(name);
  await page.getByLabel(/^Provider/).fill("Example Telecom");
  await page.getByLabel(/^Speed in Mbps/).fill("100");
  await page.getByLabel(/^PPPoE password/).fill("not-a-real-one");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page).toHaveURL(/\/isp\/links\/[0-9a-f-]{36}/);

  await page.getByRole("button", { name: "Add a webhook" }).click();
  await page.getByLabel(/^Tool/).fill("Uptime Kuma");
  await page.getByRole("button", { name: "Create webhook" }).click();
  await expect(page.getByText("Copy the secret now.")).toBeVisible();
  const url = await page.getByLabel(/^Address, the same/).inputValue();
  const secret = await page.getByLabel("Secret", { exact: true }).inputValue();
  await page.getByText("How to set it up").click();
  await page.screenshot({ path: "test-results/isp-link.png", fullPage: true });

  // A tool has no session: a request context of its own, with no cookies.
  const tool = await playwright.request.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const say = (status: string, key = secret) =>
    tool.post(url, { headers: { "X-Webhook-Secret": key }, data: { status, message: "Ping" } });
  expect((await say("down", "wrong")).status()).toBe(401);
  expect((await say("down")).status()).toBe(200);

  await page.getByRole("link", { name: "← All links" }).click();
  const card = page.getByRole("listitem").filter({ hasText: name });
  await expect(card.getByText("Down", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/isp-links.png", fullPage: true });

  // The current group of the side menu is open, so its other pages are one click away.
  const menu = page.getByRole("navigation", { name: "Main" });
  await menu.getByRole("link", { name: "Outages" }).click();
  await expect(page).toHaveURL(/\/isp\/outages$/);
  await page.getByRole("button", { name: new RegExp(`Open the outage of ${name}`) }).click();
  const drawer = page.getByRole("dialog", { name: `Outage of ${name}` });
  await drawer.getByLabel("Service request").selectOption("raised");
  await drawer.getByLabel(/^SR number/).fill("SR-100");
  await drawer.getByLabel("Cause").selectOption("fibre-cut");
  await page.screenshot({ path: "test-results/isp-outage.png", fullPage: true });
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("SR SR-100")).toBeVisible();

  expect((await say("up")).status()).toBe(200);
  await page.reload();
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row.getByText("Fibre or cable cut")).toBeVisible();
  await expect(row.getByText("Still down")).toBeHidden();
  await page.screenshot({ path: "test-results/isp-outages.png", fullPage: true });

  await menu.getByRole("link", { name: "Uptime graphs" }).click();
  await expect(page.getByText("Why they went down")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 1500 });
  await page.waitForTimeout(1500); // the lines draw themselves in
  await page.screenshot({ path: "test-results/isp-graphs.png", fullPage: true });
  // A notification sent before outages had a page of their own still opens them.
  await page.goto("/isp?tab=outages");
  await expect(page.getByRole("heading", { name: "Internet outages" })).toBeVisible();
  await menu.getByRole("link", { name: "Internet links" }).click();
  await page.getByRole("tab", { name: "Setup" }).click();
  await expect(page.getByLabel(/^Minutes down before/)).toHaveValue("30");

  // One webhook for every link: a monitor nobody knows is matched to the link once.
  const hookName = unique("Kuma server");
  await page.getByRole("button", { name: "Add a shared webhook" }).click();
  await page.getByLabel(/^Webhook name/).fill(hookName);
  await page.getByRole("button", { name: "Create webhook" }).click();
  const sharedUrl = await page.getByLabel(/^Shared address/).inputValue();
  const sharedSecret = await page.getByLabel("Secret", { exact: true }).inputValue();
  const monitor = unique("Kuma");
  const id = Date.now();
  const sent = await tool.post(sharedUrl, {
    headers: { Authorization: `Bearer ${sharedSecret}` },
    data: { heartbeat: { status: 0, msg: "timeout" }, monitor: { id, name: monitor } },
  });
  expect(sent.status()).toBe(200);
  await page.reload();
  await page.getByLabel(`Link for ${monitor}`).selectOption({ label: name });
  await page.screenshot({ path: "test-results/isp-shared-webhook.png", fullPage: true });
  await page.getByRole("button", { name: `Match ${monitor}` }).click();
  await expect(page.getByText(monitor)).toBeHidden();
  await page.getByRole("tab", { name: "Links" }).click();
  await expect(
    page.getByRole("listitem").filter({ hasText: name }).getByText("Down", { exact: true }),
  ).toBeVisible();
  await tool.dispose();
});
