import { test, expect } from "@playwright/test";
const { api, webServerKey } = require("./fixture.cjs");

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

test("a page made on the web server counts for the visitor who opened it", async ({ request }) => {
  const left = async (visitor: string) => {
    const answer = await request.get(api + "/health", { headers: { "X-Visitor-Address": visitor, "X-Web-Server-Key": webServerKey } });

    return Number(answer.headers()["x-ratelimit-remaining"]);
  };

  for (const [path, visitor] of [["/products", "203.0.113.21"], ["/sitemap.xml", "203.0.113.22"]]) {
    const before = await left(visitor);
    // Vercel adds this header to every request.
    expect((await request.get(path, { headers: { "x-real-ip": visitor } })).ok()).toBeTruthy();
    // One of the difference is asking how much is left.
    expect(before - (await left(visitor))).toBeGreaterThan(1);
  }
});
