import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
import Stripe from "stripe";
const { api, database, webhookSecret } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const adminEmail = adminId + "@example.invalid";
const visitor = `tax-visitor-${run}@example.invalid`;
const code = "LESS" + run.replace(/-/g, "").slice(0, 10).toUpperCase();

// Shoppers pay what the administrator sets in the first test. No other test sends anything to Kenya.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Taxed", slug: "taxed-" + run } });
  await db.user.create({ data: { email: `tax-seller-${run}@example.invalid`, fullName: "Tigist Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Taxed Pots", slug: "taxed-" + run, description: "Fixture stall for tests.", status: "APPROVED", dispatchDays: 1,
      deliveryRates: { create: ["KE", "US"].map((place) => ({ place, priceCents: 500, minDays: 2, maxDays: 4 })) },
      products: { create: { title: "Taxed mug", slug: "taxed-mug-" + run, description: "Fixture", priceCents: 2000, stockQuantity: 9, status: "APPROVED", categoryId } } } } } } } });
  await db.discountCode.create({ data: { code, kind: "PERCENT", amount: 25 } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminEmail, fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
  await db.taxRate.deleteMany();
});
test.afterAll(async () => {
  await db.taxRate.deleteMany();
  await db.discountCode.delete({ where: { code } });
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await db.$disconnect();
});

const row = (page: Page, label: string) => page.locator("dl > div").filter({ hasText: label }).locator("visible=true");

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("an administrator sets the tax for a country", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/admin");
  await page.getByRole("link", { name: "Tax", exact: true }).click();

  const save = page.getByRole("button", { name: "Save tax" });
  const add = page.getByLabel("Add a country");
  const kenya = page.getByRole("group", { name: "Kenya" });
  await expect(page.getByText("Without any countries here, nobody pays tax.")).toBeVisible();
  // With a keyboard, every key chooses another country. Only the last one counts.
  await add.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("Kenya");
  await expect(add).toHaveValue("KE");
  await expect(page.getByRole("listitem").filter({ hasText: "Percentage" })).toHaveCount(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(kenya.getByLabel("Percentage")).toBeFocused();
  // Someone who forgets to press Add doesn't lose the country.
  await add.selectOption("FR");
  await save.click();
  await expect(page.getByRole("group", { name: "France" }).getByLabel("Percentage")).toBeFocused();
  for (const wrong of ["", "0", "51", "a lot", "7.555"]) {
    await kenya.getByLabel("Percentage").fill(wrong);
    await save.click();
    await expect(kenya.getByLabel("Percentage")).toBeFocused();
    await expect(kenya.getByLabel("Percentage")).toHaveAttribute("aria-invalid", "true");
    await expect(kenya.getByLabel("Percentage")).toHaveAccessibleDescription("Enter a percentage up to 50, with at most two decimals, such as 15 or 7.25.");
  }
  await kenya.getByLabel("Percentage").fill("15,5 %");
  await expect(kenya.getByText("pays $15.50 in tax.")).toBeVisible();
  await kenya.getByLabel("Percentage").fill("16");
  await kenya.getByLabel("Delivery is taxed too").check();
  await expect(kenya.getByText("pays $17.60 in tax.")).toBeVisible();
  await page.getByRole("button", { name: "Remove France" }).click();
  await expect(add).toBeFocused();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Categories" }).click();
  await expect(page).toHaveURL(/\/admin\/tax$/);
  await expectToFit(page);
  await save.click();
  await expect(page.getByText("Saved. Shoppers see it right away.")).toBeVisible();

  await page.reload();
  await expect(kenya.getByLabel("Percentage")).toHaveValue("16");
  await expect(kenya.getByLabel("Delivery is taxed too")).toBeChecked();
  expect(await db.taxRate.findMany()).toEqual([{ country: "KE", basisPoints: 1600, onDelivery: true }]);

  // Another administrator adds a country while this page is open.
  await db.taxRate.create({ data: { country: "FR", basisPoints: 2000, onDelivery: false } });
  await kenya.getByLabel("Percentage").fill("15");
  await save.click();
  await expect(page.getByText("Someone else changed the taxes while you were working.")).toBeVisible();
  await page.getByRole("button", { name: "Load them again" }).click();
  await expect(page.getByRole("group", { name: "France" }).getByLabel("Percentage")).toHaveValue("20");
  await expect(kenya.getByLabel("Percentage")).toHaveValue("16");
  expect(await db.taxRate.count()).toBe(2);
});

test("a shopper sees the tax before paying, and pays exactly that", async ({ page }) => {
  await page.goto("/products/taxed-mug-" + run);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(page.getByText("It’s in your cart.")).toBeVisible();
  await page.goto("/cart");
  await expect(page.getByRole("button", { name: "Check out, $25.00" })).toBeVisible();
  await expect(row(page, "Tax")).toHaveCount(0);
  await page.getByRole("main").getByLabel("Deliver to").selectOption("KE");
  await expect(row(page, "Tax, 16%")).toContainText("$4.00");
  await expectToFit(page);
  await page.getByRole("button", { name: "Check out, $29.00" }).click();

  const pay = (total: string) => page.getByRole("button", { name: `Continue to Stripe, ${total}`, exact: true });
  await expect(page.getByLabel("Country")).toHaveValue("KE");
  await expect(row(page, "Tax, 16%")).toContainText("$4.00");
  await expect(pay("$29.00")).toBeEnabled();
  // The tax is for what someone really pays.
  await page.getByLabel("Discount code").locator("visible=true").fill(code);
  await page.getByRole("button", { name: "Apply" }).locator("visible=true").click();
  await expect(row(page, "Tax, 16%")).toContainText("$3.20");
  await expect(pay("$23.20")).toBeEnabled();
  // The percentage belongs to the amount beside it, also when the tax changes between two looks.
  await db.taxRate.update({ where: { country: "KE" }, data: { basisPoints: 500 } });
  await page.getByRole("button", { name: "Remove the discount code" }).locator("visible=true").click();
  await page.getByLabel("Discount code").locator("visible=true").fill(code);
  await page.getByRole("button", { name: "Apply" }).locator("visible=true").click();
  await expect(row(page, "Tax, 5%")).toContainText("$1.00");
  await db.taxRate.update({ where: { country: "KE" }, data: { basisPoints: 1600 } });
  await page.getByLabel("Country").selectOption("US");
  await expect(pay("$20.00")).toBeEnabled();
  await expect(row(page, "Tax")).toHaveCount(0);
  await page.getByLabel("Country").selectOption("KE");
  await expect(pay("$23.20")).toBeEnabled();
  for (const [name, value] of Object.entries({ email: visitor, fullName: "Vera Visitor", line1: "Taxed Street 1", city: "Nairobi" })) await page.locator(`[name="${name}"]`).fill(value);

  // The tax changes while this page is open.
  await db.taxRate.update({ where: { country: "KE" }, data: { basisPoints: 1000 } });
  await pay("$23.20").click();
  await expect(page.getByText("The total or a delivery date has just changed.")).toBeVisible();
  await expect(row(page, "Tax, 10%")).toContainText("$2.00");
  await expectToFit(page);
  await pay("$22.00").click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();

  const id = new URL(page.url()).searchParams.get("session_id");
  const payload = JSON.stringify({ id: "evt_" + randomUUID(), type: "checkout.session.completed", data: { object: { id } } });
  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  expect((await page.request.post(api + "/checkout/webhooks/stripe", { headers: { "Content-Type": "application/json", "stripe-signature": signature }, data: payload })).ok()).toBeTruthy();
  await page.getByRole("link", { name: "View order" }).click();
  await expect(row(page, "Tax, 10%")).toContainText("$2.00");
  await expect(page.getByRole("main").getByText("$22.00", { exact: true })).toBeVisible();
  await expectToFit(page);
  expect(await db.order.findFirstOrThrow({ where: { contactEmail: visitor } })).toMatchObject({ subtotalCents: 2000, shippingCents: 500, discountCents: 500, taxCents: 200, taxBasisPoints: 1000, totalCents: 2200 });
});
