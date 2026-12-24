import { test, expect } from "@playwright/test";

test("the browser asks once whether it may use the API, not before every request", async ({ page }) => {
  const asked: string[] = [];
  const network = await page.context().newCDPSession(page);
  await network.send("Network.enable");
  network.on("Network.requestWillBeSent", ({ request }) => request.method === "OPTIONS" && asked.push(new URL(request.url).pathname));

  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  await expect.poll(() => asked).toContain("/api/auth/refresh");
  asked.length = 0;
  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);
});
