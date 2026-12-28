import { test, expect } from "@playwright/test";

test("opening the shop doesn't also ask for every page it links to", async ({ page }) => {
  const prepared: string[] = [];
  page.on("request", (request) => {
    if (request.headers()["next-router-prefetch"]) prepared.push(new URL(request.url()).pathname);
  });

  await page.goto("/products");
  await expect(page.getByRole("link", { name: "Stalls" }).first()).toBeVisible();
  // A page that is the same for everybody costs nothing to prepare, and then opens at once.
  await expect.poll(() => prepared).toContain("/login");
  await page.waitForLoadState("networkidle");
  expect(prepared.filter((path) => /^\/(products|stalls|collections)/.test(path))).toEqual([]);

  // Links still open their page without loading everything again.
  await page.evaluate(() => Object.assign(window, { stayed: true }));
  await page.getByRole("link", { name: "Stalls" }).first().click();
  await expect(page).toHaveURL(/\/stalls$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => "stayed" in window)).toBe(true);
});
