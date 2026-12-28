import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import Stripe from "stripe";
const { findBarriers } = require("./axe.cjs");
const { api, database, webhookSecret } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const shopper = `visitors-shopper-${run}@example.invalid`;
const visitor = `visitors-visitor-${run}@example.invalid`;
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  ids.shopper = (await db.user.create({ data: { email: shopper, fullName: "Sam Shopper", passwordHash } })).id;
  const maker = await db.user.create({ data: { email: `visitors-maker-${run}@example.invalid`, fullName: "Maker", passwordHash, role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: maker.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: "Doorstep Pots", slug: "doorstep-" + run, description: "Fixture stall for tests." } });
  const category = await db.category.create({ data: { name: "Doorstep", slug: "doorstep-" + run } });
  for (const title of ["mug", "vase"]) {
    ids[title] = (await db.product.create({ data: { storeId: store.id, categoryId: category.id, title: "Doorstep " + title, slug: title + "-" + run,
      description: "Fixture", priceCents: 1250, stockQuantity: 20, status: "APPROVED" } })).id;
  }
});
test.afterAll(() => db.$disconnect());

const cartLink = (page: Page) => page.getByRole("banner").getByRole("link", { name: /^Cart/ });
const key = (page: Page) => page.evaluate(() => localStorage.getItem("velabro.cart"));

async function add(page: Page, title: string) {
  await page.goto(`/products/${title}-${run}`);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(page.getByText("It’s in your cart.")).toBeVisible();
}

async function fillSignIn(page: Page) {
  await page.getByLabel("Email", { exact: true }).fill(shopper);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function fillDetails(page: Page) {
  await page.getByLabel("Email").fill(visitor);
  await page.getByLabel("Full name").fill("Vera Visitor");
  await page.getByLabel("Address").fill("Visitor Street 1");
  await page.getByRole("textbox", { name: "City" }).fill("Addis Ababa");
  await page.getByLabel("Country").selectOption("ET");
}

/** What Stripe sends when a payment has gone through. */
async function confirmPayment(page: Page) {
  const id = new URL(page.url()).searchParams.get("session_id");
  const payload = JSON.stringify({ id: "evt_" + randomUUID(), type: "checkout.session.completed", data: { object: { id } } });
  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  const answer = await page.request.post(api + "/checkout/webhooks/stripe", { headers: { "Content-Type": "application/json", "stripe-signature": signature }, data: payload });
  expect(answer.ok()).toBeTruthy();
}

test("a visitor fills a cart, pays with only an email, and finds the order again from its link", async ({ browser, page }) => {
  const calls: string[] = [];
  page.on("request", (request) => calls.push(request.url()));
  await page.goto("/products");
  await page.waitForLoadState("networkidle");
  // Someone who only looks around has no cart to ask about.
  expect(calls.filter((url) => url.startsWith(api + "/cart"))).toEqual([]);

  await add(page, "mug");
  await expect(cartLink(page)).toHaveAccessibleName("Cart (1)");
  await add(page, "vase");
  await expect(cartLink(page)).toHaveAccessibleName("Cart (2)");
  await cartLink(page).click();
  await page.getByRole("button", { name: "One more Doorstep mug" }).click();
  await expect(cartLink(page)).toHaveAccessibleName("Cart (3)");
  await expect(page.getByText("You don’t need an account to buy.")).toBeVisible();
  await page.getByRole("button", { name: "Check out, $37.50" }).click();

  await expect(page.getByRole("heading", { name: "Checkout", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue to Stripe, $37.50" }).click();
  // The browser points at what is missing, and nothing is sent.
  await expect(page.getByLabel("Email")).toBeFocused();
  await fillDetails(page);
  // Nobody pays before the price of delivery to their country is known.
  await expect(page.getByRole("button", { name: "Continue to Stripe, $37.50" })).toBeEnabled();
  await page.getByRole("textbox", { name: "City" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  await confirmPayment(page);
  await expect(page.getByRole("heading", { name: "Your order is placed" })).toBeVisible();
  await expect(cartLink(page)).toHaveAccessibleName("Cart");
  expect(await findBarriers(page), "after paying").toEqual([]);

  const order = await db.order.findFirstOrThrow({ where: { contactEmail: visitor } });
  expect(order).toMatchObject({ buyerId: null, contactName: "Vera Visitor", totalCents: 3750 });
  await page.getByRole("link", { name: "View order" }).click();
  await expect(page).toHaveURL(new RegExp(`/orders/${order.linkKey}$`));
  await expect(page.getByText(order.orderNumber)).toBeVisible();
  await expect(page.getByText("Visitor Street 1")).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(await findBarriers(page), "an order without an account").toEqual([]);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  await cartLink(page).click();
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();

  // The link in the email works on any device. A part of it doesn't.
  const elsewhere = await browser.newContext();
  const phone = await elsewhere.newPage();
  await phone.goto(`/orders/${order.linkKey}`);
  await expect(phone.getByText("Visitor Street 1")).toBeVisible();
  await phone.goto(`/orders/${order.linkKey!.slice(0, -1)}`);
  await expect(phone.getByRole("heading", { name: "We couldn’t find that order" })).toBeVisible();
  // And only the browser that paid can see how the payment went.
  const paid = await db.payment.findFirstOrThrow({ where: { orderId: order.id } });
  await phone.goto(`/checkout/success?session_id=${paid.providerRef}`);
  await expect(phone.getByRole("heading", { name: "Look for our email about your order" })).toBeVisible();
  await elsewhere.close();
});

test("signing in from the cart adds a visitor's things to the account's cart", async ({ page }) => {
  await db.cart.create({ data: { userId: ids.shopper, items: { create: { productId: ids.mug, quantity: 1 } } } });
  await add(page, "mug");
  await add(page, "vase");
  await page.goto("/cart");

  // When joining them fails, the account's own cart still works, and what the visitor collected is not lost.
  await page.route(api + "/cart/merge", (route) => route.abort());
  await page.getByRole("link", { name: "sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?to=cart$/);
  await fillSignIn(page);
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByLabel("Quantity 1")).toHaveCount(1);
  expect(await key(page)).not.toBeNull();

  await page.unroute(api + "/cart/merge");
  await page.reload();
  await expect(page.getByLabel("Quantity 2")).toHaveCount(1);
  await expect(page.getByLabel("Quantity 1")).toHaveCount(1);
  await expect(cartLink(page)).toHaveAccessibleName("Cart (3)");
  await expect(page.getByText("You don’t need an account to buy.")).toHaveCount(0);
  expect(await key(page)).toBeNull();

  // The next person on this device starts with nothing.
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
});

test("an order that a visitor is paying for stays theirs when someone signs in", async ({ page }) => {
  await add(page, "vase");
  await page.goto("/checkout");
  await fillDetails(page);
  await page.getByRole("button", { name: /^Continue to Stripe/ }).click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  const paying = page.url();
  await page.goto("/login");
  await fillSignIn(page);
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto(paying);
  await expect(page.getByRole("heading", { name: "Look for our email about your order" })).toBeVisible();
  await expect(page.getByRole("link", { name: "See your orders" })).toBeVisible();
  await confirmPayment(page);
  const { order } = await db.payment.findFirstOrThrow({ where: { providerRef: new URL(paying).searchParams.get("session_id")! }, include: { order: true } });
  expect(order).toMatchObject({ buyerId: null, contactEmail: visitor });
});

test("signing out on the cart page takes the cart off the screen at once", async ({ page }) => {
  await db.cartItem.deleteMany({ where: { cart: { userId: ids.shopper } } });
  await db.cart.upsert({ where: { userId: ids.shopper }, update: { items: { create: { productId: ids.mug, quantity: 1 } } },
    create: { userId: ids.shopper, items: { create: { productId: ids.mug, quantity: 1 } } } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login?to=cart");
  await fillSignIn(page);
  await expect(page.getByLabel("Quantity 1")).toBeVisible();

  // Even when the API can't answer the next question.
  await page.route(api + "/cart/**", (route) => route.abort());
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Your account" })).toHaveCount(0);
  await expect(page.getByLabel("Quantity 1")).toHaveCount(0);
  await expect(page.getByText("Doorstep mug")).toHaveCount(0);
});

test("a visitor who comes back from the payment page doesn't have to type it all again", async ({ page }) => {
  await add(page, "vase");
  await page.goto("/checkout");
  await fillDetails(page);
  await page.route(api + "/checkout/visitor-sessions", (route) => route.abort());
  await page.getByRole("button", { name: /^Continue to Stripe/ }).click();
  await expect(page.getByText("Couldn’t reach the marketplace.")).toBeVisible();
  await page.goto("/checkout?checkout=cancelled");
  await expect(page.getByText("You haven’t paid. Your cart is still saved")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(visitor);
  await expect(page.getByLabel("Address")).toHaveValue("Visitor Street 1");
});

test("a link to the sign-in page can't send people to another site", async ({ page }) => {
  await page.goto("/login?to=https://example.invalid");
  await fillSignIn(page);
  await expect(page).toHaveURL(/127\.0\.0\.1:15130\/dashboard$/);
});
