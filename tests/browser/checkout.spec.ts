import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import Stripe from "stripe";
const { api, database, webhookSecret } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const people = { shopper: `checkout-shopper-${run}@example.invalid`, regular: `checkout-regular-${run}@example.invalid`, other: `checkout-other-${run}@example.invalid`, seller: `checkout-seller-${run}@example.invalid` };
const visitor = `checkout-visitor-${run}@example.invalid`;
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const users = await Promise.all(Object.entries(people).map(([name, email]) =>
    db.user.create({ data: { email, fullName: name === "seller" ? "Sela Seller" : "Sam Shopper", passwordHash, role: name === "seller" ? "SELLER" : "BUYER" } })));
  [ids.shopper, ids.regular, ids.other] = users.map(({ id }) => id);
  const profile = await db.sellerProfile.create({ data: { userId: users[3].id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: "Counter Pots", slug: "counter-" + run, description: "Fixture stall for tests.", dispatchDays: 1,
    deliveryRates: { create: { place: "ET", priceCents: 400, minDays: 2, maxDays: 4 } } } });
  const category = await db.category.create({ data: { name: "Counter", slug: "counter-" + run } });
  ids.mug = (await db.product.create({ data: { storeId: store.id, categoryId: category.id, title: "Counter mug", slug: "mug-" + run,
    description: "Fixture", priceCents: 1250, stockQuantity: 20, status: "APPROVED" } })).id;
});
test.afterAll(() => db.$disconnect());

const payButton = (page: Page) => page.getByRole("button", { name: /^Continue to Stripe/ });
const field = (page: Page, name: string) => page.locator(`[name="${name}"]`);

async function openAsVisitor(page: Page) {
  await page.goto(`/products/mug-${run}`);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(page.getByText("It’s in your cart.")).toBeVisible();
  await page.goto("/checkout");
  await field(page, "country").selectOption("ET");
  await expect(page.getByRole("button", { name: "Continue to Stripe, $16.50" })).toBeEnabled();
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function openWithAccount(page: Page, name: "shopper" | "regular" | "other") {
  await db.cart.create({ data: { userId: ids[name], items: { create: { productId: ids.mug, quantity: 1 } } } });
  await signIn(page, people[name]);
  await page.goto("/checkout");
  await expect(page.getByText(`We’ll send your order to ${people[name]}.`)).toBeVisible();
}

test("a mistake is explained beside the field it is in", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (request) => request.method() === "POST" && sent.push(request.url()));
  await openAsVisitor(page);
  sent.length = 0;
  await field(page, "phone").fill("12");
  await payButton(page).click();

  await expect(field(page, "email")).toBeFocused();
  for (const [name, message] of Object.entries({ email: "Enter a complete email address, such as you@example.com.", phone: "Enter the whole phone number, with 7 to 15 digits and no letters.",
    fullName: "Enter your full name, in 2 to 80 characters.", line1: "Enter your address, in 5 to 120 characters.", city: "Enter your city, in 2 to 80 characters." })) {
    // Screen readers say the message together with the field.
    await expect(field(page, name)).toHaveAccessibleDescription(message);
    const [box, note] = [await field(page, name).boundingBox(), await page.getByText(message).boundingBox()];
    expect(note!.y - (box!.y + box!.height)).toBeLessThan(12);
  }
  await expect(field(page, "postalCode")).toHaveAttribute("aria-invalid", "false");
  expect(sent).toEqual([]);

  await field(page, "email").fill(visitor);
  await expect(page.getByText("Enter a complete email address")).toHaveCount(0);
  await field(page, "phone").fill("+1 (555) 010-0100");
  await field(page, "fullName").fill("Vera Visitor");
  await field(page, "line1").fill("Counter Street 1");
  await field(page, "city").fill("Addis Ababa");
  // Only the API knows this limit.
  await field(page, "postalCode").fill("1".repeat(21));
  await payButton(page).click();
  await expect(field(page, "postalCode")).toHaveAccessibleDescription("Use 20 characters or fewer here.");
  await expect(field(page, "postalCode")).toBeFocused();
  await field(page, "postalCode").fill("1000");
  await payButton(page).click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
});

test("someone can check out with only a keyboard, on a phone-sized screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAsVisitor(page);
  const total = page.locator("form").getByText("$16.50", { exact: true });
  await expect(total).toBeVisible();
  expect((await total.boundingBox())!.y).toBeLessThan((await payButton(page).boundingBox())!.y);
  await expect(page.locator("aside").getByText("$16.50", { exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  await field(page, "email").focus();
  const typed: string[] = [];
  for (const text of [visitor, "+1 555 0100", null, "Vera Visitor", null, "Counter Street 1", "Floor 2", "Addis Ababa", "1000", "", "", ""]) {
    if (text) await page.keyboard.type(text);
    typed.push(await page.evaluate(() => document.activeElement?.getAttribute("name") ?? document.activeElement?.textContent ?? ""));
    await page.keyboard.press("Tab");
  }
  expect(typed).toEqual(["email", "phone", "Sign in instead", "fullName", "country", "line1", "line2", "city", "postalCode", "state", "discountCode", "Apply"]);
  await expect(payButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
});

test("someone with an account types an address and pays in one go, and the seller sees where to send it", async ({ page }) => {
  await openWithAccount(page, "shopper");
  await field(page, "country").selectOption("ET");
  await field(page, "line1").fill("Shopper Road 7");
  await field(page, "city").fill("Addis Ababa");
  await field(page, "phone").fill("+1 555 0100");
  await expect(page.getByRole("button", { name: "Continue to Stripe, $16.50" })).toBeEnabled();

  // The address is saved even when the payment page can't be opened, and the second try uses it.
  await page.route(api + "/checkout/sessions", (route) => route.abort());
  await payButton(page).click();
  await expect(page.getByText("Couldn’t reach the marketplace.")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Home, your usual address" })).toBeChecked();
  await expect(page.getByText("Shopper Road 7, Addis Ababa, Ethiopia")).toBeVisible();
  await page.unroute(api + "/checkout/sessions");
  await expect(payButton(page)).toBeEnabled();
  await payButton(page).click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  expect(await db.address.count({ where: { userId: ids.shopper } })).toBe(1);

  const id = new URL(page.url()).searchParams.get("session_id");
  const payload = JSON.stringify({ id: "evt_" + randomUUID(), type: "checkout.session.completed", data: { object: { id } } });
  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  expect((await page.request.post(api + "/checkout/webhooks/stripe", { headers: { "Content-Type": "application/json", "stripe-signature": signature }, data: payload })).ok()).toBeTruthy();
  await page.getByRole("link", { name: "View order" }).click();
  for (const line of ["Home", "Shopper Road 7", "+1 555 0100"]) await expect(page.locator("address").getByText(line, { exact: true })).toBeVisible();

  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, people.seller);
  await page.goto("/dashboard/seller/orders");
  const parcel = page.locator("address");
  for (const line of ["Sam Shopper", "Shopper Road 7", "Addis Ababa", "Ethiopia"]) await expect(parcel.getByText(line, { exact: true })).toBeVisible();
  await expect(parcel.getByText("Home")).toHaveCount(0);
  await expect(parcel.getByRole("link", { name: "+1 555 0100" })).toHaveAttribute("href", "tel:+15550100");
});

test("someone with saved addresses can send one order somewhere else", async ({ page }) => {
  for (const label of ["Loft", "Studio"]) {
    await db.address.create({ data: { userId: ids.regular, label, line1: label + " Lane 3", city: "Addis Ababa", country: "Ethiopia", isDefault: label === "Studio" } });
  }
  await openWithAccount(page, "regular");
  await expect(page.getByRole("radio", { name: "Studio, your usual address" })).toBeChecked();
  await expect(field(page, "line1")).toHaveCount(0);

  // Passing an address with the arrow keys doesn't make it the usual one.
  await page.getByRole("radio", { name: "Studio, your usual address" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Loft" })).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Another address" })).toBeChecked();
  await field(page, "country").selectOption("FR");
  await expect(page.getByText("Counter Pots doesn’t deliver to France. Choose another address")).toBeVisible();
  await expect(payButton(page)).toBeDisabled();
  await field(page, "country").selectOption("ET");
  await expect(payButton(page)).toBeEnabled();
  await payButton(page).click();
  await expect(field(page, "line1")).toBeFocused();
  await field(page, "label").fill("Mum");
  await field(page, "line1").fill("Mum Street 9");
  await field(page, "city").fill("Adama");
  await page.getByLabel("Use this address next time").uncheck();
  let open = () => {};
  const opening = new Promise<void>((resolve) => { open = resolve; });
  await page.route(api + "/checkout/sessions", async (route) => { await opening; await route.continue(); });
  await payButton(page).click();
  // Nothing can change while this order is being opened.
  await expect(page.getByRole("button", { name: "Opening the payment page..." })).toBeDisabled();
  await expect(page.getByRole("radio", { name: "Mum" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Studio, your usual address" })).toBeDisabled();
  open();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  const usual = () => db.address.findMany({ where: { userId: ids.regular, isDefault: true }, select: { label: true } });
  expect(await usual()).toEqual([{ label: "Studio" }]);
  expect((await db.payment.findFirstOrThrow({ where: { buyerId: ids.regular } })).checkoutSnapshot).toMatchObject({ shippingAddress: { label: "Mum", line1: "Mum Street 9" } });
});

test("an address that changes in another window changes here too", async ({ page }) => {
  await db.cart.deleteMany({ where: { userId: ids.other } });
  await db.address.deleteMany({ where: { userId: ids.other } });
  const address = { userId: ids.other, city: "Addis Ababa", country: "Ethiopia" };
  const { id } = await db.address.create({ data: { ...address, label: "Home", line1: "Old Road 1", isDefault: true } });
  await db.address.create({ data: { ...address, label: "Work", line1: "Work Road 2" } });
  await openWithAccount(page, "other");
  await expect(page.getByText("Old Road 1")).toBeVisible();

  await db.address.update({ where: { id }, data: { line1: "New Road 5" } });
  await page.evaluate(() => void window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("New Road 5")).toBeVisible();

  await db.address.delete({ where: { id } });
  await payButton(page).click();
  await expect(page.getByText("Select a valid shipping address before checkout.")).toBeVisible();
  await expect(page.getByText("New Road 5")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Work" })).toBeChecked();
  await db.cart.deleteMany({ where: { userId: ids.other } });
  await db.address.deleteMany({ where: { userId: ids.other } });
});

test("what a visitor typed is never shown to someone who signs in after them", async ({ page }) => {
  await openAsVisitor(page);
  for (const [name, text] of Object.entries({ email: visitor, phone: "+1 555 0100", fullName: "Vera Visitor", line1: "Counter Street 1", city: "Addis Ababa" })) await field(page, name).fill(text);
  await page.route(api + "/checkout/visitor-sessions", (route) => route.abort());
  await payButton(page).click();
  await expect(page.getByText("Couldn’t reach the marketplace.")).toBeVisible();
  const kept = () => page.evaluate(() => sessionStorage.getItem("velabro.checkout"));
  const typed = await kept();
  expect(typed).toContain("Counter Street 1");

  await openWithAccount(page, "other");
  expect(await kept()).toBeNull();
  // Not even when this tab still has it, because the sign-in happened in another one.
  await page.evaluate((text) => sessionStorage.setItem("velabro.checkout", text!), typed);
  await page.reload();
  await expect(page.getByText(`We’ll send your order to ${people.other}.`)).toBeVisible();
  for (const name of ["line1", "city", "phone"]) await expect(field(page, name)).toHaveValue("");
});

test("someone who pays again after a payment went through is told so", async ({ page }) => {
  await openAsVisitor(page);
  for (const [name, text] of Object.entries({ email: visitor, fullName: "Vera Visitor", line1: "Counter Street 1", city: "Addis Ababa" })) await field(page, name).fill(text);
  await payButton(page).click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  await page.goto("/checkout");
  await expect(field(page, "line1")).toHaveValue("Counter Street 1");
  await payButton(page).click();
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  await expect(page.getByText("Your earlier payment went through. We’ve sent you an email about that order.")).toBeVisible();
});
