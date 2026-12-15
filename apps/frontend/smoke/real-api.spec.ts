import { expect, test } from "@playwright/test";

import { expectOnDocsPage, openPage } from "../e2e/support.js";

test("the dashboard lists the seeded currencies from the API", async ({
  page,
}) => {
  const answered = page.waitForResponse(
    (response) => response.url().endsWith("/api/currencies") && response.ok(),
  );
  await openPage(page, "/");
  await answered;

  const table = page.getByRole("table", { name: "Currencies" });
  await expect(table.getByText("Oats")).toBeVisible();
  await expect(table.getByText("Tickets")).toBeVisible();
});

test("a currency page loads its quote, chart and trades from the API", async ({
  page,
}) => {
  await openPage(page, "/currency/OAT");

  await expect(page.getByRole("heading", { level: 1 })).toContainText("Oats");
  await expect(page.getByRole("region", { name: "OAT value" })).toBeVisible();
  await expect(page.getByText("No trades yet")).toBeVisible();
});

test("Resources opens the API docs page, and the API serves no Swagger UI", async ({
  page,
}) => {
  await openPage(page, "/");
  await page.getByRole("button", { name: "Resources" }).click();
  await page.getByRole("link", { name: "API Docs", exact: true }).click();

  await expectOnDocsPage(page);
  expect((await page.request.get("/api/docs")).status()).toBe(404);
  expect((await page.request.get("/api/openapi.json")).ok()).toBe(true);
});

const ENDPOINT_HEADING = /^(GET|POST|PUT|PATCH|DELETE) \//;

function withBlankPlaceholders(endpoint: string): string {
  return endpoint.replace(/\{[^}]+\}/g, "{}");
}

test("every endpoint the docs page lists is served by the API", async ({
  page,
}) => {
  const schema: { paths: Record<string, Record<string, unknown>> } = await (
    await page.request.get("/api/openapi.json")
  ).json();
  const served = Object.entries(schema.paths).flatMap(([path, operations]) =>
    Object.keys(operations).map((method) =>
      withBlankPlaceholders(`${method.toUpperCase()} ${path}`),
    ),
  );

  await openPage(page, "/docs");
  const headings = await page
    .getByRole("heading", { level: 3 })
    .allTextContents();
  const documented = headings
    .filter((heading) => ENDPOINT_HEADING.test(heading))
    .map(withBlankPlaceholders);

  expect(documented).not.toEqual([]);
  expect(served).toEqual(expect.arrayContaining(documented));
});

test("logged out visitors are offered Discord login on gated pages", async ({
  page,
}) => {
  await openPage(page, "/owner");

  await expect(
    page.getByRole("main").getByRole("link", { name: "Log in with Discord" }),
  ).toHaveAttribute("href", "/api/auth/discord/login?next=%2Fowner");
});
