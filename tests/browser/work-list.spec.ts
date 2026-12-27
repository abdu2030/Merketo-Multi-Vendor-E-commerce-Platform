import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const short = run.slice(0, 8);
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const buyer = `work-buyer-${run}@example.invalid`;
const stall = "Harar Weaves " + short;
// Longer ago than anything in the other tests, so these are at the top of the list.
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
let orderId: string;
let buyerId: string;
let storeId: string;
let basketId: string;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Work " + run, slug: "work-" + run } });
  buyerId = (await db.user.create({ data: { email: buyer, fullName: "Bethel Buyer", passwordHash } })).id;
  const product = { description: "Woven by hand.", priceCents: 4200, stockQuantity: 2, categoryId };
  const { sellerProfile } = await db.user.create({ data: { email: "maker-" + buyer, fullName: "Selam Maker", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: stall, slug: "work-" + run, description: "Fixture", status: "APPROVED",
      products: { create: [{ ...product, title: "Coiled basket " + short, slug: "basket-" + run, status: "PENDING_REVIEW", updatedAt: daysAgo(480) }, { ...product, title: "Blue rug " + short, slug: "rug-" + run, status: "APPROVED" }] } } } } } },
    include: { sellerProfile: { include: { store: { include: { products: { orderBy: { status: "asc" } } } } } } } });
  const store = sellerProfile!.store!;
  storeId = store.id;
  const [basket, rug] = store.products;
  basketId = basket.id;
  orderId = (await db.order.create({ data: { orderNumber: "WORK-" + run, buyerId, status: "DELIVERED", subtotalCents: 4200, totalCents: 4200, shippingAddress: { line1: "Test Street 1", city: "Addis Ababa", country: "ET" },
    items: { create: { productId: rug.id, storeId, productTitle: rug.title, unitPriceCents: 4200, quantity: 1, totalCents: 4200, paidCents: 4200, sellerFulfillmentStatus: "DELIVERED" } },
    payment: { create: { providerRef: "cs_paid_" + randomUUID(), amountCents: 4200, status: "PAID" } } } })).id;
  const { id: itemId } = await db.orderItem.findFirstOrThrow({ where: { orderId } });
  await db.orderReturn.create({ data: { orderId, storeId, reason: "NOT_AS_SHOWN", createdAt: daysAgo(470), items: { create: { orderItemId: itemId, quantity: 1, amountCents: 4200 } } } });
  await db.review.create({ data: { productId: rug.id, buyerId, rating: 1, comment: "Not my colour, " + short, reports: { create: { reason: "NOT_ABOUT_IT", createdAt: daysAgo(460) } } } });
  await db.sellerApplication.create({ data: { userId: buyerId, storeName: "Kiln " + short, storeDescription: "Cups made by hand.", phone: "+000 555 0100", address: "14 Demo Road", createdAt: daysAgo(490) } });
  await db.payment.create({ data: { providerRef: "cs_lost_" + run, amountCents: 3300, status: "PAID", refundReason: "Sold out: Mug", refundRef: "re_" + run, createdAt: daysAgo(500),
    checkoutSnapshot: { contact: { fullName: "Vera Visitor " + short, email: "visitor-" + buyer } } } });
  await db.payout.create({ data: { storeId, dueOn: daysAgo(450), amountCents: 5900, status: "FAILED" } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN" },
    create: { id: adminId, email: adminId + "@example.invalid", fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
});
test.afterAll(async () => {
  // Nobody should find these at the top of the list in another test.
  await db.sellerApplication.deleteMany({ where: { userId: buyerId } });
  await db.orderReturn.deleteMany({ where: { orderId } });
  await db.payment.deleteMany({ where: { providerRef: "cs_lost_" + run } });
  await db.payout.deleteMany({ where: { storeId } });
  await db.product.updateMany({ where: { storeId }, data: { status: "DRAFT" } });
  await db.reviewReport.deleteMany({ where: { review: { buyerId } } });
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const rows = (page: Page) => main(page).getByRole("listitem");
const today = "/dashboard/admin";

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("dialog")].some((element) => element.scrollWidth > element.clientWidth))).toBe(false);
  await page.setViewportSize({ width: 1280, height: 900 });
}

test.beforeEach(async ({ page }) => {
  // The code of the test before this one can still be the newest.
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminId + "@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("an administrator works through everything that waits, from whoever has waited longest", async ({ page }) => {
  await page.goto(today);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^\d+ decisions waiting$/);
  await expect(rows(page).nth(0)).toContainText(`$33.00 for Vera Visitor ${short}They paid, but we couldn’t make their order. Their bank refused the refund.Waiting 500 days`);
  await expect(rows(page).nth(1)).toContainText(`Stall applicationKiln ${short}Bethel Buyer wants to open this stall.Waiting 490 days`);
  await expect(rows(page).nth(2)).toContainText(`ProductCoiled basket ${short}From ${stall}.`);
  await expect(rows(page).nth(3)).toContainText(`ReturnBethel Buyer and ${stall}The stall hasn’t answered the buyer yet. Order WORK-${run}.`);
  await expect(rows(page).nth(4)).toContainText(`Reported reviewBlue rug ${short}`);
  await expect(rows(page).nth(5)).toContainText(`Payout$59.00 for ${stall}It didn’t get to them.`);
  await expectToFit(page);

  // Each line leads straight to where someone decides about it.
  await page.getByRole("link", { name: `Review $33.00 for Vera Visitor ${short}` }).press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Stuck payments" })).toBeVisible();
  const payment = rows(page).filter({ hasText: "Vera Visitor " + short });
  await expect(payment).toContainText("Sold out: Mug");
  await expect(payment).toContainText("re_" + run);
  await expectToFit(page);
  await payment.getByRole("button", { name: /^The buyer has it/ }).click();
  await expectToFit(page);
  await page.getByRole("dialog", { name: `Vera Visitor ${short} has $33.00 back?` }).getByRole("button", { name: "The buyer has it" }).click();
  await expect(page.getByText("Saved. The buyer has this money.")).toBeVisible();
  await expect(payment).toHaveCount(0);

  await page.goto(today);
  await page.getByRole("link", { name: "Review Kiln " + short }).click();
  await page.getByRole("dialog", { name: "Kiln " + short }).getByRole("button", { name: "Turn down" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Send us a photo of your work first.");
  await page.getByRole("dialog").getByRole("button", { name: "Turn down" }).click();
  await expect(page.getByText(`Kiln ${short} wasn’t accepted.`)).toBeVisible();
  await page.reload();
  await expect(page.getByText("Someone has already decided about that application.")).toBeVisible();

  await page.goto(today);
  await expect(main(page)).not.toContainText("Kiln " + short);
  await page.getByRole("link", { name: "Review Coiled basket " + short }).click();
  await page.getByRole("dialog", { name: "Coiled basket " + short }).getByRole("button", { name: "Approve" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(`Coiled basket ${short} is in the shop.`)).toBeVisible();
  expect((await db.product.findUniqueOrThrow({ where: { id: basketId } })).status).toBe("APPROVED");
  await page.reload();
  await expect(page.getByText("Someone has already decided about that product, or the stall took it back.")).toBeVisible();

  await page.goto(today);
  await page.getByRole("link", { name: "Review Blue rug " + short }).click();
  await expect(main(page).getByRole("article")).toHaveCount(1);
  await expect(main(page).getByRole("article")).toContainText("Not my colour, " + short);
  await expectToFit(page);
  await page.getByRole("button", { name: /^Keep it/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Yes, keep it" }).click();
  await expect(page.getByRole("heading", { name: "Nobody has to look at this review" })).toBeVisible();
  await page.getByRole("link", { name: "See every reported review" }).click();
  await expect(page.getByRole("button", { name: /^Reported/ })).toHaveAttribute("aria-pressed", "true");

  await page.goto(today);
  await page.getByRole("link", { name: `Review Bethel Buyer and ${stall}` }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Returns" })).toBeFocused();
});

test("an administrator looks at one kind, and still does after going back", async ({ page }) => {
  await db.sellerApplication.createMany({ data: Array.from({ length: 25 }, (_, index) => ({ userId: buyerId, storeName: `Many ${index} ${short}`, storeDescription: "Fixture", phone: "1", address: "1", createdAt: daysAgo(600 - index) })) });
  await page.goto(today);
  await expect(rows(page)).toHaveCount(20);
  await expect(rows(page).first()).toContainText("Many 0 " + short);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(main(page).getByRole("heading", { name: "Many 24 " + short })).toBeVisible();

  await page.getByRole("link", { name: /^Money \(\d+\)$/ }).click();
  await expect(page).toHaveURL(/\?show=money$/);
  await expect(page.getByRole("link", { name: /^Money/ })).toHaveAttribute("aria-current", "page");
  await expect(rows(page).filter({ hasText: "Stall application" })).toHaveCount(0);
  await expect(main(page).getByText("Many 0 " + short)).toHaveCount(0);
  await page.getByRole("link", { name: `Review $59.00 for ${stall}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Payouts" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("link", { name: /^Money/ })).toHaveAttribute("aria-current", "page");
  await expect(rows(page).filter({ hasText: "Stall application" })).toHaveCount(0);
  await expectToFit(page);

  // Another kind that doesn't load never shows what was there before under its own name.
  await expect(rows(page)).not.toHaveCount(0);
  await page.route(api + "/admin/work*", (route) => route.abort());
  await page.getByRole("link", { name: /^Stall applications \(\d+\)$/ }).click();
  await expect(main(page).getByRole("alert")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await page.unroute(api + "/admin/work*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(rows(page).first()).toContainText("Many 0 " + short);
});

test("the front page says when nothing waits, and when it can't know", async ({ page }) => {
  await page.route(api + "/admin/work*", (route) => route.abort());
  await page.goto(today);
  await expect(main(page).getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

  await page.unroute(api + "/admin/work*");
  const none = { stuckRefunds: 0, stuckPayments: 0, waitingReturns: 0, reportedReviews: 0, reportedChats: 0, unsentPayouts: 0, payoutTasks: 0, pendingApprovals: { sellerApplications: 0, products: 0, total: 0 } };
  for (const [path, change] of [["/admin/work*", { items: [], hasMore: false }], ["/admin/dashboard/stats", none]] as const) {
    await page.route(api + path, async (route) => {
      const response = await route.fetch();
      const { data, ...rest } = await response.json();
      await route.fulfill({ response, json: { ...rest, data: { ...data, ...change } } });
    });
  }
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Nothing is waiting for you" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "You’re all caught up" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "What to show" })).toHaveCount(0);
  await expectToFit(page);
});
