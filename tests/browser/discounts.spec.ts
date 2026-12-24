import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const seller = `discount-seller-${run}@example.invalid`;
const visitor = `discount-visitor-${run}@example.invalid`;
// Codes belong to the whole shop, so every run needs its own.
const code = (name: string) => name + run.replace(/-/g, "").slice(0, 10).toUpperCase();
let storeId: string;

test.beforeAll(async () => {
  const user = await db.user.create({ data: { email: seller, fullName: "Dina Seller", passwordHash: await hash(password, 8), role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: user.id, status: "APPROVED" } });
  storeId = (await db.store.create({ data: { sellerProfileId: profile.id, name: "Bargain Pots", slug: "bargain-" + run, description: "Fixture stall for tests.", dispatchDays: 1,
    deliveryRates: { create: { place: "ET", priceCents: 400, minDays: 2, maxDays: 4 } } } })).id;
  const category = await db.category.create({ data: { name: "Bargain", slug: "bargain-" + run } });
  await db.product.create({ data: { storeId, categoryId: category.id, title: "Bargain mug", slug: "bargain-mug-" + run, description: "Fixture", priceCents: 2000, stockQuantity: 20, status: "APPROVED" } });
  const everyone = { kind: "PERCENT" as const, amount: 25 };
  await db.discountCode.createMany({ data: [
    { ...everyone, code: code("QUARTER"), storeId },
    { ...everyone, code: code("BIG"), storeId, minSpendCents: 3000 },
    { code: code("SEND"), kind: "FREE_DELIVERY", amount: 0 }
  ] });
});
test.afterAll(async () => {
  await db.discountCode.deleteMany({ where: { code: { endsWith: code("") } } });
  await db.$disconnect();
});

const pay = (page: Page, total: string) => page.getByRole("button", { name: `Continue to Stripe, ${total}`, exact: true });
const box = (page: Page) => page.getByLabel("Discount code").locator("visible=true");
const apply = (page: Page) => page.getByRole("button", { name: "Apply" }).locator("visible=true");
const inOrder = (page: Page) => page.getByRole("complementary");

async function openCheckout(page: Page, quantity = 1) {
  await page.goto(`/products/bargain-mug-${run}`);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(page.getByText("It’s in your cart.")).toBeVisible();
  if (quantity > 1) {
    await page.goto("/cart");
    await page.getByRole("button", { name: "One more Bargain mug" }).click();
    await expect(page.getByRole("status", { name: "Quantity 2" })).toBeVisible();
  }
  await page.goto("/checkout");
}

async function fillIn(page: Page) {
  for (const [name, value] of Object.entries({ email: visitor, fullName: "Vera Visitor", line1: "Bargain Street 1", city: "Addis Ababa" })) await page.locator(`[name="${name}"]`).fill(value);
}

test("a visitor types a code, sees the new total, and gets it on the order", async ({ page }) => {
  await openCheckout(page);
  // The shop starts with a country that this stall doesn't deliver to, so there is nothing to take off yet.
  await box(page).fill(code("SEND").toLowerCase());
  await apply(page).click();
  await expect(inOrder(page).getByText(code("SEND") + " Free delivery")).toBeVisible();
  await expect(inOrder(page).getByText("Not possible")).toBeVisible();
  await page.locator('[name="country"]').selectOption("ET");
  await expect(inOrder(page).getByText("−$4.00")).toBeVisible();
  await expect(pay(page, "$20.00")).toBeEnabled();

  await page.getByRole("button", { name: "Remove the discount code" }).locator("visible=true").press("Enter");
  await expect(pay(page, "$24.00")).toBeEnabled();
  await expect(box(page)).toBeFocused();
  await page.keyboard.type(code("BIG"));
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveAccessibleDescription("This code works from $30.00 at Bargain Pots. Add $10.00 more to use it.");
  await expect(box(page)).toBeFocused();
  await box(page).fill("NOSUCHCODE");
  await expect(page.getByText("This code works from")).toHaveCount(0);
  await apply(page).click();
  await expect(box(page)).toHaveAccessibleDescription("We don’t know this code. Check how it’s spelled.");
  await expect(pay(page, "$24.00")).toBeEnabled();

  // The answer takes a while, and by then they are typing somewhere else.
  let answer = () => {};
  await page.route(/\/cart\/discount/, async (route) => {
    await new Promise<void>((resolve) => { answer = resolve; });
    await route.continue();
  });
  await box(page).fill(code("QUARTER"));
  await apply(page).click();
  await page.locator('[name="email"]').focus();
  answer();
  await expect(inOrder(page).getByText(code("QUARTER") + " 25% off at Bargain Pots")).toBeVisible();
  await expect(page.locator('[name="email"]')).toBeFocused();
  await page.unroute(/\/cart\/discount/);
  await page.getByRole("button", { name: "Remove the discount code" }).locator("visible=true").click();

  await box(page).fill(code("QUARTER"));
  await box(page).press("Enter");
  await expect(inOrder(page).getByText(code("QUARTER") + " 25% off at Bargain Pots")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove the discount code" }).locator("visible=true")).toBeFocused();
  await expect(pay(page, "$19.00")).toBeEnabled();
  await fillIn(page);
  await page.reload();
  // Coming back doesn't mean typing it again.
  await expect(inOrder(page).getByText("−$5.00")).toBeVisible();

  await page.locator('[name="country"]').selectOption("ET");
  await fillIn(page);
  await pay(page, "$19.00").click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  const payment = await db.payment.findFirstOrThrow({ where: { cart: { items: { some: { product: { storeId } } } } }, orderBy: { createdAt: "desc" } });
  expect(payment.amountCents).toBe(1900);
  const { default: Stripe } = await import("stripe");
  const payload = JSON.stringify({ id: "evt_" + randomUUID(), type: "checkout.session.completed", data: { object: { id: payment.providerRef } } });
  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({ payload, secret: require("./fixture.cjs").webhookSecret });
  expect((await page.request.post(api + "/checkout/webhooks/stripe", { headers: { "stripe-signature": signature, "content-type": "application/json" }, data: payload })).ok()).toBe(true);
  const order = await db.order.findFirstOrThrow({ where: { contactEmail: visitor } });
  await page.goto(`/orders/${order.linkKey}`);
  await expect(page.getByText(`Discount, ${code("QUARTER")}`)).toBeVisible();
  await expect(page.getByText("−$5.00")).toBeVisible();
  await expect(page.getByText("$19.00")).toBeVisible();
});

test("a code that someone forgot to apply is looked up before they pay, on a phone-sized screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const opened: string[] = [];
  page.on("request", (request) => request.url().includes("/checkout/visitor-sessions") && request.method() === "POST" && opened.push(request.url()));
  await openCheckout(page, 2);
  await page.locator('[name="country"]').selectOption("ET");
  await fillIn(page);
  await box(page).fill(code("BIG"));
  await pay(page, "$44.00").press("Enter");

  await expect(page.getByText("We’ve looked up your discount code first.")).toBeVisible();
  await expect(pay(page, "$34.00")).toBeFocused();
  expect(opened).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // The seller changes it at the last moment, so the page has to show the new price before anyone pays it.
  await db.discountCode.update({ where: { code: code("BIG") }, data: { amount: 10 } });
  await pay(page, "$34.00").click();
  await expect(page.getByText("The total or a delivery date has just changed.")).toBeVisible();
  await pay(page, "$40.00").click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  expect(opened).toHaveLength(2);
});

test("a seller makes a code, changes it and deletes it", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(seller);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/dashboard/seller/discounts");
  await page.getByRole("button", { name: "Make a code" }).click();
  const dialog = page.getByRole("dialog");
  const save = dialog.getByRole("button", { name: "Save code" });

  await dialog.getByLabel("Code").fill("hi");
  await save.click();
  await expect(dialog.getByRole("alert")).toHaveText("Use 4 to 20 letters and numbers for the code, such as SPRING10.");
  await dialog.getByLabel("Code").fill(code("SEND"));
  await dialog.getByRole("textbox", { name: "Percentage" }).fill("95");
  await save.click();
  await expect(dialog.getByRole("alert")).toHaveText("Enter a percentage from 1 to 90, as a whole number.");
  await dialog.getByRole("textbox", { name: "Percentage" }).fill("15");
  await dialog.getByLabel("First day (optional)").fill("2027-03-02");
  await dialog.getByLabel("Last day (optional)").pressSequentially("03");
  await save.click();
  await expect(dialog.getByRole("alert")).toHaveText("Enter a whole date that exists, or leave it empty.");
  await dialog.getByLabel("Last day (optional)").fill("2027-03-01");
  await save.click();
  await expect(dialog.getByRole("alert")).toHaveText("The last day can’t be before the first.");
  await dialog.getByLabel("Last day (optional)").fill("2027-03-02");
  await save.click();
  // Another stall or the marketplace has it.
  await expect(dialog.getByRole("alert")).toHaveText("That code is already taken. Try another one.");
  await dialog.getByLabel("Code").fill(code("spring").toLowerCase());
  await dialog.getByLabel("Smallest order (optional)").fill("30");
  await dialog.getByLabel("Most times it can be used (optional)").fill("50");
  await save.click();

  const row = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: code("SPRING"), exact: true }) });
  await expect(row).toContainText("15% off, from $30.00");
  await expect(row).toContainText("Used 0 of 50 times");
  await expect(row).toContainText("Starts 2 Mar 2027");
  // One whole day, as the seller's own clock counts it.
  const { endsAt, startsAt } = await db.discountCode.findUniqueOrThrow({ where: { code: code("SPRING") } });
  expect(endsAt!.getTime() - startsAt.getTime()).toBe(86_400_000);

  // Someone else in the same stall made it in another time zone, so its days start at another hour here.
  const later = (date: Date) => new Date(date.getTime() + 5 * 3_600_000);
  const elsewhere = { startsAt: later(startsAt), endsAt: later(endsAt!) };
  await db.discountCode.update({ where: { code: code("SPRING") }, data: elsewhere });
  await page.reload();
  await row.getByRole("button", { name: "Edit " + code("SPRING") }).click();
  await dialog.getByRole("textbox", { name: "Percentage" }).fill("20");
  await save.click();
  await expect(row).toContainText("20% off, from $30.00");
  expect(await db.discountCode.findUniqueOrThrow({ where: { code: code("SPRING") }, select: { startsAt: true, endsAt: true } })).toEqual(elsewhere);

  await row.getByRole("button", { name: "Edit " + code("SPRING") }).click();
  await dialog.getByLabel("Last day (optional)").fill("2027-03-02");
  await expect(dialog.getByLabel("Last day (optional)")).toHaveValue("2027-03-02");
  await dialog.getByLabel("What it does").selectOption("Free delivery");
  await dialog.getByLabel("First day (optional)").fill("");
  await dialog.getByLabel("Last day (optional)").fill("");
  await dialog.getByLabel("Each person can use it once").check();
  await save.click();
  await expect(row).toContainText("Free delivery, from $30.00, once for each person");
  await expect(row).toContainText("Works");

  await row.getByRole("button", { name: "Delete " + code("SPRING") }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(code("SPRING") + " is deleted.")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(await db.discountCode.count({ where: { code: code("SPRING") } })).toBe(0);
});
