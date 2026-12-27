import { test, expect, Locator, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const word = "quillon" + run.slice(0, 6).replace(/\d/g, "x").replace(/-/g, "x");
const stall = "Everyone Pots " + run.slice(0, 8);
const photo = "http://127.0.0.1:15130/images/catalog-collection.webp";

test.beforeAll(async () => {
  const maker = await db.user.create({ data: { email: `everyone-seller-${run}@example.invalid`, fullName: "Ellen Everyone", passwordHash: "-", role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: maker.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: stall, slug: "everyone-" + run, description: "Fixture stall for tests.", dispatchDays: 1,
    deliveryRates: { create: { place: "ET", priceCents: 400, minDays: 2, maxDays: 4 } } } });
  const category = await db.category.create({ data: { name: "Everyone", slug: "everyone-" + run } });
  const product = (name: string, more: object) => db.product.create({ data: { storeId: store.id, categoryId: category.id, title: `${word} ${name}`, slug: `${name}-${run}`,
    description: "Fixture", priceCents: 1000, stockQuantity: 3, status: "APPROVED", images: { create: { url: photo } }, ...more } });
  await product("jug", { optionNames: ["Colour"], variants: { create: ["Blue", "White"].map((value, sortOrder) => ({ optionValues: [value], sortOrder, stockQuantity: 5 })) } });
  await product("cup", {});
  await product("bowl", {});
});
test.afterAll(() => db.$disconnect());

/** Where the keyboard is now has to be somewhere, and nothing may cover all of it. */
async function expectToSeeTheKeyboard(page: Page) {
  const at = await page.evaluate(() => {
    const element = document.activeElement!;
    const { left, right, top, bottom } = (element.closest("label") ?? element).getBoundingClientRect();
    const [middleX, middleY] = [(left + right) / 2, (top + bottom) / 2];
    const isSeen = [[middleX, middleY], [middleX, top + 3], [middleX, bottom - 3], [left + 3, middleY], [right - 3, middleY]].some(([x, y]) => {
      const found = document.elementFromPoint(x, y);
      return found && (element.contains(found) || found.contains(element) && !["BODY", "HTML"].includes(found.tagName) || element.closest("label")?.contains(found));
    });
    return { isSeen, name: element === document.body ? "nowhere" : element.outerHTML.slice(0, 160) };
  });
  expect(at, "the keyboard is on " + at.name).toEqual({ isSeen: true, name: expect.not.stringMatching(/^nowhere$/) });
}

async function goTo(page: Page, place: Locator, key: "Tab" | "Shift+Tab" = "Tab") {
  for (let presses = 0; presses < 80; presses++) {
    await page.keyboard.press(key);
    await expectToSeeTheKeyboard(page);
    if (await place.evaluate((element) => element === document.activeElement, undefined, { timeout: 3000 })) return;
  }
  throw new Error(`The ${key} key never came to ${place}.`);
}

test("taking things out of the cart leaves the keyboard on what comes next", async ({ page }) => {
  for (const slug of ["cup", "bowl", "jug"]) {
    await page.goto(`/products/${slug}-${run}`);
    if (slug === "jug") await page.getByText("Blue", { exact: true }).click();
    await page.getByRole("button", { name: /^Add to cart/ }).click();
    await expect(page.getByText("It’s in your cart.")).toBeVisible();
  }
  await page.goto("/cart");
  const names = page.locator("article a:not([aria-hidden])");
  await expect(names).toHaveCount(3);
  const list = await names.allTextContents();
  const remove = (name: string) => page.getByRole("button", { name: "Remove " + name });

  await goTo(page, remove(list[1]));
  await page.keyboard.press("Enter");
  await expect(names).toHaveText([list[0], list[2]]);
  await expect(names.nth(1)).toBeFocused();
  await expect(names.nth(1)).toHaveJSProperty("tabIndex", 0);
  await expect(page.getByRole("status").filter({ hasText: list[1] })).toContainText("is out of your cart.");
  // The last one goes, so the keyboard goes back to the one before it.
  await goTo(page, remove(list[2]));
  await page.keyboard.press("Enter");
  await expect(names).toHaveText([list[0]]);
  await expect(names).toBeFocused();

  // Someone who goes elsewhere while it takes a while stays there.
  await page.goto(`/products/bowl-${run}`);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await page.getByRole("link", { name: "Go to your cart" }).click();
  await expect(names).toHaveCount(2);
  await page.route(api + "/cart/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await remove(word + " bowl").click();
  const search = page.getByRole("combobox", { name: "Search products" });
  await search.click();
  await expect(names).toHaveCount(1);
  await expect(search).toBeFocused();

  await remove(await names.innerText()).click();
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeFocused();
});

test("the arrow keys can pass every way to sort before one is used", async ({ page }) => {
  await page.goto("/products?q=" + word);
  const sort = page.getByRole("combobox", { name: "Sort by" });
  await sort.focus();
  for (const value of ["newest", "rating_desc", "price_asc", "price_desc"]) {
    await page.keyboard.press("ArrowDown");
    await expect(sort).toHaveValue(value);
  }
  await expect(sort).toBeFocused();
  await expect(page).not.toHaveURL(/sort=/);
  await goTo(page, page.getByRole("button", { name: "Sort", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/sort=price_desc/);
  await expect(page.getByRole("button", { name: "Sort", exact: true })).toHaveCount(0);

  // With a mouse or a finger, choosing is enough.
  await sort.selectOption("price_asc");
  await expect(page).toHaveURL(/sort=price_asc/);
});
