import { expect, test, type Page } from "@playwright/test";

import {
  NARROW_PHONE_VIEWPORT,
  PHONE_VIEWPORT,
  choosePickerOption,
  expectWcagComplianceInBothThemes,
  drawerApiDocs,
  drawerResources,
  failLogOutFromDrawer,
  logOutFromDrawer,
  openAdminReversalReview,
  openNavDrawer,
  openOwnerReversalReview,
  openPage,
  openSection,
  pageSidewaysOverflow,
  picker,
  sidewaysOverflow,
  startWithEveryCurrencyInactive,
  startWithFailingLogout,
  viewAsRockBotOwner,
} from "./support.js";

const PAGES = [
  { path: "/", title: "Discoin", heading: "Discoin exchange" },
  {
    path: "/transactions",
    title: "My transactions | Discoin",
    heading: "My transactions",
  },
  {
    path: "/transactions/01989c4e-2f10-7a3b-9c41-5d7e0b8a2f61",
    title: "Transaction 8a2f61 | Discoin",
    heading: "Transaction 8a2f61",
  },
  {
    path: "/transactions/01998f2a-4b70-7d19-8e36-c5a07b2d1f68",
    title: "Transaction 2d1f68 | Discoin",
    heading: "Transaction 2d1f68",
  },
  {
    path: "/transactions/019a0000-0000-7000-8000-000000000000",
    title: "Page not found | Discoin",
    heading: "404: Not Found",
  },
  { path: "/owner", title: "Bot owner | Discoin", heading: "Bot owner" },
  {
    path: "/owner/currency",
    title: "Currency config, Bot owner | Discoin",
    heading: "Bot owner",
  },
  {
    path: "/owner/transactions",
    title: "Transactions, Bot owner | Discoin",
    heading: "Bot owner",
  },
  {
    path: "/owner/blacklist",
    title: "Blacklist, Bot owner | Discoin",
    heading: "Bot owner",
  },
  { path: "/admin", title: "Admin | Discoin", heading: "Admin" },
  {
    path: "/admin/blacklist",
    title: "Blacklist, Admin | Discoin",
    heading: "Admin",
  },
  { path: "/admin/logs", title: "Logs, Admin | Discoin", heading: "Admin" },
  {
    path: "/admin/admins",
    title: "Admins, Admin | Discoin",
    heading: "Admin",
  },
  {
    path: "/currency/OAT",
    title: "Oats (OAT) | Discoin",
    heading: "Oats OAT",
  },
  {
    path: "/privacy",
    title: "Privacy and cookies | Discoin",
    heading: "Privacy and cookies",
  },
  { path: "/guide", title: "User guide | Discoin", heading: "User guide" },
  {
    path: "/developers",
    title: "Developer guide | Discoin",
    heading: "Developer guide",
  },
  { path: "/docs", title: "API docs | Discoin", heading: "API docs" },
  {
    path: "/no-such-page",
    title: "Page not found | Discoin",
    heading: "404: Not Found",
  },
];

for (const { path, title, heading } of PAGES) {
  test(`${path} has its own title and meets WCAG 2.2 AA in both themes`, async ({
    page,
  }) => {
    await openPage(page, path);
    await expect(page).toHaveTitle(title);
    await expect(
      page.getByRole("heading", { level: 1, name: heading, exact: true }),
    ).toBeVisible();

    if (path === "/") {
      await expect(page.getByText("CRN (Corn, removed)")).toBeVisible();
    }

    await expectWcagComplianceInBothThemes(page);
  });
}
test("/docs with the Python sample meets WCAG 2.2 AA in both themes", async ({
  page,
}) => {
  await openPage(page, "/docs");
  await page.getByRole("radio", { name: "Python" }).check();
  await expect(
    page.getByRole("group", { name: "Python signature check", exact: true }),
  ).toBeVisible();

  await expectWcagComplianceInBothThemes(page);
});

test("/ with no active currencies meets WCAG 2.2 AA in both themes", async ({
  page,
}) => {
  await startWithEveryCurrencyInactive(page);
  await openPage(page, "/");
  await expect(page.getByText("No currencies yet")).toBeVisible();

  await expectWcagComplianceInBothThemes(page);
});

test("/owner seen by an admin as the owner meets WCAG 2.2 AA in both themes", async ({
  page,
}) => {
  await viewAsRockBotOwner(page);

  await expectWcagComplianceInBothThemes(page);
});

test("the log with entries meets WCAG 2.2 AA in both themes", async ({
  page,
}) => {
  await viewAsRockBotOwner(page);
  await page.getByRole("button", { name: "Stop viewing" }).click();
  await openSection(page, "Logs");
  await expect(
    page.getByRole("table", { name: "Changes by admins" }),
  ).toBeVisible();

  await expectWcagComplianceInBothThemes(page);
});

test("/owner seen by an admin as the owner reflows at 320px without sideways scrolling", async ({
  page,
}) => {
  await viewAsRockBotOwner(page);
  await page.setViewportSize(NARROW_PHONE_VIEWPORT);

  expect(await pageSidewaysOverflow(page)).toBeLessThanOrEqual(0);
});

test("the first Tab reaches the skip link, which moves focus to the content", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("Tab");

  const skipLink = page.getByRole("link", { name: "Skip to content" });
  await expect(skipLink).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
});

for (const { path } of PAGES) {
  test(`${path} reflows at 320px without sideways scrolling`, async ({
    page,
  }) => {
    await page.setViewportSize(NARROW_PHONE_VIEWPORT);
    await openPage(page, path);

    expect(await pageSidewaysOverflow(page)).toBeLessThanOrEqual(0);
  });
}

test("confirming in place keeps keyboard focus in the right spot", async ({
  page,
}) => {
  await openPage(page, "/admin/admins");
  const remove = page.getByRole("button", { name: "Remove ledgerbird" });

  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Keep admin" })).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(remove).toBeFocused();
});

test("removing a row moves focus to the button above it", async ({ page }) => {
  await openPage(page, "/owner/blacklist");
  const unblock = page.getByRole("button", { name: /^Unblock/ });
  await unblock.focus();
  await page.keyboard.press("Enter");

  await expect(unblock).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Block a user" }),
  ).toBeFocused();
});

async function openBlockDialog(page: Page) {
  await page.getByRole("button", { name: "Block a user" }).click();
}

async function openSwitchConfirmation(page: Page) {
  await page
    .getByLabel("Receipt webhook URL")
    .fill("https://changed.example.com/hook");
  await choosePickerOption(page, "Bot", "Ticket bot");
}

const PICKERS = [
  { label: "Bot", path: "/owner" },
  { label: "Currency", path: "/owner/currency" },
];
for (const { label, path } of PICKERS) {
  test(`the open ${label} picker on ${path} meets WCAG 2.2 AA in both themes`, async ({
    page,
  }) => {
    await openPage(page, path);
    await picker(page, label).focus();
    await page.keyboard.press("ArrowDown");

    await expect(picker(page, label)).toHaveAttribute("aria-expanded", "true");
    await expectWcagComplianceInBothThemes(page);
  });
}

const DIALOG_STEPS = [
  {
    name: "admin edit form",
    path: "/admin",
    open: async (page: Page) => {
      await page.getByRole("button", { name: "Edit OAT" }).click();
    },
  },
  {
    name: "admin edit review",
    path: "/admin",
    open: async (page: Page) => {
      await page.getByRole("button", { name: "Edit OAT" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Weekly income median").fill("300000");
      await dialog.getByRole("button", { name: "Review changes" }).click();
    },
  },
  {
    name: "admin add form",
    path: "/admin",
    open: async (page: Page) => {
      await page.getByRole("button", { name: "Add currency" }).click();
    },
  },
  {
    name: "admin bot assignment review",
    path: "/admin",
    open: async (page: Page) => {
      await page.getByRole("button", { name: "Edit GEM" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Bot").selectOption({ label: "Harvest bot" });
      await dialog.getByLabel("Weekly income median").fill("30000");
      await dialog.getByRole("button", { name: "Review changes" }).click();
    },
  },
  {
    name: "admin add bot form",
    path: "/admin",
    open: async (page: Page) => {
      await page.getByRole("button", { name: "Add bot" }).click();
    },
  },
  {
    name: "admin edit bot form",
    path: "/admin",
    open: async (page: Page) => {
      await page.getByRole("button", { name: "Edit Harvest bot" }).click();
    },
  },
  {
    name: "admin currency removal",
    path: "/admin",
    open: async (page: Page) => {
      await page.getByRole("button", { name: "Remove OAT" }).click();
      await page.getByRole("dialog").getByText("OAT (Oats)").waitFor();
    },
  },
  {
    name: "admin bot removal",
    path: "/admin",
    open: async (page: Page) => {
      await page.getByRole("button", { name: "Remove Rock bot" }).click();
      await page.getByRole("dialog").getByText("PBL (Pebbles)").waitFor();
    },
  },
  { name: "admin block form", path: "/admin/blacklist", open: openBlockDialog },
  { name: "owner block form", path: "/owner/blacklist", open: openBlockDialog },
  {
    name: "admin reversal review",
    path: "/admin/blacklist",
    open: openAdminReversalReview,
  },
  {
    name: "owner reversal review",
    path: "/owner/blacklist",
    open: openOwnerReversalReview,
  },
  {
    name: "owner switch confirmation",
    path: "/owner",
    open: openSwitchConfirmation,
  },
];

for (const step of DIALOG_STEPS) {
  test(`the ${step.name} dialog meets WCAG 2.2 AA in both themes`, async ({
    page,
  }) => {
    await openPage(page, step.path);
    await step.open(page);
    await expect(page.getByRole("dialog")).toBeVisible();

    await expectWcagComplianceInBothThemes(page);
  });
}

for (const step of DIALOG_STEPS) {
  test(`the ${step.name} dialog fits a 320px screen`, async ({ page }) => {
    await page.setViewportSize(NARROW_PHONE_VIEWPORT);
    await openPage(page, step.path);
    await step.open(page);
    const box = await page.getByRole("dialog").boundingBox();
    if (box === null) throw new Error(`The ${step.name} dialog isn't rendered`);

    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(NARROW_PHONE_VIEWPORT.width);
  });
}

const LOGIN_STATES = ["logged in", "logged out"] as const;
type LoginState = (typeof LOGIN_STATES)[number];

async function openHomeWithDrawer(page: Page, state: LoginState) {
  await openPage(page, "/");
  if (state === "logged out") await logOutFromDrawer(page);

  return await openNavDrawer(page);
}
for (const state of LOGIN_STATES) {
  test(`the menu drawer ${state} with Resources open meets WCAG 2.2 AA in both themes`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(PHONE_VIEWPORT);
    const drawer = await openHomeWithDrawer(page, state);
    await drawerResources(drawer).click();
    await expect(drawerApiDocs(drawer)).toBeVisible();

    await expectWcagComplianceInBothThemes(page);
  });
}

test("the menu drawer with a logout error meets WCAG 2.2 AA in both themes", async ({
  page,
}) => {
  await startWithFailingLogout(page);
  await page.setViewportSize(PHONE_VIEWPORT);
  await openPage(page, "/");
  await failLogOutFromDrawer(page);

  await expectWcagComplianceInBothThemes(page);
});

test("the open Resources menu meets WCAG 2.2 AA in both themes", async ({
  page,
}) => {
  await openPage(page, "/");
  await page.getByRole("button", { name: "Resources" }).click();
  await expect(
    page.getByRole("link", { name: "API Docs", exact: true }),
  ).toBeVisible();

  await expectWcagComplianceInBothThemes(page);
});

for (const state of LOGIN_STATES) {
  test(`the open menu drawer ${state} reflows at 320px without sideways scrolling`, async ({
    page,
  }) => {
    await page.setViewportSize(NARROW_PHONE_VIEWPORT);
    const drawer = await openHomeWithDrawer(page, state);

    expect(await pageSidewaysOverflow(page)).toBeLessThanOrEqual(0);
    expect(await sidewaysOverflow(drawer)).toBeLessThanOrEqual(0);
    expect(
      await sidewaysOverflow(drawer.locator(".nav-drawer__middle")),
    ).toBeLessThanOrEqual(0);
  });
}
