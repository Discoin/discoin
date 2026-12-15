import { expect, test } from "@playwright/test";

import { openPage } from "./support.js";

const LOGIN_COOKIES = ["discoin_login_state", "discoin_session"];
const PAGE_NAME = "Privacy and cookies";

test("the footer link opens the Privacy and cookies page", async ({ page }) => {
  await openPage(page, "/");

  await page
    .getByRole("navigation", { name: "Site links" })
    .getByRole("link", { name: PAGE_NAME })
    .click();

  await expect(page).toHaveURL(/\/privacy$/);
  await expect(
    page.getByRole("heading", { level: 1, name: PAGE_NAME }),
  ).toBeVisible();
  await expect(page).toHaveTitle(`${PAGE_NAME} | Discoin`);
});

test("the page lists the login cookies and every storage key the site writes", async ({
  page,
}) => {
  await openPage(page, "/privacy");
  await page.getByRole("button", { name: /^Theme:/ }).click();
  const storageKeys = await page.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);
  expect(storageKeys).not.toEqual([]);

  const table = page.getByRole("table", { name: "Cookies and storage" });

  for (const name of [...LOGIN_COOKIES, ...storageKeys]) {
    await expect(table.getByText(name, { exact: true })).toBeVisible();
  }
});

test("the page credits the policy it is adapted from", async ({ page }) => {
  await openPage(page, "/privacy");

  await expect(
    page.getByRole("link", { name: "Basecamp open-source policies" }),
  ).toHaveAttribute("href", "https://github.com/basecamp/policies");
  await expect(page.getByRole("link", { name: "CC BY 4.0" })).toBeVisible();
});
