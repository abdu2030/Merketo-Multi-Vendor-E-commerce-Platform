import { test, expect, Browser, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const DAY = 86_400_000;
const run = randomUUID();
const password = randomUUID();
const seller = "payout-seller-" + run + "@example.invalid";
const newcomer = "payout-newcomer-" + run + "@example.invalid";
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const adminEmail = adminId + "@example.invalid";
const stall = "Paid Pots " + run.slice(0, 8);
const ago = (days: number) => new Date(Date.now() - days * DAY);
/** More of the account number +251 91 234 5678 than its last four digits. Long enough that a random order number hardly ever looks like it. */
const accountNumber = /91\s?234|\d\s?5678/;
let storeId: string;
let productId: string;
let payoutId: string;

// Each test goes on with what the one before it left.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const createStall = async (email: string, name: string) =>
    (await db.user.create({ data: { email, fullName: "Selam Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
      store: { create: { name, slug: randomUUID(), description: "Fixture", status: "APPROVED", dispatchDays: 1 } } } } }, include: { sellerProfile: { include: { store: true } } } })).sellerProfile!.store!.id;

  storeId = await createStall(seller, stall);
  await createStall(newcomer, "Newcomer");
  const { id: categoryId } = await db.category.create({ data: { name: "Paid out", slug: "paid-out-" + run } });
  productId = (await db.product.create({ data: { storeId, categoryId, title: "Pot", slug: "pot-" + run, description: "Fixture", priceCents: 2000, stockQuantity: 9, status: "APPROVED" } })).id;
  payoutId = (await db.payout.create({ data: { storeId, dueOn: new Date("2026-12-18"), amountCents: 5900 } })).id;
  await sell("OLD", { cents: 6000, delivery: 500, sent: 40, arrived: 30, payoutId });
  await sell("READY", { cents: 2000, delivery: 500, sent: 20, arrived: 8 });
  await sell("PACKING", { cents: 1000 });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminEmail, fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
});
test.afterAll(async () => {
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await db.$disconnect();
});

async function sell(name: string, { arrived, cents, delivery = 0, payoutId: payout, sent }: { arrived?: number; cents: number; delivery?: number; payoutId?: string; sent?: number }) {
  const { id: orderId } = await db.order.create({ data: { orderNumber: `${name}-${run}`, status: "PAID", linkKey: randomUUID(), contactName: "Vera Visitor", contactEmail: "vera@example.invalid", placedAt: ago(45),
    subtotalCents: cents, shippingCents: delivery, totalCents: cents + delivery, shippingAddress: {},
    items: { create: { productId, storeId, productTitle: "Pot", quantity: 1, unitPriceCents: cents, totalCents: cents, soldCents: cents, feeCents: cents / 10,
      sellerFulfillmentStatus: arrived ? "DELIVERED" : "PAID", sentAt: sent ? ago(sent) : null, deliveredAt: arrived ? ago(arrived) : null } } } });
  await db.balanceLine.create({ data: { orderId, storeId, itemsCents: cents, deliveryCents: delivery, feeCents: cents / 10, payoutId: payout } });
}

async function signIn(page: Page, email: string, isAdmin = false) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (isAdmin) {
    await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function openAs(browser: Browser, email: string, path: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, email === adminEmail);
  await page.goto(path);

  return page;
}

const main = (page: Page) => page.getByRole("main");
const figure = (page: Page, label: string) => main(page).locator("dl > div").filter({ hasText: label });

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("a seller sees what they get and when, and says where to send it", async ({ page }) => {
  await signIn(page, seller);
  await page.goto("/dashboard/seller");
  await expect(figure(page, "Next payout, Friday")).toContainText("$23.00");
  await main(page).getByRole("link", { name: "Add where to send it" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Payouts" })).toBeVisible();
  await expect(figure(page, "Next payout")).toContainText(/\$23\.00Friday \d/);
  await expect(figure(page, "Later")).toContainText("$9.00");
  await expect(main(page).getByRole("listitem").filter({ hasText: "PACKING" })).toContainText(/you haven’t sent it yet.*\$9\.00/);
  await expect(main(page).getByRole("alert")).toContainText("Until then we can’t pay you");

  await page.getByRole("button", { name: "Add your details" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Bank or mobile money service").fill("Telebirr");
  await dialog.getByLabel("Name on the account").fill("Selam Seller");
  await dialog.getByLabel(/^Account number/).fill("12");
  await dialog.getByLabel(/^Your .* password/).fill("not my password");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("5 to 34 letters and digits");
  await dialog.getByLabel(/^Account number/).fill("+251 91 234 5678");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("That isn’t your password.");
  await dialog.getByLabel(/^Your .* password/).fill(password);
  await dialog.getByRole("button", { name: "Save" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(main(page).getByText("Telebirr, to the account of Selam Seller that ends in 5678.")).toBeVisible();
  await expect(main(page).getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change it" })).toBeVisible();
  await expect(main(page)).not.toContainText(accountNumber);
  await expectToFit(page);
});

test("the money is sent, comes back and is sent again, and the seller can follow it", async ({ browser }) => {
  const [admin, theirs] = await Promise.all([openAs(browser, adminEmail, "/dashboard/admin"), openAs(browser, seller, "/dashboard/seller/payouts")]);
  const row = main(admin).getByRole("listitem").filter({ hasText: stall });
  const payout = main(theirs).getByRole("listitem").filter({ hasText: "Friday 18 December 2026" });
  const news = main(admin).getByRole("status");
  await expect(payout).toContainText(/We’re sending it.*\$59\.00/);

  await main(admin).getByRole("link", { name: /^Review \d+ payouts? to send$/ }).first().click();
  await expect(row).toContainText("+251 91 234 5678");
  await expectToFit(admin);
  await row.getByRole("button", { name: /^I sent it/ }).click();
  await admin.getByRole("dialog").getByLabel("Reference").fill("FT-42");
  await admin.getByRole("button", { name: "Yes, I sent it" }).click();
  await expect(news).toContainText(`We told ${stall}`);
  await expect(row).toHaveCount(0);
  await admin.getByRole("button", { name: "Sent", exact: true }).click();
  await expect(row).toContainText("To Telebirr, Selam Seller, ends in 5678, reference FT-42");
  await expect(row).not.toContainText(accountNumber);

  await theirs.reload();
  await expect(figure(theirs, "Sent to you so far")).toContainText("$59.00");
  await payout.getByRole("link").click();
  await expect(theirs.getByRole("heading", { level: 1, name: "$59.00" })).toBeVisible();
  await expect(main(theirs).getByText("The reference is FT-42.")).toBeVisible();
  await expect(main(theirs).getByRole("listitem")).toContainText(/OLD.*things \$60\.00, delivery \$5\.00, fee -\$6\.00\$59\.00/);
  await expect(figure(theirs, "Marketplace fee")).toContainText("-$6.00");
  await expectToFit(theirs);

  await row.getByRole("button", { name: /^The money came back/ }).click();
  await admin.getByRole("button", { name: "Tell the stall" }).click();
  await expect(admin.getByRole("dialog").getByRole("alert")).toBeVisible();
  await admin.getByLabel("What went wrong?").fill("The name is another one.");
  await admin.getByRole("button", { name: "Tell the stall" }).click();
  await expect(row).toHaveCount(0);
  await theirs.goBack();
  await theirs.reload();
  await main(theirs).getByRole("alert").getByRole("link", { name: "See why" }).click();
  await expect(main(theirs).getByRole("alert")).toContainText("The name is another one. The money is still yours");

  await admin.getByRole("button", { name: /^To send/ }).click();
  await expect(row).toContainText(/Didn’t get through.*The name is another one\./);
  await row.getByRole("button", { name: /^I sent it/ }).click();
  await admin.getByRole("button", { name: "Yes, I sent it" }).click();
  await expect(row).toHaveCount(0);
  await theirs.reload();
  await expect(main(theirs).getByText(/^Sent \d/)).toBeVisible();
  await expect(main(theirs).getByRole("alert")).toHaveCount(0);
});

test("a new stall reads how it works, and a page that can't load tries again", async ({ page }) => {
  await signIn(page, newcomer);
  await page.route(api + "/seller/payouts", (route) => route.abort());
  await page.goto("/dashboard/seller/payouts");
  await expect(main(page).getByRole("alert")).toBeVisible();
  await page.unroute(api + "/seller/payouts");
  await page.getByRole("button", { name: "Try again" }).click();

  await expect(main(page).getByText(/We keep 10% of the price when something sells/)).toBeVisible();
  await expect(figure(page, "Next payout")).toContainText("$0.00Nothing is ready yet");
  await expect(main(page).getByText("Your first payout shows up here.")).toBeVisible();
  // Another stall's statement is not there for this one.
  await page.goto("/dashboard/seller/payouts/" + payoutId);
  await expect(main(page).getByRole("alert")).toContainText("Payout was not found.");
  await expectToFit(page);
});
