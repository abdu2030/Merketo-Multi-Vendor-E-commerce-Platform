import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { PrismaClient } from "@prisma/client";
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const storage = "https://res.cloudinary.com/fixture/image/upload/";
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 };

test.beforeAll(async () => {
  const user = await db.user.create({ data: { email: `fast-${run}@example.invalid`, fullName: "Farah Fast", passwordHash: "none", role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: user.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: "Fast Pots " + run.slice(0, 8), slug: "fast-" + run, description: "Fixture stall for tests.", dispatchDays: 1,
    deliveryRates: { create: { place: "ET", priceCents: 400, minDays: 2, maxDays: 4 } } } });
  const category = await db.category.create({ data: { name: "Fast", slug: "fast-" + run } });
  for (let n = 0; n < 6; n++) await db.product.create({ data: { storeId: store.id, categoryId: category.id, title: "Fast jug " + n, slug: `fast-jug-${n}-${run}`, description: "Fixture", priceCents: 1000,
    stockQuantity: 3, status: "APPROVED", images: { create: [0, 1, 2].map((sortOrder) => ({ url: `${storage}v1/jug-${n}-${sortOrder}.jpg`, sortOrder })) } } });
});
test.afterAll(async () => {
  // Other tests open lists of the newest products, and nobody stands in for Cloudinary there.
  await db.product.updateMany({ where: { slug: { endsWith: run } }, data: { currency: "USD", status: "ARCHIVED" } });
  await db.$disconnect();
});

const product = `/products/fast-jug-0-${run}`;
const stall = "/stalls/fast-" + run;

/** Stands in for Cloudinary, and says what was asked for. */
async function keepPhotos(page: Page) {
  const asked: string[] = [];
  await page.route(storage + "**", (route) => {
    asked.push(route.request().url().slice(storage.length));
    return route.fulfill({ path: "apps/web/public/images/share.jpg" });
  });
  return asked;
}

// What Next.js and React need is about 134 kB of this. The rest is ours. Before raising a limit, find out what came along:
// often it is one large module that a page only needs later. See docs/speed.md.
const limits: Record<string, number> = { "/": 156, "/products": 155, [product]: 164, [stall]: 160, "/cart": 166, "/login": 158, "/checkout": 172 };

test("no page loads more code than it needs", async ({ request }) => {
  const sizes: Record<string, number> = {};
  for (const path of Object.keys(limits)) {
    const html = await (await request.get(path)).text();
    const files = new Set([...html.matchAll(/<script[^>]* src="([^"]+)"[^>]*>/g)].filter(([tag]) => !/nomodule/i.test(tag)).map(([, src]) => src));
    expect(files.size, path).toBeGreaterThan(5);
    const code = await Promise.all([...files].map(async (src) => (await request.get(src)).body()));
    sizes[path] = Math.round(code.reduce((sum, file) => sum + gzipSync(file, { level: 9 }).length, 0) / 1024);
  }
  console.log("Code per page, in kB:", JSON.stringify(sizes).replaceAll("-" + run, ""));
  for (const [path, limit] of Object.entries(limits)) expect.soft(sizes[path], path).toBeLessThanOrEqual(limit);
});

test("a phone gets photos made for its screen, and the first ones don't wait", async ({ browser, request }) => {
  const page = await browser.newPage(phone);
  const asked = await keepPhotos(page);

  await page.goto(product);
  const [first, second] = [0, 1].map((n) => page.locator(`main img[src$="jug-0-${n}.jpg"]`).first());
  await expect(first).toHaveAttribute("fetchpriority", "high");
  await expect(first).toHaveAttribute("loading", "eager");
  await expect(second).toHaveAttribute("loading", "lazy");
  // The photo fills a screen of 390 points, with two dots each.
  await expect.poll(() => first.evaluate((photo: HTMLImageElement) => photo.currentSrc)).toBe(storage + "pg_1/if_ar_gt_1:1/c_limit,h_800/if_else/c_limit,w_800/if_end/f_auto/q_auto/v1/jug-0-0.jpg");
  expect(asked.filter((address) => address.startsWith("v1/"))).toEqual([]);

  await page.goto(stall);
  const cards = page.getByRole("region", { name: "Products", exact: true }).locator("img");
  await expect(cards).toHaveCount(6);
  expect(await cards.evaluateAll((photos) => photos.map((photo) => photo.getAttribute("loading")))).toEqual(["eager", "eager", "eager", "eager", "lazy", "lazy"]);
  await expect.poll(() => cards.last().evaluate((photo: HTMLImageElement) => { photo.scrollIntoView(); return photo.currentSrc; })).toContain("h_480/");

  // Our own photos have their smaller files beside them.
  await page.goto("/");
  const own = page.locator('main img[src^="/images/"]');
  expect(await own.count()).toBeGreaterThan(0);
  for (const sizes of await own.evaluateAll((photos: HTMLImageElement[]) => photos.map(({ srcset }) => srcset))) {
    const files = sizes.split(", ").map((size) => size.split(" ")[0]);
    expect(files).toHaveLength(3);
    for (const file of files) expect((await request.get(file)).status(), file).toBe(200);
  }
  await page.close();
});

test("the list of countries comes after the page, and keeps the choice", async ({ page, request }) => {
  const html = await (await request.get(product, { headers: { Cookie: "deliver-to=CD" } })).text();
  expect(html.match(/<option/g)).toHaveLength(1);

  await keepPhotos(page);
  await page.context().addCookies([{ name: "deliver-to", value: "CD", url: "http://127.0.0.1:15130" }]);
  await page.goto(product);
  const countries = page.getByRole("main").getByLabel("Deliver to");
  await expect.poll(() => countries.locator("option").count()).toBeGreaterThan(200);
  await expect(countries).toHaveValue("CD");
  await expect(countries.locator("option:checked")).toHaveText("Congo (Democratic Republic)");
  await countries.selectOption("ET");
  await expect(page.getByText("$4.00 delivery from Fast Pots")).toBeVisible();
  await expect(page.getByRole("banner").getByLabel("Deliver to")).toHaveValue("ET");

  // Without the list, the page still says where it delivers to.
  let refused = 0;
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    const answer = await route.fetch();
    if (!(await answer.text()).includes("Bosnia and Herzegovina")) return route.fulfill({ response: answer });
    refused++;
    return route.abort();
  });
  await page.goto(product);
  // The page asks once more by itself.
  await expect.poll(() => refused).toBeGreaterThan(1);
  await page.waitForTimeout(300);
  await expect(page.getByRole("banner").getByLabel("Deliver to").locator("option")).toHaveText(["Ethiopia"]);
  await expect(countries.locator("option")).toHaveText(["Ethiopia"]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("nothing jumps while the cart and the checkout load", async ({ browser }) => {
  const page = await browser.newPage(phone);
  await page.addInitScript(() => {
    Object.assign(window, { moved: 0 });
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => ((window as never as { moved: number }).moved += (entry as never as { value: number }).value))).observe({ type: "layout-shift", buffered: true });
  });
  // The answers wait until the page has been seen without them.
  let answer = () => {};
  let seen = Promise.resolve();
  await page.route("**/api/**", async (route) => {
    await seen;
    await route.continue();
  });
  for (const [path, waiting, ready] of [["/cart", "Loading your cart...", "Your cart is empty"], ["/saved", "Loading your list...", "Nothing saved yet"], ["/checkout", "Loading your checkout...", "Your cart is empty"]]) {
    seen = new Promise((resolve) => (answer = resolve));
    await page.goto(path);
    await expect(page.getByText(waiting)).toBeVisible();
    // The title is there before the answer.
    if (path === "/checkout") await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible();
    answer();
    await expect(page.getByRole("heading", { name: ready })).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as never as { moved: number }).moved), path).toBeLessThan(0.05);
  }
  await page.close();
});

test("when a page breaks, it says so in the shop's own frame, and trying again works", async ({ page }) => {
  await keepPhotos(page);
  const slug = `fast-jug-5-${run}`;
  // No currency is called this, so the page can't write the price.
  await db.product.update({ where: { slug }, data: { currency: "x" } });
  try {
    await page.goto("/products/" + slug);
    await expect(page.getByRole("heading", { level: 1, name: "We couldn’t load this page" })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("link", { name: "Cart", exact: true })).toBeVisible();

    // The message matters more than the header, so it is there without it too.
    await page.route("**/_next/static/chunks/*.js", async (route) => {
      const answer = await route.fetch();
      return (await answer.text()).includes("Prices in US dollars") ? route.abort() : route.fulfill({ response: answer });
    });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "We couldn’t load this page" })).toBeVisible();
    await expect(page.getByRole("banner")).toHaveCount(0);
    await page.unrouteAll({ behavior: "wait" });
    await keepPhotos(page);
  } finally {
    await db.product.update({ where: { slug }, data: { currency: "USD" } });
  }
  // It says that it is busy, because an answer can take a while.
  await page.route(`**/products/${slug}*`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Trying again..." })).toBeDisabled();
  await expect(page.getByRole("heading", { level: 1, name: "Fast jug 5" })).toBeVisible();
});
