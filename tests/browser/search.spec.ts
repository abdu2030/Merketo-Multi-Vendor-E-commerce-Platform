import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
// A word no other product has. Without vowels, it can't happen to hold the name of a stall or category below.
const word = [...run.replace(/-/g, "").slice(0, 10)].map((digit) => "bcdfghjklmnpqrst"[parseInt(digit, 16)]).join("");
const misspelt = word.slice(0, 4) + word.slice(5);
const category = "search-" + run;
const list = "/products?categorySlug=" + category;

test.beforeAll(async () => {
  const { id: categoryId } = await db.category.create({ data: { name: "Finds " + word, slug: category } });

  async function openStall(name: string) {
    const user = await db.user.create({ data: { email: name.toLowerCase() + "-" + run + "@example.invalid", fullName: name, passwordHash: "unused", role: "SELLER" } });
    const profile = await db.sellerProfile.create({ data: { userId: user.id, status: "APPROVED" } });
    return db.store.create({ data: { sellerProfileId: profile.id, name: name + " " + word, slug: name.toLowerCase() + "-" + run, description: "Fixture", status: "APPROVED" } });
  }
  async function list(storeId: string, title: string, priceCents: number, optionNames: string[], options: Array<[string[], number]>, description = "Fixture") {
    await db.product.create({ data: { storeId, categoryId, title, slug: title.toLowerCase().replace(/ /g, "-") + "-" + run, description, priceCents, status: "APPROVED", optionNames,
      stockQuantity: options.reduce((sum, [, stock]) => sum + stock, 0),
      variants: { create: options.filter(([values]) => values.length).map(([optionValues, stockQuantity], sortOrder) => ({ name: optionValues.join(" "), value: optionValues.join(" "), optionValues, stockQuantity, sortOrder })) } } });
  }
  const [ada, bea] = [await openStall("Ada"), await openStall("Bea")];
  await list(ada.id, "Linen Shirt", 4000, ["Colour", "Size"], [[["Blue", "M"], 0], [["Blue", "S"], 3], [["Red", "M"], 2]]);
  await list(bea.id, "Wool Jumper", 9000, ["Size", "Color"], [[["M", "blue"], 5], [["L", "Green"], 1]]);
  await list(bea.id, "Oak Tray", 2000, [], [[[], 4]], "Goes with a linen shirt");
});
test.afterAll(() => db.$disconnect());

const titles = (page: Page) => page.getByRole("region", { name: "Products", exact: true }).getByRole("heading", { level: 3 });
const show = (page: Page) => page.getByRole("button", { name: "Show products" }).click();

test("the shop answers searches with spelling mistakes, best matches first", async ({ request }) => {
  const find = async (query: string) => (await (await request.get(api + "/products?categorySlug=" + category + "&" + query)).json()).data;

  const best = await find("q=linen+shirts&sort=relevance");
  expect(best.items.map(({ title }: { title: string }) => title)).toEqual(["Linen Shirt", "Oak Tray"]);
  expect(best.meta.correctedSearch).toBeNull();
  expect((await find("q=" + misspelt)).meta).toMatchObject({ correctedSearch: word, total: 3 });
  // The words are in different places: the stall's name and the title.
  expect((await find("q=bea+jumper")).meta.total).toBe(1);
  expect((await find("q=%25")).meta.total).toBe(0);
  expect((await find("colours=Purple")).meta.total).toBe(0);
  expect((await find("colours=" + encodeURIComponent("'); DROP TABLE products; --"))).meta.total).toBe(0);
  expect((await find("colours=Blue&" + "colours=a&".repeat(39))).meta.total).toBe(2);
  expect((await request.get(api + "/products?" + "colours=a&".repeat(41))).status()).toBe(400);
  expect((await request.get(api + "/search/suggestions")).status()).toBe(400);
});

test("a product shows the photo of the colour someone is looking for", async ({ page }) => {
  const shirt = await db.product.findUniqueOrThrow({ where: { slug: "linen-shirt-" + run }, include: { variants: true } });
  const [first, blue] = [await addPhoto("first", 0), await addPhoto("blue", 1)];
  async function addPhoto(name: string, sortOrder: number) {
    return db.productImage.create({ data: { productId: shirt.id, url: "/favicon.svg?" + name, altText: name + " shirt", sortOrder } });
  }
  await db.productVariant.updateMany({ where: { productId: shirt.id, optionValues: { has: "Blue" } }, data: { imageId: blue.id } });

  await page.goto(list);
  await expect(page.getByAltText(first.altText!)).toBeVisible();
  await page.goto(list + "&colour=blue");
  await expect(page.getByAltText(blue.altText!)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Blue" })).toBeChecked();
});

test("a shopper is told about another spelling", async ({ page }) => {
  await page.goto("/products?q=" + misspelt);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Results for “" + word + "”");
  await expect(page.getByText("Nothing matches “" + misspelt + "”")).toBeVisible();
  await expect(page.getByLabel("Sort by")).toHaveValue("relevance");
  await expect(titles(page)).toHaveCount(3);
});

test("suggestions appear while typing, for the mouse and the keyboard", async ({ page }) => {
  await page.goto("/");
  const box = page.getByRole("combobox", { name: "Search products" });
  // The sort menu on the products page has options too.
  const options = page.getByRole("listbox", { name: "Suggestions", includeHidden: true }).getByRole("option");

  await box.fill(word.slice(0, 8));
  await expect(options).toHaveCount(6);
  await expect(options.filter({ hasText: "Ada" })).toContainText("Stall");
  await expect(options.filter({ hasText: "Finds" })).toContainText("Category");

  await box.press("ArrowUp");
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await expect(box).toHaveAttribute("aria-activedescendant", (await options.last().getAttribute("id"))!);
  await box.press("Escape");
  await expect(options).toHaveCount(0);
  await expect(box).toHaveValue(word.slice(0, 8));

  // Closing isn't for good, and a mistake in the word still finds the stall.
  await box.fill("bea " + misspelt);
  await expect(page.getByText("Showing “bea " + word + "”")).toBeVisible();
  await options.filter({ hasText: "Bea" }).filter({ hasText: "Stall" }).click();
  await expect(page).toHaveURL(new RegExp("/stalls/bea-" + run));
  await expect(options).toHaveCount(0);

  await box.fill("ada " + word);
  await expect(options.first()).toContainText("Linen Shirt");
  await box.press("ArrowDown");
  await box.press("Enter");
  await expect(page).toHaveURL(new RegExp("/products/linen-shirt-" + run));

  await box.fill(word);
  await box.press("Enter");
  await expect(page).toHaveURL(new RegExp("/products\\?q=" + word));
});

test("filters narrow the list, stay in the address and survive the back button", async ({ page }) => {
  await page.goto(list);
  await expect(titles(page)).toHaveCount(3);
  await expect(page.getByRole("group", { name: "Colour" }).getByRole("checkbox")).toHaveCount(3);
  await expect(page.getByRole("group", { name: "Size" }).locator("label")).toHaveText(["S", "M", "L"]);

  await page.getByRole("checkbox", { name: "Blue" }).check();
  await show(page);
  await expect(page).toHaveURL(/colour=[Bb]lue/);
  await expect(titles(page)).toHaveCount(2);

  // Ada's blue shirt has run out in M, so only the jumper is left.
  await page.getByRole("group", { name: "Size" }).getByText("M", { exact: true }).click();
  await show(page);
  await expect(titles(page)).toHaveCount(2);
  await page.getByRole("checkbox", { name: "In stock" }).check();
  await show(page);
  await expect(titles(page)).toHaveText(["Wool Jumper"]);

  await page.getByRole("link", { name: "Wool Jumper" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Wool Jumper");
  await page.goBack();
  await expect(titles(page)).toHaveText(["Wool Jumper"]);
  await expect(page.getByRole("checkbox", { name: "Blue" })).toBeChecked();

  // Taking a filter away unticks its box too.
  await page.getByRole("link", { name: "In stock" }).click();
  await expect(titles(page)).toHaveCount(2);
  await expect(page.getByRole("checkbox", { name: "In stock" })).not.toBeChecked();
  await page.getByRole("link", { name: "Clear all" }).click();
  await expect(titles(page)).toHaveCount(3);
  await expect(page.getByRole("checkbox", { name: "Blue" })).not.toBeChecked();
  expect(page.url()).toContain(category);

  await page.getByRole("checkbox", { name: "Ada" }).check();
  await page.getByRole("checkbox", { name: "Bea" }).check();
  await show(page);
  await expect(titles(page)).toHaveCount(3);
  await page.getByRole("link", { name: /^Ada .*Remove this filter/ }).click();
  await expect(titles(page)).toHaveCount(2);
});

test("search and filters fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(list);
  const width = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  await page.getByRole("button", { name: "Filters" }).click();
  await expect(page.getByRole("checkbox", { name: "Green" })).toBeVisible();
  expect(await width()).toBeLessThanOrEqual(0);
  await page.getByRole("combobox", { name: "Search products" }).fill(word);
  await expect(page.getByRole("option").first()).toBeVisible();
  expect(await width()).toBeLessThanOrEqual(0);
});
