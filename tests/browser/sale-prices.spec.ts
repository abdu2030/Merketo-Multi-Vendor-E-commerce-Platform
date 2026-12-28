import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const [seller, starter] = ["seller", "starter"].map((name) => `sale-${name}-${run}@example.invalid`);
const at = (days: number) => new Date(Date.now() + days * 86_400_000);
const day = (days: number) => at(days).toISOString().slice(0, 10);
const longDay = (days: number, year?: "numeric") => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC", year }).format(at(days));
let categoryId: string;
let storeId: string;

test.beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: "Reduced " + run.slice(0, 8), slug: "reduced-" + run } })).id;
  storeId = await createSeller(seller, "Fair Pots");
  await createSeller(starter, "New Pots");
});
test.afterAll(async () => {
  // The menu of the whole shop says "Sale" as long as something has a sale price.
  await db.productSale.deleteMany({ where: { product: { categoryId } } });
  await db.$disconnect();
});

async function createSeller(email: string, name: string) {
  const { sellerProfile } = await db.user.create({ data: { email, fullName: "Sara Seller", passwordHash: await hash(password, 8), role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name, slug: randomUUID(), description: "Fixture", status: "APPROVED" } } } } }, include: { sellerProfile: { include: { store: true } } } });

  return sellerProfile!.store!.id;
}

const addProduct = (title: string, data = {}) => db.product.create({ data: { storeId, categoryId, title: `${title} ${run.slice(0, 8)}`, slug: randomUUID(), description: "Thrown by hand, and fired twice in a small kiln.",
  priceCents: 2000, stockQuantity: 9, status: "APPROVED", inShopSince: at(-60), ...data } });
const reduce = (productId: string, priceCents: number, from = -1, to = 5) => db.productSale.create({ data: { productId, priceCents, startsAt: at(from), endsAt: new Date(day(to + 1)) } });

async function signIn(page: Page, email: string, path: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(path);
}

async function expectToFit(page: Page) {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
}

test("a seller sets a sale price from the product, and shoppers see it and pay it", async ({ page, browser }) => {
  const { id, slug, title } = await addProduct("Sale mug");
  await signIn(page, seller, "/dashboard/seller/products/" + id);
  // The same product in another tab, with a new price that isn't saved yet.
  const other = await page.context().newPage();
  await other.goto("/dashboard/seller/products/" + id);
  await other.getByLabel("Price in US dollars").fill("30");
  await page.getByRole("link", { name: "Set a sale price" }).click();

  const dialog = page.getByRole("dialog", { name: "A sale price for " + title });
  await expect(dialog.getByLabel("Sale price in US dollars")).toHaveAccessibleName("Sale price in US dollars Its usual price is $20.00.");
  await dialog.getByLabel("Sale price in US dollars").fill("20");
  await dialog.getByRole("button", { name: "Save sale price" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("The sale price has to be lower than $20.00.");
  await dialog.getByLabel("Sale price in US dollars").fill("15.10");
  await expect(dialog.getByLabel("Sale price in US dollars")).toHaveAccessibleName("Sale price in US dollars Its usual price is $20.00. That’s 24% off.");
  await dialog.getByLabel("Last day").fill(day(40));
  await dialog.getByRole("button", { name: "Save sale price" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("A sale can last 30 days at most.");
  await dialog.getByLabel("Last day").fill(day(5));
  await dialog.getByRole("button", { name: "Save sale price" }).click();
  await expect(page.getByText(`The sale price of ${title} is saved.`)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toContainText(`Until ${longDay(5, "numeric")}`);
  await expectToFit(page);

  await other.getByRole("button", { name: "Save changes" }).click();
  await expect(other.getByText("End the sale before you change its usual price.")).toBeVisible();
  await expect(other.getByLabel("Price in US dollars")).toHaveValue("20.00");
  await expect(other.getByLabel("Price in US dollars")).toBeDisabled();
  await other.close();

  // Its usual price waits until the sale is over.
  await page.goto("/dashboard/seller/products/" + id);
  await expect(page.getByLabel("Price in US dollars")).toBeDisabled();
  await expect(page.getByText(`Shoppers pay $15.10 until ${longDay(5)}.`)).toBeVisible();
  await page.getByLabel("How many you have").fill("8");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved. It’s still in the shop.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Change or end the sale" })).toHaveAttribute("href", "/dashboard/seller/sale-prices");

  const shopper = await (await browser.newContext()).newPage();
  await shopper.goto("/products?categorySlug=reduced-" + run);
  await expect(shopper.getByRole("navigation", { name: "Shop" }).getByRole("link", { name: "Sale", exact: true })).toHaveAttribute("href", "/products?sale=true");
  await expect(shopper.getByRole("link", { name: `24% off Fair Pots ${title} $15.10 Before the sale: $20.00` })).toBeVisible();
  await shopper.goto("/products/" + slug);
  await expect(shopper.getByText(`24% off, until ${longDay(5)}`)).toBeVisible();
  await expectToFit(shopper);
  await shopper.getByRole("button", { name: "Add to cart, $15.10" }).click();
  await expect(shopper.getByText("It’s in your cart.")).toBeVisible();
  await shopper.goto("/cart");
  await expect(shopper.getByText("$20.00")).toBeVisible();
  await expect(shopper.getByText("$15.10").first()).toBeVisible();
  await expectToFit(shopper);
  await shopper.context().close();
});

test("a seller plans a sale, changes it, ends it, and then has to wait for the next", async ({ page }) => {
  const [mug, bowl] = [await addProduct("Planned mug"), await addProduct("Running bowl")];
  await reduce(bowl.id, 1500);
  await signIn(page, seller, "/dashboard/seller/sale-prices");
  await page.getByRole("button", { name: "Set a sale price" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save sale price" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose a product.");
  await dialog.getByLabel("Product").selectOption({ label: mug.title });
  await dialog.getByLabel("Sale price in US dollars").fill("12");
  await dialog.getByLabel("First day (optional)").fill(day(2));
  await dialog.getByLabel("Last day").fill(day(4));
  await dialog.getByRole("button", { name: "Save sale price" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Edit the sale of " + bowl.title }).click();
  await expect(dialog.getByLabel("First day (optional)")).toHaveCount(0);
  await expect(dialog.getByLabel("Last day")).toHaveValue(day(5));
  await dialog.getByLabel("Sale price in US dollars").fill("16");
  await dialog.getByRole("button", { name: "Save sale price" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: bowl.title })).toContainText("$16.00");

  await page.getByRole("button", { name: "Cancel the sale of " + mug.title }).click();
  await dialog.getByRole("button", { name: "Cancel the sale" }).click();
  await expect(page.getByText(`The sale of ${mug.title} is cancelled.`)).toBeVisible();
  await page.getByRole("button", { name: "End the sale of " + bowl.title }).click();
  await expect(dialog).toContainText("Shoppers pay $20.00 again from now on. Its next sale can start 30 days after this one.");
  await dialog.getByRole("button", { name: "End the sale" }).click();
  await expect(page.getByText(`The sale of ${bowl.title} has ended.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "End the sale of " + bowl.title })).toHaveCount(0);
  // Its button is gone, so the keyboard goes on from the top of the page.
  await expect(page.locator(":focus")).toContainText("Sale prices");

  await page.getByRole("button", { name: "Set a sale price" }).click();
  await dialog.getByLabel("Product").selectOption(bowl.id);
  await expect(dialog.getByText("Its last sale ended on")).toBeVisible();
  await expect(dialog.getByLabel("First day (optional)")).toHaveValue(day(31));
  await dialog.getByLabel("Sale price in US dollars").fill("15");
  await dialog.getByLabel("First day (optional)").fill("");
  await dialog.getByLabel("Last day").fill(day(3));
  await dialog.getByRole("button", { name: "Save sale price" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Its last sale ended on");
  expect(await db.productSale.count({ where: { productId: { in: [mug.id, bowl.id] } } })).toBe(1);
});

test("the same amount comes off each choice, and the price follows what a shopper picks", async ({ page }) => {
  const choice = (size: string, sortOrder: number, priceDeltaCents: number, days: number) => ({ optionValues: [size], sortOrder, priceDeltaCents, stockQuantity: 3, pricedSince: at(-days) });
  const { id, slug, title } = await addProduct("Sale bowl", { optionNames: ["Size"], variants: { create: [choice("Small", 0, 0, 60), choice("Large", 1, 3000, 60), choice("Huge", 2, 5000, 2)] } });
  await signIn(page, seller, "/dashboard/seller/sale-prices?product=" + id);
  const price = page.getByLabel("Sale price of the cheapest choice, in US dollars");
  await price.fill("15");
  await expect(price).toHaveAccessibleName("Sale price of the cheapest choice, in US dollars Its choices usually cost $20.00 to $70.00. $5.00 comes off each of them, so they cost $15.00 to $65.00.");
  await page.getByLabel("Last day").fill(day(5));
  await page.getByRole("button", { name: "Save sale price" }).click();
  await expect(page.getByText(`The sale price of ${title} is saved.`)).toBeVisible();

  await page.goto("/products/" + slug);
  await expect(page.getByText(`Up to 25% off, until ${longDay(5)}`)).toBeVisible();
  await page.getByText("Large", { exact: true }).click();
  await expect(page.getByText(`10% off, until ${longDay(5)}`, { exact: true })).toBeVisible();
  await expect(page.getByText("$50.00")).toBeVisible();
  // Nobody ever paid $70.00 for this one.
  await page.getByText("Huge", { exact: true }).click();
  await expect(page.getByText(`Sale price, until ${longDay(5)}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to cart, $65.00" })).toBeVisible();
  await expect(page.getByText("$70.00")).toHaveCount(0);
});

test("the list can show sale prices only", async ({ page }) => {
  const [reduced, usual, planned] = [await addProduct("Reduced plate"), await addProduct("Usual plate"), await addProduct("Later plate")];
  await reduce(reduced.id, 1000);
  await reduce(planned.id, 1000, 1);
  await page.goto("/products?categorySlug=reduced-" + run);
  await expect(page.getByRole("heading", { name: usual.title })).toBeVisible();
  await page.getByLabel("Only sale prices").check();
  await page.getByRole("button", { name: "Show products" }).click();
  await expect(page).toHaveURL(/sale=true/);
  await expect(page.getByRole("heading", { name: reduced.title })).toBeVisible();
  for (const { title } of [usual, planned]) await expect(page.getByRole("heading", { name: title })).toHaveCount(0);

  await db.productSale.deleteMany({ where: { product: { categoryId } } });
  await page.goto(`/products?categorySlug=reduced-${run}&sale=true`);
  await expect(page.getByRole("heading", { name: "No sale prices right now" })).toBeVisible();
  await page.getByRole("link", { name: "See everything" }).click();
  await expect(page.getByRole("heading", { name: usual.title })).toBeVisible();
});

test("a stall without anything in the shop is told where to begin", async ({ page }) => {
  await signIn(page, starter, "/dashboard/seller/sale-prices");
  await expect(page.getByRole("heading", { name: "Nothing in the shop yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to your products" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set a sale price" })).toHaveCount(0);
});
