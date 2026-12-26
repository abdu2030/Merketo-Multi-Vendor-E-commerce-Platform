import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const email = "setup-" + run + "@example.invalid";
const slug = "new-kiln-" + run;
const productSlug = "first-jug-" + run;
let storeId: string;
let categoryId: string;

// Each test goes on with what the one before it left.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: "Jugs " + run.slice(0, 8), slug: "jugs-" + run } })).id;
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { status: "APPROVED", user: { create: { email, fullName: "Selam Seller", passwordHash: await hash(password, 8), role: "SELLER" } } } });
  storeId = (await db.store.create({ data: { sellerProfileId, name: "New Kiln", slug, description: "Jugs from a small kiln.", openedAt: null } })).id;
});
test.afterAll(() => db.$disconnect());

const main = (page: Page) => page.getByRole("main");
const title = (page: Page, name: string) => expect(main(page).getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
const step = (page: Page, name: string) => main(page).getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

async function open(page: Page, path = "/dashboard/seller") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(path);
}

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test("a new seller sees what is left, and each step brings them closer", async ({ page, request }) => {
  await open(page);
  await title(page, "4 things left before your stall can open");
  await expect(main(page).getByRole("listitem")).toHaveText([/^A photo of your stall.*Add a photo$/, /^Your delivery prices.*Set prices$/, /^Where your money goes.*Add your account$/, /^Your first product.*Add a product$/]);
  // Nobody can visit it, so there is nothing to look at or to pause yet.
  await expect(page.getByRole("link", { name: "View the shop" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause stall" })).toHaveCount(0);
  await expectToFit(page);
  expect((await request.get(`${api}/stalls/${slug}`)).status()).toBe(404);

  await step(page, "A photo of your stall").getByRole("link", { name: "Add a photo" }).click();
  await title(page, "Stall settings");
  await expect(main(page).getByText("Your stall isn’t open yet. 4 things left.")).toBeVisible();
  await expect(main(page).getByRole("heading", { name: "Take a break" })).toHaveCount(0);
  await page.getByLabel("Add a photo of your stall").setInputFiles({ name: "stall.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
  await expect(main(page).getByText("Saved.", { exact: true })).toBeVisible();
  await expect(main(page).getByText("Your stall isn’t open yet. 3 things left.")).toBeVisible();

  await main(page).getByRole("link", { name: "See what’s left" }).click();
  await expect(step(page, "A photo of your stall")).toContainText("Done.");
  await step(page, "Your delivery prices").getByRole("link", { name: "Set prices" }).click();
  await page.getByLabel("Days you need to pack an order").fill("1");
  await page.getByLabel("Add a place").selectOption("ET");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const ethiopia = page.getByRole("group", { name: "Ethiopia" });
  await ethiopia.getByLabel("Price in dollars").fill("3");
  await ethiopia.getByLabel("Fewest days").fill("1");
  await ethiopia.getByLabel("Most days").fill("3");
  await page.getByRole("button", { name: "Save delivery" }).click();
  await expect(main(page).getByText("Saved.", { exact: true })).toBeVisible();
  await expect(main(page).getByText("Your stall isn’t open yet. 2 things left.")).toBeVisible();
});

test("the list follows the first product from draft to approved", async ({ page }) => {
  const { id } = await db.product.create({ data: { storeId, categoryId, title: "First jug", slug: productSlug, description: "Thrown by hand, and fired twice in a small kiln.", priceCents: 2500, stockQuantity: 4,
    images: { create: { url: "http://127.0.0.1:15130/images/catalog-collection.webp" } } } });
  const product = step(page, "Your first product");
  const change = async (status: "APPROVED" | "PENDING_REVIEW" | "REJECTED") => {
    await db.product.update({ where: { id }, data: { status } });
    await page.goto("/dashboard/seller");
  };
  await open(page);
  await expect(product).toContainText("“First jug” is still a draft. Finish it, then send it to us.");
  await product.getByRole("link", { name: "Finish it" }).click();
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(main(page).getByText("Sent for review.", { exact: true })).toBeVisible();
  // The seller can only add their account now. Checking the jug is up to us.
  await expect(main(page).getByText("Your stall isn’t open yet. 1 thing left.")).toBeVisible();

  await change("REJECTED");
  await title(page, "2 things left before your stall can open");
  await expect(product.getByRole("link", { name: "See why" })).toHaveAttribute("href", "/dashboard/seller/products/" + id);
  await change("PENDING_REVIEW");
  await title(page, "1 thing left before your stall can open");
  await expect(product).toContainText("In review. We’re checking “First jug”.");
  await change("APPROVED");
  await expect(product).toContainText("Done. We’ve approved “First jug”.");

  // It is ready, but nobody can see it yet.
  await product.getByRole("link", { name: /^See it/ }).click();
  await expect(main(page).getByText("Approved", { exact: true })).toBeVisible();
  await expect(main(page).getByRole("link", { name: "See it in the shop" })).toHaveCount(0);
  await page.goto("/products/" + productSlug);
  await expect(page.getByRole("heading", { level: 1, name: "That page has packed up and gone" })).toBeVisible();
});

test("the stall opens with the last step, and shoppers can visit it", async ({ page }) => {
  await open(page);
  await step(page, "Where your money goes").getByRole("link", { name: "Add your account" }).click();
  await page.getByRole("button", { name: "Add your details" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Bank or mobile money service").fill("Telebirr");
  await dialog.getByLabel("Name on the account").fill("Selam Seller");
  await dialog.getByLabel(/^Account number/).fill("0912345678");
  await dialog.getByLabel(/^Your .* password/).fill(password);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(main(page).getByRole("status").filter({ hasText: "Your stall is open. Shoppers can visit it now." })).toBeVisible();

  // The good news stays on the page where it happened.
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await title(page, "Nothing to send right now");
  await expect(main(page).getByText("Your stall is open.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pause stall" })).toBeVisible();

  await page.getByRole("link", { name: "View my stall" }).click();
  await title(page, "New Kiln");
  await expect(main(page).getByRole("link", { name: "First jug" }).first()).toBeVisible();
});

test("when only our check is left, there is nothing more for the seller to do", async ({ page }) => {
  await db.store.update({ where: { id: storeId }, data: { openedAt: null } });
  await db.product.updateMany({ where: { storeId }, data: { status: "PENDING_REVIEW" } });
  await open(page);
  await title(page, "We’re checking your first product");
  await expect(main(page).getByText("That’s everything from you.")).toBeVisible();
  await expect(main(page).getByRole("link", { name: "Change" })).toHaveCount(3);
  await page.getByRole("link", { name: "Orders", exact: true }).click();
  await expect(main(page).getByText("Your stall isn’t open yet. We’re checking your first product.")).toBeVisible();
});
