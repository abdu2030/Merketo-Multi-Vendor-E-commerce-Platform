import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import Stripe from "stripe";
const { api, web, database, webhookSecret } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const seller = "options-seller-" + run + "@example.invalid";
const buyer = "options-buyer-" + run + "@example.invalid";
const title = "Canvas Shoe " + run.slice(0, 8);

// The buyer shops for what the seller lists.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  await db.category.create({ data: { name: "Options " + run.slice(0, 8), slug: "options-" + run } });
  await db.user.create({ data: { email: seller, fullName: "Liya Maker", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Cobbler " + run.slice(0, 8), slug: "cobbler-" + run, description: "Shoes sewn by hand." } } } } } });
  await db.user.create({ data: { email: buyer, fullName: "Hana Buyer", passwordHash,
    addresses: { create: { label: "Home", line1: "Test Street", city: "Test City", country: "US", isDefault: true } } } });
});
test.afterAll(() => db.$disconnect());

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function expectToFit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

const findShoe = () => db.product.findFirstOrThrow({ where: { title }, include: { variants: { orderBy: { sortOrder: "asc" } } } });

test("a seller lists a shoe in colours and sizes, and changes one of them later", async ({ page }) => {
  await signIn(page, seller);
  await page.goto("/dashboard/seller/products/new");
  await page.getByLabel("Name").fill(title);
  await page.getByLabel("Category").selectOption({ label: "Options " + run.slice(0, 8) });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Description").fill("Soft canvas on a rubber sole, sewn by hand.");
  await page.getByLabel("Price in US dollars").fill("45");
  await page.getByRole("button", { name: "Add options" }).click();
  await expect(page.getByLabel("How many you have")).toHaveCount(0);
  await page.getByLabel("Option", { exact: true }).fill("Colour");
  await page.getByLabel("Choices").fill("Blue, Red, blue");
  await page.getByRole("button", { name: "Add a second option" }).click();
  await page.getByLabel("Second option").fill("Size");
  await page.getByLabel("Choices").nth(1).fill("42, 43");
  await page.getByLabel("How many Blue, 42").fill("3");
  await page.getByLabel("How many Red, 43").fill("2");
  await page.getByLabel("Price of Red, 43").fill("52.50");
  await page.setViewportSize({ width: 390, height: 900 });
  await expectToFit(page);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved as a draft")).toBeVisible();

  const shoe = await findShoe();
  expect([shoe.optionNames, shoe.priceCents, shoe.stockQuantity]).toEqual([["Colour", "Size"], 4500, 5]);
  expect(shoe.variants.map((variant) => [variant.optionValues.join(" "), variant.priceDeltaCents, variant.stockQuantity]))
    .toEqual([["Blue 42", 0, 3], ["Blue 43", 0, 0], ["Red 42", 0, 0], ["Red 43", 750, 2]]);

  // One is sold while the seller has the page open. Saving another choice must not bring it back.
  await db.product.update({ where: { id: shoe.id }, data: { status: "APPROVED" } });
  await page.goto("/dashboard/seller/products");
  await page.getByRole("button", { name: "Edit " + title }).click();
  await expect(page.getByLabel("Price of Red, 43")).toHaveValue("52.50");
  await db.productVariant.update({ where: { id: shoe.variants[0].id }, data: { stockQuantity: 2 } });
  await page.getByLabel("How many Red, 43").fill("1");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("It’s still on sale")).toBeVisible();
  const saved = await findShoe();
  expect(saved.variants.map(({ id, stockQuantity }) => [id, stockQuantity])).toEqual(shoe.variants.map(({ id }, index) => [id, [2, 0, 0, 1][index]]));
  expect(saved.stockQuantity).toBe(3);
});

test("a seller gives each colour its photo, one of them new, and shoppers see it first", async ({ page }) => {
  const { id: productId, slug } = await findShoe();
  const [front, red] = ["catalog-collection", "seller-studio"].map((name) => "http://127.0.0.1:15130/images/" + name + ".webp");
  await db.productImage.create({ data: { productId, url: front } });
  // The photo service is outside this test, so answer for it with a picture from the project.
  await page.route("**/seller/uploads/products/" + productId + "/images", async (route) => {
    const headers = { "Access-Control-Allow-Origin": web, "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Headers": "authorization,content-type" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const image = await db.productImage.create({ data: { productId, url: red, sortOrder: 1 } });
    return route.fulfill({ status: 201, headers, json: { success: true, data: { image } } });
  });
  await signIn(page, seller);
  await page.goto("/dashboard/seller/products");
  await page.getByRole("button", { name: "Edit " + title }).click();
  await expect(page.getByRole("group", { name: "Red" })).toHaveCount(0);
  await page.getByLabel("Add more photos").setInputFiles("apps/web/public/images/seller-studio.webp");
  const pickPhoto = (colour: string, index: number) => page.getByRole("group", { name: colour, exact: true }).locator("label").nth(index).click();
  await pickPhoto("Blue", 0);
  await pickPhoto("Red", 1);
  await page.setViewportSize({ width: 390, height: 900 });
  await expectToFit(page);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Sent for review")).toBeVisible();
  const { status, stockQuantity, variants } = await findShoe();
  const images = await db.productImage.findMany({ where: { productId }, orderBy: { sortOrder: "asc" } });
  expect(variants.map(({ imageId }) => images.findIndex(({ id }) => id === imageId))).toEqual([0, 0, 1, 1]);
  expect([status, stockQuantity]).toEqual(["PENDING_REVIEW", 3]);

  // The seller stops making the red one in size 42.
  await db.productVariant.delete({ where: { id: variants[2].id } });
  await db.product.update({ where: { id: productId }, data: { status: "APPROVED" } });
  await page.goto("/products/" + slug);
  const photos = page.getByRole("img", { name: title });
  await expect(photos.first()).toHaveAttribute("src", front);
  await page.locator("label", { hasText: /^Red/ }).click();
  await expect(photos.first()).toHaveAttribute("src", red);
  await page.locator("label", { hasText: /^42/ }).click();
  await expect(page.getByText("The stall doesn’t sell this combination.")).toBeVisible();
  await expect(photos.first()).toHaveAttribute("src", red);
});

test("a buyer picks a colour and size, and the choice follows the order to the seller", async ({ page, request }) => {
  const { id: productId, slug } = await findShoe();
  const pick = (value: string) => page.locator("label", { hasText: new RegExp("^" + value) }).click();
  await signIn(page, buyer);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/products/" + slug);
  await expect(page.getByText("From $45.00")).toBeVisible();
  await expectToFit(page);

  await page.getByRole("button", { name: "Choose your colour and size" }).click();
  await expect(page.getByText(": choose one")).toHaveCount(2);
  await expect(page.getByRole("radio", { name: "Blue" })).toBeFocused();
  await pick("Red");
  await expect(page.getByRole("radio", { name: "42 (sold out)" })).toBeVisible();
  await pick("42");
  await expect(page.getByRole("button", { name: "Sold out" })).toBeDisabled();
  await pick("43");
  await expect(page.getByText("Only 1 left")).toBeVisible();
  await page.getByRole("button", { name: "Add to cart, $52.50" }).click();
  await expect(page.getByText("It’s in your cart.")).toBeVisible();
  await pick("Blue");
  await expect(page.getByRole("radio", { name: "43 (sold out)" })).toBeVisible();
  await pick("42");
  await expect(page.getByText("It’s in your cart.")).toHaveCount(0);
  await page.getByRole("button", { name: "Add to cart, $45.00" }).click();
  await expect(page.getByText("It’s in your cart.")).toBeVisible();

  await page.goto("/cart");
  await expect(page.getByText("Colour: Red, Size: 43", { exact: true })).toBeVisible();
  await expect(page.getByRole("article").filter({ hasText: "Red" }).locator("img")).toHaveAttribute("src", /seller-studio/);
  await expect(page.getByRole("button", { name: `One more ${title}, Colour: Red, Size: 43` })).toBeDisabled();
  await page.getByRole("button", { name: "Check out, $97.50" }).click();
  await expect(page.getByText("Colour: Blue, Size: 42", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue to Stripe" }).click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();

  const payload = JSON.stringify({ id: "evt_" + run, type: "checkout.session.completed",
    data: { object: { id: new URL(page.url()).searchParams.get("session_id") } } });
  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  await request.post(api + "/checkout/webhooks/stripe", { headers: { "Content-Type": "application/json", "stripe-signature": signature }, data: payload });
  await page.getByRole("link", { name: "View order" }).click();
  await expect(page.getByText("Colour: Red, Size: 43", { exact: true })).toBeVisible();
  expect((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockQuantity).toBe(1);

  await page.context().clearCookies();
  await signIn(page, seller);
  for (const path of ["/dashboard/seller", "/dashboard/seller/orders"]) {
    await page.goto(path);
    await expect(page.getByText("Colour: Red, Size: 43", { exact: true })).toBeVisible();
    await expectToFit(page);
  }
});
