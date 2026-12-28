import { test, expect, Locator, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { Queue } from "bullmq";
import { TOTP } from "otpauth";
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const emails = new Queue("emails", { connection: { host: "127.0.0.1", port: 16387 }, prefix: "marketobrowser" });
const run = randomUUID();
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const seller = `refund-seller-${run}@example.invalid`;
const buyer = `refund-buyer-${run}@example.invalid`;
const visitor = `refund-visitor-${run}@example.invalid`;
const day = (days: number) => new Date(new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10));
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Refunds " + run, slug: "refunds-" + run } });
  const stall = async (name: string, email: string, titles: string[]) => {
    const { sellerProfile } = await db.user.create({ data: { email, fullName: "Tigist Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
      store: { create: { name, slug: name.toLowerCase().replace(" ", "-") + "-" + run, description: "Fixture", status: "APPROVED",
        products: { create: titles.map((title) => ({ title, slug: title.toLowerCase().replace(" ", "-") + "-" + run, description: "Fixture", priceCents: 2000, stockQuantity: 5, status: "APPROVED" as const, categoryId })) } } } } } },
      include: { sellerProfile: { include: { store: { include: { products: { orderBy: { id: "asc" } } } } } } } });
    return sellerProfile!.store!;
  };
  const pots = await stall("Refund Pots", seller, ["Refund mug", "Refund bowl"]);
  const looms = await stall("Refund Looms", "other-" + seller, ["Refund rug"]);
  const { id: buyerId } = await db.user.create({ data: { email: buyer, fullName: "Bethel Buyer", passwordHash } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminId + "@example.invalid", fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });

  const order = async (name: string, who: object, stores: (typeof pots)[], payment = "cs_paid_") => {
    const items = stores.flatMap(({ id, products }) => products.map((product) => ({ productId: product.id, storeId: id, productTitle: product.title, unitPriceCents: 2000, quantity: 1, totalCents: 2000, paidCents: 1800, sellerFulfillmentStatus: "PAID" as const })));
    const totalCents = items.length * 1800 + stores.length * 600;
    const { id } = await db.order.create({ data: { orderNumber: name + "-" + run, ...who, status: "PAID", subtotalCents: items.length * 2000, discountCents: items.length * 200, shippingCents: stores.length * 600, totalCents,
      shippingAddress: { line1: "Test Street 1", city: "Addis Ababa", country: "ET" }, items: { create: items },
      deliveries: { create: stores.map(({ id: storeId }) => ({ storeId, priceCents: 600, paidCents: 600, sendBy: day(1), arrivesFrom: day(3), arrivesTo: day(5) })) },
      payment: { create: { providerRef: payment + randomUUID(), amountCents: totalCents, currency: "USD", status: "PAID" } } } });
    ids[name] = id;
  };
  await order("TWO", { buyerId }, [pots, looms]);
  await order("PART", { buyerId }, [pots]);
  await order("VISIT", { linkKey: "refund-" + run, contactName: "Vera Visitor", contactEmail: visitor }, [looms]);
  await order("BANK", { buyerId }, [looms], "cs_paid_refused_");
});
test.afterAll(async () => {
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await emails.close();
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const parcel = (page: Page, stall: string) => page.getByRole("region", { name: "Parcel from " + stall });
const mailTo = async (address: string) => (await emails.getJobs()).filter(({ data }) => data.to === address).map(({ data }) => data);
const stockOf = async (title: string) => (await db.product.findFirstOrThrow({ where: { slug: title.toLowerCase().replace(" ", "-") + "-" + run } })).stockQuantity;

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (email.startsWith(adminId)) {
    await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("a buyer cancels what one stall hasn't sent, and sees the money come back", async ({ page }) => {
  await signIn(page, buyer);
  await page.goto("/dashboard/orders/" + ids.TWO);
  await parcel(page, "Refund Pots").getByRole("button", { name: "Cancel what Refund Pots hasn’t sent" }).click();
  const dialog = page.getByRole("dialog", { name: "Cancel your order from Refund Pots?" });
  // What they really paid: two things after a discount, and the delivery.
  await expect(dialog.getByText("You get $42.00 back")).toBeVisible();
  await expect(dialog.getByRole("listitem")).toHaveText(["1 × Refund mug", "1 × Refund bowl"]);
  await expectToFit(page);
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await stockOf("Refund mug")).toBe(5);

  // The stall sends one of them while the page is open, so the amount isn't right any more.
  await db.orderItem.updateMany({ where: { orderId: ids.TWO, productTitle: "Refund mug" }, data: { sellerFulfillmentStatus: "SHIPPED", sentAt: new Date() } });
  const cancel = page.getByRole("button", { name: "Cancel what Refund Pots hasn’t sent" });
  await cancel.click();
  await dialog.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(main(page).getByRole("alert")).toHaveText("This order has just changed. Look at it again before you decide.");
  await cancel.click();
  await expect(dialog.getByText("You get $18.00 back")).toBeVisible();
  await expect(dialog.getByRole("listitem")).toHaveText(["1 × Refund bowl"]);
  await expect(dialog.getByText("The delivery isn’t in it")).toBeVisible();
  await dialog.getByRole("button", { name: "Yes, cancel it" }).click();

  await expect(main(page).getByText("Cancelled. You get $18.00 back.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(cancel).toHaveCount(0);
  await expect(parcel(page, "Refund Pots").filter({ hasText: "Refund bowl" }).getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(page.getByRole("complementary").getByText("You cancelled at Refund Pots")).toBeVisible();
  await expect(parcel(page, "Refund Looms").getByRole("button", { name: /^Cancel/ })).toBeVisible();
  // The heading is about what still comes.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 of 2 parcels on the way");
  await expectToFit(page);
  expect(await stockOf("Refund bowl")).toBe(6);
  expect((await mailTo(buyer)).filter(({ orderId }) => orderId === ids.TWO).map(({ amountCents, by, kind }) => [kind, by, amountCents])).toEqual([["order-refund", "BUYER", 1800]]);
  expect((await mailTo(seller)).filter(({ orderId }) => orderId === ids.TWO).map(({ kind }) => kind)).toEqual(["seller-order-refund"]);
});

test("a visitor cancels from the link in their email", async ({ page }) => {
  await page.goto("/orders/refund-" + run);
  await page.getByRole("button", { name: "Cancel order" }).click();
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page.getByRole("heading", { name: "This order was cancelled" })).toBeVisible();
  await expect(page.getByText("Cancelled. You get $24.00 back.")).toBeVisible();
  expect((await mailTo(visitor)).map(({ kind, linkKey }) => [kind, linkKey])).toEqual([["order-refund", "refund-" + run]]);
});

async function giveBack(dialog: Locator, reason: string, action: string) {
  await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name: action }).click();
}

test("a seller gives back a part, and then cancels something", async ({ page }) => {
  await signIn(page, seller);
  await page.goto("/dashboard/seller/orders");
  const order = main(page).getByRole("listitem").filter({ hasText: "PART-" + run });
  const row = (title: string) => order.getByRole("group", { name: /^Parcel with/ }).filter({ hasText: title });
  // Nobody can cancel something without giving the money back.
  await expect(row("Refund mug").getByLabel("Status").getByRole("option")).toHaveText(["Paid, not started", "Being packed", "Sent", "Delivered"]);
  await row("Refund mug").getByRole("button", { name: "Cancel or give money back for Refund mug" }).click();
  const dialog = page.getByRole("dialog", { name: "Give money back for PART-" + run });
  const amount = dialog.getByLabel("Dollars back for Refund mug");
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(amount).toHaveValue("18.00");
  await expect(amount).toHaveAccessibleDescription("It’s cancelled and goes back in the shop, so don’t send it.");
  await amount.fill("18.01");
  await dialog.getByRole("button", { name: /^Give back/ }).click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAccessibleDescription("The most you can give back is $18.00.");
  await amount.fill("2.50");
  await expect(amount).toHaveAccessibleDescription("It stays in the order.");
  await dialog.getByRole("button", { name: "Give back $2.50" }).click();
  await expect(dialog.getByLabel("Reason")).toBeFocused();
  await giveBack(dialog, "See www.example.com", "Give back $2.50");
  await expect(dialog.getByLabel("Reason")).toHaveAccessibleDescription("Leave out web and email addresses.");
  await expect(dialog.getByLabel("Reason")).toBeFocused();
  await expectToFit(page);
  await giveBack(dialog, "A small crack in the glaze", "Give back $2.50");
  await expect(main(page).getByText(`The buyer of PART-${run} gets $2.50 back.`)).toBeVisible();
  await expect(order.getByText(/^You gave \$2\.50 back for this order on .*: A small crack in the glaze$/)).toBeVisible();
  await expect(row("Refund mug").getByLabel("Status")).toHaveValue("PAID");

  await row("Refund mug").getByRole("button", { name: "Cancel or give money back for Refund mug" }).click();
  await expect(amount).toHaveValue("15.50");
  // Without anything left to send, the buyer gets the delivery back as well.
  const delivery = dialog.getByRole("checkbox", { name: "Delivery" });
  await dialog.getByRole("checkbox", { name: "Refund bowl" }).check();
  await expect(delivery).toBeChecked();
  await delivery.uncheck();
  await giveBack(dialog, "We ran out of them", "Give back $33.50");
  await expect(dialog.getByRole("alert")).toHaveText("Nothing of this order will be sent now, so give the delivery money back too.");
  await delivery.check();
  await dialog.getByRole("checkbox", { name: "Refund mug" }).uncheck();
  await expect(delivery).not.toBeChecked();

  // The answer gets lost on the way back, so they press again. The buyer still gets it once.
  await page.route("**/refunds", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await dialog.getByRole("button", { name: "Give back $18.00" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByRole("button", { name: "Give back $18.00" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(main(page).getByRole("alert")).toHaveText("This order has just changed. Look at it again before you decide.");
  await expect(row("Refund bowl").getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(row("Refund bowl").getByLabel("Status")).toHaveCount(0);
  // There is still money to give back for the mug, but not for this.
  await expect(row("Refund bowl").getByRole("button", { name: /money back/ })).toHaveCount(0);
  await expect(row("Refund mug").getByRole("button", { name: /money back/ })).toBeVisible();
  expect(await db.refund.count({ where: { orderId: ids.PART } })).toBe(2);

  // The buyer cancels the mug while this page is open. Saving says so, and shows it.
  await db.orderItem.updateMany({ where: { orderId: ids.PART, productTitle: "Refund mug" }, data: { sellerFulfillmentStatus: "CANCELLED" } });
  await row("Refund mug").getByLabel("Status").selectOption("PROCESSING");
  await row("Refund mug").getByRole("button", { name: "Save" }).click();
  await expect(main(page).getByRole("alert")).toHaveText("“Refund mug” was cancelled or refunded, so please don’t send it.");
  await expect(row("Refund mug").getByLabel("Status")).toHaveCount(0);
  await expectToFit(page);
  expect((await mailTo(buyer)).filter(({ orderId }) => orderId === ids.PART).map(({ amountCents, items, reason }) => [amountCents, items.length, reason]).sort()).toEqual([[1800, 1, "We ran out of them"], [250, 0, "A small crack in the glaze"]]);
});

test("an administrator finds an order, refunds it, and settles what the bank refused", async ({ page }) => {
  await signIn(page, adminId + "@example.invalid");
  await page.goto("/dashboard/admin");
  await page.getByRole("link", { name: /^Orders/ }).click();
  await page.getByRole("searchbox").fill("bank-" + run);
  await page.getByRole("button", { name: "Find" }).click();
  await expect(main(page).getByText("1 order", { exact: true })).toBeVisible();
  await expectToFit(page);
  await main(page).getByRole("link", { name: "BANK-" + run }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Paid, for Bethel Buyer");
  await page.getByRole("button", { name: "Give money back for Refund Looms" }).click();
  // The whole parcel, with its delivery.
  await giveBack(page.getByRole("dialog"), "The stall has closed", "Give back $24.00");
  await expect(main(page).getByText("The buyer gets $24.00 back.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cancelled, for Bethel Buyer");
  await expect(page.getByText("The bank refused it, so the buyer still waits for this money.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Give money back/ })).toHaveCount(0);
  await expectToFit(page);

  // The front page has whoever waits longest first, and this one is from just now.
  await db.refund.updateMany({ where: { orderId: ids.BANK }, data: { createdAt: day(-400) } });
  await page.goto("/dashboard/admin");
  await main(page).getByRole("listitem").filter({ hasText: "Their bank refused it. Order BANK-" + run }).getByRole("link", { name: "Review $24.00 for Bethel Buyer" }).click();
  await page.getByRole("button", { name: "Send it again" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Send it again" }).click();
  await expect(main(page).getByText("We asked Stripe to send it again.")).toBeVisible();
  await expect(page.getByRole("complementary").getByText("Sent.")).toBeVisible();

  // Stripe keeps saying no to this one. We go on trying, unless the buyer got the money some other way.
  await db.refund.create({ data: { orderId: ids.VISIT, storeId: (await db.orderItem.findFirstOrThrow({ where: { orderId: ids.VISIT } })).storeId, decidedBy: "ADMIN", reason: "Another example", amountCents: 100, attempts: 3, attemptedAt: day(-1) } });
  await page.goto("/dashboard/admin/orders?refunds=stuck&search=" + run);
  await main(page).getByRole("link", { name: "VISIT-" + run }).click();
  await expect(page.getByText("Not sent yet. We try again every 10 minutes.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send it again" })).toHaveCount(0);
  await page.getByRole("button", { name: "The buyer has it" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "The buyer has it" }).click();
  await expect(main(page).getByText("Saved. The buyer has this money.")).toBeVisible();
  await page.goto("/dashboard/admin/orders?refunds=stuck&search=" + run);
  await expect(page.getByRole("heading", { name: "Every refund got through" })).toBeVisible();
  await page.goto("/dashboard/admin/orders/unknown");
  await expect(page.getByRole("heading", { name: "We couldn’t find that order" })).toBeVisible();
});
