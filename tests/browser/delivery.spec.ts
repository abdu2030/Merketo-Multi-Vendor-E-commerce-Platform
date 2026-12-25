import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import Stripe from "stripe";
const { api, database, webhookSecret } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const seller = "delivery-seller-" + run + "@example.invalid";
const visitor = "delivery-visitor-" + run + "@example.invalid";
const stall = "Potter " + run.slice(0, 8);

// Shoppers pay what the seller sets in the first test.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Delivered " + run.slice(0, 8), slug: "delivered-" + run } });
  const list = (title: string) => ({ create: { title, slug: title.toLowerCase().replace(/ /g, "-") + "-" + run, description: "Fixture", priceCents: 2500, stockQuantity: 9, status: "APPROVED" as const, categoryId } });
  await db.user.create({ data: { email: seller, fullName: "Selam Potter", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: stall, slug: "potter-" + run, description: "Fixture", status: "APPROVED", products: list("Travelling mug") } } } } } });
  // This stall never says what delivery costs.
  await db.user.create({ data: { email: "quiet-" + run + "@example.invalid", fullName: "Quiet", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Quiet " + run.slice(0, 8), slug: "quiet-" + run, description: "Fixture", status: "APPROVED", products: list("Quiet bowl") } } } } } });
});
test.afterAll(() => db.$disconnect());

const main = (page: Page) => page.getByRole("main");

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(seller);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test("a seller sets what delivery costs and how long it takes", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard/seller/delivery");
  await expect(page.getByText("delivery from your stall is free everywhere")).toBeVisible();
  await page.getByLabel("Days you need to pack an order").fill("1");
  const add = page.getByLabel("Add a place");
  const places = page.getByRole("listitem").filter({ hasText: "Price in dollars" });
  const unitedStates = page.getByRole("group", { name: "United States" });
  // With a keyboard, every key chooses another place. Only the last one counts.
  await add.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("United States");
  await expect(add).toHaveValue("US");
  await expect(places).toHaveCount(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(unitedStates.getByLabel("Price in dollars")).toBeFocused();
  await expect(places).toHaveCount(1);
  await page.getByRole("button", { name: "Save delivery" }).click();
  await expect(page.getByText("Enter a price for United States, such as 6.00.")).toBeVisible();

  await unitedStates.getByLabel("Price in dollars").fill("6");
  await unitedStates.getByLabel("Free from").fill("50");
  await unitedStates.getByLabel("Fewest days").fill("2");
  await unitedStates.getByLabel("Most days").fill("4");
  await expect(unitedStates.getByText("Arrives 3 to 5 working days after someone orders.")).toBeVisible();
  // Someone who forgets to press Add doesn't lose the place.
  await add.selectOption("africa");
  await page.getByRole("button", { name: "Save delivery" }).click();
  const africa = page.getByRole("group", { name: "Africa" });
  await expect(africa.getByLabel("Price in dollars")).toBeFocused();
  await add.selectOption("europe");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Remove Europe" }).click();
  await expect(add).toBeFocused();
  await africa.getByLabel("Price in dollars").fill("15.50");
  await africa.getByLabel("Fewest days").fill("5");
  await africa.getByLabel("Most days").fill("9");
  await expect(page.getByText("People in other countries can’t order from you.")).toBeVisible();
  await expectToFit(page);
  // Nothing is saved yet, so a wrong click asks first.
  const questions: string[] = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    void dialog.dismiss();
  });
  await page.getByRole("link", { name: "Orders", exact: true }).click();
  expect(questions).toEqual(["Leave without saving your changes?"]);
  await expect(page).toHaveURL(/\/seller\/delivery$/);
  await expect(africa.getByLabel("Price in dollars")).toHaveValue("15.50");
  await page.getByRole("button", { name: "Save delivery" }).click();
  await expect(page.getByText("Saved. Shoppers see your prices right away.")).toBeVisible();
  // Now everything is, so the same click just works.
  await page.getByRole("link", { name: "Orders", exact: true }).click();
  await expect(page).toHaveURL(/\/seller\/orders$/);
  expect(questions).toHaveLength(1);
  await page.goBack();

  await page.reload();
  await expect(unitedStates.getByLabel("Free from")).toHaveValue("50.00");
  await expect(africa.getByLabel("Price in dollars")).toHaveValue("15.50");
  await expect(africa.getByLabel("Free from")).toHaveValue("");
});

test("a shopper sees the price and the dates before paying, and pays exactly that", async ({ page }) => {
  await page.goto("/products/travelling-mug-" + run);
  await expect(main(page).getByText(/^Arrives \d/)).toBeVisible();
  await expect(main(page).getByText(`$6.00 delivery from ${stall}. Free when you spend $50.00 there.`)).toBeVisible();
  await main(page).getByLabel("Deliver to").selectOption("ET");
  await expect(main(page).getByText(`$15.50 delivery from ${stall}.`)).toBeVisible();
  await main(page).getByLabel("Deliver to").selectOption("FR");
  await expect(main(page).getByText(`${stall} doesn’t deliver to France`)).toBeVisible();
  await main(page).getByLabel("Deliver to").selectOption("US");
  await expect(main(page).getByText(/^\$6\.00 delivery/)).toBeVisible();
  await expectToFit(page);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(page.getByText("It’s in your cart.")).toBeVisible();

  await page.goto("/cart");
  await expect(page.getByText("Spend $25.00 more here for free delivery.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check out, $31.00" })).toBeVisible();
  await page.getByRole("button", { name: "One more Travelling mug" }).click();
  await expect(page.getByRole("button", { name: "Check out, $50.00" })).toBeVisible();
  await page.getByRole("button", { name: "One fewer Travelling mug" }).click();
  await expect(page.getByRole("button", { name: "Check out, $31.00" })).toBeVisible();
  await expectToFit(page);
  await page.getByRole("button", { name: "Check out, $31.00" }).click();

  await page.getByLabel("Email").fill(visitor);
  await page.getByLabel("Full name").fill("Vera Visitor");
  await page.getByLabel("Address").fill("Visitor Street 1");
  await page.getByRole("textbox", { name: "City" }).fill("Portland");
  await expect(page.getByLabel("Country")).toHaveValue("US");
  await page.getByLabel("Country").selectOption("FR");
  await expect(page.getByText(`${stall} doesn’t deliver to France. Choose another address`)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Continue to Stripe/ })).toBeDisabled();
  await page.getByLabel("Country").selectOption("ET");
  await expect(page.getByRole("button", { name: "Continue to Stripe, $40.50" })).toBeEnabled();
  await page.getByLabel("Country").selectOption("US");
  await expect(page.getByRole("button", { name: "Continue to Stripe, $31.00" })).toBeEnabled();
  await expectToFit(page);

  // The seller changes the price while this page is open.
  const setPrice = (priceCents: number) => db.deliveryRate.updateMany({ where: { place: "US", store: { slug: "potter-" + run } }, data: { priceCents } });
  await setPrice(700);
  await page.getByRole("button", { name: "Continue to Stripe, $31.00" }).click();
  await expect(page.getByText("The total or a delivery date has just changed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue to Stripe, $32.00" })).toBeEnabled();
  await setPrice(600);
  await page.getByRole("button", { name: "Continue to Stripe, $32.00" }).click();
  await page.getByRole("button", { name: "Continue to Stripe, $31.00" }).click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();

  const id = new URL(page.url()).searchParams.get("session_id");
  const payload = JSON.stringify({ id: "evt_" + randomUUID(), type: "checkout.session.completed", data: { object: { id } } });
  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  const answer = await page.request.post(api + "/checkout/webhooks/stripe", { headers: { "Content-Type": "application/json", "stripe-signature": signature }, data: payload });
  expect(answer.ok()).toBeTruthy();
  await page.getByRole("link", { name: "View order" }).click();
  await expect(page.getByText(/^Expected \d/)).toBeVisible();
  await expect(main(page).getByText("$6.00", { exact: true })).toBeVisible();
  await expect(main(page).getByText("$31.00", { exact: true })).toBeVisible();
  await expectToFit(page);
  expect(await db.order.findFirstOrThrow({ where: { contactEmail: visitor } })).toMatchObject({ subtotalCents: 2500, shippingCents: 600, totalCents: 3100 });
});

test("the seller sees when to send it, and what delivery was paid", async ({ page }) => {
  // Someone ordered earlier, and still waits. The list used to start with the newest order.
  const { id: storeId, products: [{ id: productId }] } = await db.store.findUniqueOrThrow({ where: { slug: "potter-" + run }, include: { products: true } });
  const day = (days: number) => new Date(new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10));
  await db.order.create({ data: { orderNumber: "LATE-" + run, status: "PAID", linkKey: randomUUID(), contactName: "Lidya Late", contactEmail: "late-" + run + "@example.invalid", subtotalCents: 2500, totalCents: 2500, shippingAddress: {},
    placedAt: day(-5), items: { create: { productId, storeId, productTitle: "Late mug", unitPriceCents: 2500, quantity: 1, totalCents: 2500, sellerFulfillmentStatus: "PAID" } },
    deliveries: { create: { storeId, priceCents: 0, sendBy: day(-2), arrivesFrom: day(1), arrivesTo: day(2) } } } });

  await signIn(page);
  await page.goto("/dashboard/seller");
  await expect(page.getByRole("heading", { name: "2 orders to send" })).toBeVisible();
  await expect(main(page).getByRole("listitem").filter({ has: page.getByRole("link", { name: /^Send / }) })).toHaveText([/Late mug.*Late, it was due/, /Travelling mug.*Due (today|tomorrow|\d)/]);
  await page.goto("/dashboard/seller/orders");
  await expect(page.getByText("Delivery for the whole order: $6.00")).toBeVisible();
  await expect(page.getByText(/^Due (today|tomorrow|\d)/)).toBeVisible();
  await expectToFit(page);
});

test("a shopper keeps only what arrives in time", async ({ page, request }) => {
  const titles = page.getByRole("region", { name: "Products", exact: true }).getByRole("heading", { level: 3 });
  await page.goto("/products?categorySlug=delivered-" + run);
  await expect(titles).toHaveCount(2);
  const times = page.getByRole("group", { name: "Arrives in United States" });
  await expect(times.getByRole("radio")).toHaveCount(4);
  await expect(times.getByLabel("Within 3 days")).toHaveCount(0);
  await times.getByLabel("Within a week").check();
  await page.getByRole("button", { name: "Show products" }).click();
  await expect(titles).toHaveText(["Travelling mug"]);
  await expect(page).toHaveURL(/arrivesWithin=7/);

  // It takes longer to reach Africa. The choice stays, so that it can be changed.
  await page.getByRole("banner").getByLabel("Deliver to").selectOption("ET");
  await expect(page.getByRole("heading", { name: "Nothing matches these filters" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Arrives in Ethiopia" }).getByLabel("Within a week")).toBeChecked();
  await page.getByRole("link", { name: /^Arrives within a week/ }).click();
  await expect(titles).toHaveCount(2);

  const find = (query: string) => request.get(api + "/products?categorySlug=delivered-" + run + "&" + query);
  expect((await (await find("arrivesWithin=30&deliverTo=ET")).json()).data.meta.total).toBe(1);
  expect((await (await find("arrivesWithin=30&deliverTo=FR")).json()).data.meta.total).toBe(0);
  expect((await find("arrivesWithin=5&deliverTo=ET")).status()).toBe(400);
  expect((await find("arrivesWithin=7&deliverTo=Atlantis")).status()).toBe(400);
});
