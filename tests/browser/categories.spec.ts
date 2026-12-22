import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
// Pages wait for a web font. Skip it, so a slow connection cannot slow this test down.
test.use({ launchOptions: { args: ["--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND"] } });
test.afterAll(() => db.$disconnect());

test("a main category shows the products filed beneath it", async ({ page, request }) => {
  const user = await db.user.create({ data: { email: "maker-" + run + "@example.invalid", fullName: "Maker", passwordHash: "unused", role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: user.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: "Category store", slug: run, description: "Fixture", status: "APPROVED" } });
  let price = 1000;
  async function category(name: string, parentId?: string, isActive = true) {
    const { id } = await db.category.create({ data: { name, slug: name.toLowerCase() + "-" + run, parentId, isActive } });
    await db.product.create({ data: { storeId: store.id, categoryId: id, title: name + " product", slug: name.toLowerCase() + "-product-" + run,
      description: "Fixture", priceCents: (price += 100), stockQuantity: 4, status: "APPROVED" } });
    return id;
  }
  const fashion = await category("Fashion");
  const shoes = await category("Shoes", fashion);
  await category("Sneakers", shoes);
  const retired = await category("Retired", fashion, false);
  await category("Forgotten", retired);
  await category("Garden");

  const list = async (query: string) => {
    const { data } = await (await request.get(api + "/products?sort=price_asc&" + query)).json();
    return { titles: data.items.map((item: { title: string }) => item.title), total: data.meta.total, pages: data.meta.totalPages };
  };
  expect(await list("categorySlug=fashion-" + run)).toEqual({ titles: ["Fashion product", "Shoes product", "Sneakers product"], total: 3, pages: 1 });
  expect(await list("categoryId=" + fashion + "&limit=2&page=2")).toEqual({ titles: ["Sneakers product"], total: 3, pages: 2 });
  expect((await list("categorySlug=shoes-" + run)).titles).toEqual(["Shoes product", "Sneakers product"]);
  expect((await list("categorySlug=fashion-" + run + "&q=sneakers")).titles).toEqual(["Sneakers product"]);
  expect((await list("categorySlug=retired-" + run)).total).toBe(0);

  await page.goto("/products?categorySlug=fashion-" + run);
  await expect(page.getByText("Sneakers product").first()).toBeVisible();
  await expect(page.getByText("Garden product")).toHaveCount(0);
  await expect(page.getByText("Forgotten product")).toHaveCount(0);
});
