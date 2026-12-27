import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { Queue } from "bullmq";
import { TOTP } from "otpauth";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const emails = new Queue("emails", { connection: { host: "127.0.0.1", port: 16387 }, prefix: "marketobrowser" });
const run = randomUUID();
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const helper = `helper-${run}@example.invalid`;
const buyer = `support-buyer-${run}@example.invalid`;
const orderNumber = "HELP-" + run;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Support " + run, slug: "support-" + run } });
  const { sellerProfile } = await db.user.create({ data: { email: "potter-" + buyer, fullName: "Selam Potter", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Quiet Pots", slug: "quiet-pots-" + run, description: "Fixture", status: "APPROVED",
      products: { create: { title: "Cracked mug", slug: "cracked-mug-" + run, description: "Fixture", priceCents: 2000, stockQuantity: 5, status: "APPROVED", categoryId } } } } } } },
    include: { sellerProfile: { include: { store: { include: { products: true } } } } } });
  const { id: storeId, products: [{ id: productId }] } = sellerProfile!.store!;
  await db.user.create({ data: { email: helper, fullName: "Meron Helper", passwordHash, emailVerifiedAt: new Date() } });
  const { id: buyerId } = await db.user.create({ data: { email: buyer, fullName: "Bethel Buyer", passwordHash } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminId + "@example.invalid", fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });

  const { id: orderId, items: [{ id: orderItemId }] } = await db.order.create({ include: { items: true }, data: { orderNumber, buyerId, status: "DELIVERED", subtotalCents: 2000, totalCents: 2000,
    shippingAddress: { line1: "Test Street 1", city: "Addis Ababa", country: "ET" },
    items: { create: { productId, storeId, productTitle: "Cracked mug", unitPriceCents: 2000, quantity: 1, totalCents: 2000, paidCents: 2000, sellerFulfillmentStatus: "DELIVERED", sentAt: new Date(), deliveredAt: new Date() } },
    payment: { create: { providerRef: "cs_paid_" + run, amountCents: 2000, currency: "USD", status: "PAID" } } } });
  await db.orderReturn.create({ data: { orderId, storeId, reason: "FAULTY", status: "REFUSED", answeredBy: "SELLER", answeredAt: new Date(), answer: "It left here whole.", helpAskedAt: new Date(), helpNote: "They stopped answering.", items: { create: { orderItemId, quantity: 1, amountCents: 2000 } } } });
  await db.chat.create({ data: { storeId, buyerId, orderId, messages: { create: { side: "BUYER", text: "It came with a crack." } } } });
  await db.chat.create({ data: { storeId, buyerId, productId, productTitle: "Cracked mug", reportedAt: new Date(), messages: { create: { side: "STALL", text: "Buy it or go away." } }, reports: { create: { side: "BUYER", reason: "RUDE" } } } });
});
test.afterAll(async () => {
  await db.chat.deleteMany({ where: { store: { slug: "quiet-pots-" + run } } });
  await db.orderReturn.deleteMany({ where: { order: { orderNumber } } });
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await emails.close();
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("dialog")].some((element) => element.scrollWidth > element.clientWidth))).toBe(false);
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function typePassword(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

// Gmail is switched off in this suite, so take the codes from the emails waiting to be sent.
async function codesFor(email: string) {
  const jobs = (await emails.getJobs()).filter(({ data }) => data.kind === "sign-in-code" && data.to === email);

  return jobs.sort((a, b) => a.timestamp - b.timestamp).map(({ data }) => data.code as string);
}

test("an administrator adds a helper, who can look things up and nothing else, and takes them off again", async ({ browser, page, request }) => {
  await typePassword(page, adminId + "@example.invalid");
  await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/admin/team");
  await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
  const add = async (email: string) => {
    await page.getByLabel("Their email address").fill(email);
    await page.getByRole("button", { name: "Add to support" }).click();
  };
  await add("nobody-" + helper);
  await expect(main(page).getByText("Nobody has an account with that email address. Ask them to create one first.")).toBeVisible();
  await add(helper);
  await expect(main(page).getByText(helper + " is in the team now. We sent them an email about it.")).toBeVisible();
  const row = main(page).getByRole("listitem").filter({ hasText: helper });
  await expect(row).toContainText("Support");
  await expectToFit(page);

  // The helper needs a code from their email after the password.
  const theirs = await browser.newContext();
  const other = await theirs.newPage();
  await typePassword(other, helper);
  const code = other.getByLabel(/^Code from your email/);
  await expect(code).toBeFocused();
  await expect(other.getByText(`We sent it to ${helper}. It works for 10 minutes.`)).toBeVisible();
  await expect.poll(async () => (await codesFor(helper)).length).toBe(1);
  await code.fill(String((Number((await codesFor(helper))[0]) + 1) % 1_000_000).padStart(6, "0"));
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other.getByText("That code is wrong, or too old. Check it, or ask for a new one.")).toBeVisible();
  await other.getByRole("button", { name: "Email me a new code" }).click();
  await expect.poll(async () => (await codesFor(helper)).length).toBe(2);
  await expect(code).toHaveValue("");
  await expectToFit(other);

  // After a reload the password brings a third code, and then the newest one still works.
  await other.reload();
  await typePassword(other, helper);
  await expect(code).toBeFocused();
  await other.getByRole("button", { name: "Email me a new code" }).click();
  await expect(other.getByText("Use the newest code that we emailed you. You can ask for another one in a few minutes.")).toBeVisible();
  expect(await codesFor(helper)).toHaveLength(3);
  await code.fill((await codesFor(helper))[2]);
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other).toHaveURL(/\/dashboard$/);

  // Orders and messages, and no other pages.
  await main(other).getByRole("link", { name: "See the orders" }).click();
  await expect(other.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible();
  const menu = other.getByRole("navigation", { name: "Support" });
  await expect(menu.getByRole("link")).toHaveText(["Orders", "Messages"]);
  await other.getByLabel("Order number, name or email").fill(orderNumber);
  await other.getByRole("button", { name: "Find" }).click();
  await main(other).getByRole("link", { name: orderNumber }).click();
  await expect(other.getByRole("heading", { level: 1, name: "Delivered, for Bethel Buyer" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Orders" })).toHaveAttribute("aria-current", "page");
  await expect(main(other).getByText("The buyer asked Velabro to look at it: “They stopped answering.”")).toBeVisible();
  await main(other).getByRole("button", { name: "Read their messages" }).click();
  await expect(main(other).getByText("It came with a crack.")).toBeVisible();
  await expect(main(other).getByRole("button")).toHaveCount(0);
  await expect(main(other).getByText("Payment reference")).toHaveCount(0);
  await expectToFit(other);

  await menu.getByRole("link", { name: "Messages" }).click();
  await main(other).getByRole("link", { name: /^Read it ?, between Bethel B\. and Quiet Pots$/ }).click();
  await expect(main(other).getByText("Buy it or go away.")).toBeVisible();
  await expect(main(other).getByRole("button")).toHaveCount(0);
  await other.goto("/dashboard/admin/payouts");
  await expect(other.getByRole("heading", { name: "This page is for administrators" })).toBeVisible();
  await other.goto("/dashboard/seller/apply");
  await expect(other.getByRole("heading", { name: "This account can’t have a stall" })).toBeVisible();
  const { data } = await (await theirs.request.post(api + "/auth/refresh", { data: {}, headers: { Origin: new URL(other.url()).origin } })).json();
  const statusOf = async (path: string) => (await request.get(api + path, { headers: { Authorization: "Bearer " + data.accessToken } })).status();
  expect([await statusOf("/admin/orders"), await statusOf("/admin/payouts"), await statusOf("/admin/team")]).toEqual([200, 403, 403]);

  // Off the team, and out at once.
  await row.getByRole("button", { name: /^Take off the team ?: Meron Helper$/ }).click();
  await page.getByRole("dialog", { name: "Take Meron Helper off the team?" }).getByRole("button", { name: "Take them off" }).click();
  await expect(main(page).getByText("Meron Helper can’t see orders or messages any more.")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(await statusOf("/admin/orders")).toBe(401);
  await other.goto("/dashboard/admin/orders");
  await expect(other).toHaveURL(/\/login/);
  await theirs.close();
});
