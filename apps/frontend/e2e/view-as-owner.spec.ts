import { expect, test } from "@playwright/test";

import { openPage, openSection, viewAsRockBotOwner } from "./support.js";

const BANNER = "Viewing as a bot owner";

test("an admin sees the Bot owner page of another owner and comes back", async ({
  page,
}) => {
  await viewAsRockBotOwner(page);
  const banner = page.getByRole("region", { name: BANNER });
  const nav = page.getByRole("navigation", { name: "Main" });

  await expect(page.locator(".owner-bot-name")).toHaveText("Rock bot");
  await expect(banner).toContainText("305918264730192845");
  await expect(nav.getByRole("link", { name: "Admin" })).toHaveCount(0);

  await banner.getByRole("button", { name: "Stop viewing" }).click();

  await expect(page).toHaveURL(/\/admin$/);
  await expect(banner).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Admin" })).toBeVisible();
});

test("a change made while viewing works and shows in the log", async ({
  page,
}) => {
  await viewAsRockBotOwner(page);
  await page.getByRole("button", { name: "Pause exchanges" }).click();
  await expect(page.getByText("Exchanges are paused.")).toBeVisible();

  await page.getByRole("button", { name: "Stop viewing" }).click();
  await openSection(page, "Logs");

  const change = page
    .getByRole("table", { name: "Changes by admins" })
    .getByRole("row", { name: /Paused exchanges/ });
  await expect(change).toContainText("coinkeeper");
  await expect(change).toContainText("Rock bot");
  await expect(change).toContainText("305918264730192845");
});

test("an admin's own bots have no owner view", async ({ page }) => {
  await openPage(page, "/admin");

  await expect(
    page.getByRole("button", { name: "View as owner of Harvest bot" }),
  ).toHaveCount(0);
});
