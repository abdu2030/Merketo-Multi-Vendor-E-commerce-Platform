import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const email = (who: string) => who + "-more-" + run + "@example.invalid";
const stall = "Shelf " + run.slice(0, 8);
const at = (title: string) => "/products/" + title.toLowerCase().replace(/ /g, "-") + "-" + run;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const [cups, rugs] = await Promise.all(["Cups", "Rugs"].map((name) => db.category.create({ data: { name: name + " " + run.slice(0, 8), slug: name.toLowerCase() + "-" + run } })));
  const seller = await db.user.create({ data: { email: email("seller"), fullName: "Seller", passwordHash, role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: seller.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: stall, slug: "shelf-" + run, description: "Fixture stall.", status: "APPROVED" } });
  // From the oldest to the latest.
  for (const [title, category, stockQuantity] of [["First Cup", cups, 5], ["Second Cup", cups, 5], ["Gone Cup", cups, 0], ["Red Rug", rugs, 5], ["Blue Rug", rugs, 5], ["Green Rug", rugs, 5]] as const) {
    await db.product.create({ data: { storeId: store.id, categoryId: category.id, title, slug: at(title).split("/").pop()!, description: "Made slowly.", priceCents: 2800, stockQuantity, status: "APPROVED",
      images: { create: { url: "http://127.0.0.1:15130/images/catalog-collection.webp", altText: title } } } });
  }
  await db.user.create({ data: { email: email("shopper"), fullName: "Shopper", passwordHash } });
});
test.afterAll(() => db.$disconnect());

const titles = (page: Page, heading: string) => page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: heading }) }).getByRole("heading", { level: 3 });
const recent = (page: Page) => titles(page, "Recently viewed");
async function look(page: Page, title: string) {
  await page.goto(at(title));
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  // The page has remembered it.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("velabro.viewed") ?? "[]")[0])).toBe((await db.product.findFirstOrThrow({ where: { title, store: { name: stall } } })).id);
}

test("a product shows what else its stall has in stock, the same kind first", async ({ page }) => {
  await look(page, "First Cup");
  await expect(titles(page, "More from " + stall)).toHaveText(["Second Cup", "Green Rug", "Blue Rug", "Red Rug"]);
  await look(page, "Red Rug");
  await expect(titles(page, "More from " + stall)).toHaveText(["Green Rug", "Blue Rug", "Second Cup", "First Cup"]);
});

test("a visitor finds what they looked at, the latest first, and can clear it", async ({ page }) => {
  await look(page, "First Cup");
  await expect(recent(page)).toHaveCount(0);
  for (const title of ["Gone Cup", "Red Rug", "Blue Rug", "Green Rug"]) await look(page, title);
  await expect(recent(page)).toHaveText(["Blue Rug", "Red Rug", "Gone Cup", "First Cup"]);

  // Looking again moves it to the front, and one that is no longer on sale makes room for another.
  await look(page, "Second Cup");
  await expect(recent(page)).toHaveText(["Green Rug", "Blue Rug", "Red Rug", "Gone Cup"]);
  await db.product.update({ where: { slug: at("Blue Rug").split("/").pop() }, data: { status: "ARCHIVED" } });
  await look(page, "Red Rug");
  await expect(recent(page)).toHaveText(["Second Cup", "Green Rug", "Gone Cup", "First Cup"]);
  await db.product.update({ where: { slug: at("Blue Rug").split("/").pop() }, data: { status: "APPROVED" } });

  // A link inside the shop remembers too, without loading the whole page again.
  await recent(page).filter({ hasText: "First Cup" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "First Cup" })).toBeVisible();
  await expect(recent(page).first()).toHaveText("Red Rug");

  await page.getByRole("button", { name: "Clear what you viewed" }).press("Enter");
  await expect(page.getByText("We’ve forgotten what you looked at.")).toBeVisible();
  await expect(recent(page)).toHaveCount(0);
  await look(page, "Green Rug");
  await page.waitForLoadState("networkidle");
  await expect(recent(page)).toHaveCount(0);
});

test("the page is complete when the list can't be loaded or is damaged", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  await look(page, "First Cup");
  await page.route(api + "/products?ids=**", (route) => route.abort());
  await look(page, "Red Rug");
  await expect(page.getByRole("button", { name: "Sold out" }).or(page.getByRole("link", { name: /^Sign in to buy/ }))).toBeVisible();
  await expect(recent(page)).toHaveCount(0);
  await page.unroute(api + "/products?ids=**");
  await page.evaluate(() => localStorage.setItem("velabro.viewed", '{"not":"a list"}'));
  await look(page, "First Cup");
  await expect(recent(page)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("signing out takes the list with it", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email("shopper"));
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await look(page, "First Cup");
  await look(page, "Red Rug");
  await expect(recent(page)).toHaveText(["First Cup"]);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Welcome back" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("velabro.viewed"))).toBeNull();
});
