import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { findBarriers } = require("./axe.cjs");
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const buyer = `past-buyer-${run}@example.invalid`;
const linkKey = "past-" + run;
const day = (days: number) => new Date(new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10));
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Past " + run, slug: "past-" + run } });
  const { sellerProfile } = await db.user.create({ data: { email: "seller-" + buyer, fullName: "Sela Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Past Pots", slug: "past-pots-" + run, description: "Fixture", status: "APPROVED" } } } } }, include: { sellerProfile: { include: { store: true } } } });
  const storeId = sellerProfile!.store!.id;
  const product = (title: string, stockQuantity: number) =>
    db.product.create({ data: { storeId, categoryId, title, slug: `${title.toLowerCase().replace(" ", "-")}-${run}`, description: "Fixture", priceCents: 2000, stockQuantity, status: "APPROVED" } });
  const [mug, bowl, vase] = [await product("Past mug", 5), await product("Past bowl", 2), await product("Past vase", 0)];
  const { id: buyerId } = await db.user.create({ data: { email: buyer, fullName: "Bethel Buyer", passwordHash } });

  const order = async (name: string, who: object, things: [typeof mug, number][], status: "PAID" | "PENDING" = "PAID") => {
    const subtotalCents = things.reduce((total, [, quantity]) => total + quantity * 2000, 0);
    const { id } = await db.order.create({ data: { orderNumber: `${name}-${run.slice(0, 8)}`, ...who, status, subtotalCents, shippingCents: 600, discountCents: 1000, discountCode: "TEN", taxCents: 300, taxBasisPoints: 1500, totalCents: subtotalCents - 100,
      shippingAddress: { label: "Home", line1: "12 Demo Street", city: "Addis Ababa", country: "Ethiopia" },
      items: { create: things.map(([{ id: productId, title }, quantity], index) => ({ productId, storeId, productTitle: title, optionLabel: null, unitPriceCents: 2000, quantity, totalCents: quantity * 2000, sellerFulfillmentStatus: "DELIVERED" as const, createdAt: new Date(Date.now() + index) })) },
      deliveries: { create: { storeId, priceCents: 600, sendBy: day(1), arrivesFrom: day(3), arrivesTo: day(5) } },
      payment: { create: { providerRef: "cs_paid_" + randomUUID(), amountCents: subtotalCents - 100, currency: "USD", status } } } });
    ids[name] = id;
  };
  await order("ALL", { buyerId }, [[mug, 2], [bowl, 5], [vase, 1]]);
  await order("NONE", { buyerId }, [[vase, 1]]);
  await order("UNPAID", { buyerId }, [[mug, 1]], "PENDING");
  await order("BACK", { buyerId }, [[mug, 1]]);
  await db.payment.update({ where: { orderId: ids.BACK }, data: { status: "REFUNDED" } });
  await order("VISIT", { linkKey, contactName: "Vera Visitor", contactEmail: "visitor-" + buyer }, [[mug, 1]]);
  await db.refund.create({ data: { orderId: ids.ALL, storeId, decidedBy: "SELLER", reason: "One was chipped", amountCents: 500, status: "SENT", sentAt: new Date() } });
});
test.afterAll(() => db.$disconnect());

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function openOrder(page: Page, name: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(buyer);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/orders/" + ids[name]);
  await expect(page.getByRole("heading", { name: "Payment" })).toBeVisible();
}

test("a receipt has everything that was paid, and only that goes on paper", async ({ page }) => {
  await openOrder(page, "ALL");
  await page.getByRole("link", { name: "Receipt" }).click();
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Receipt" })).toBeVisible();
  for (const text of ["Bethel Buyer", "12 Demo Street", "Addis Ababa", "Ethiopia", "Discount, TEN", "−$10.00", "Tax, 15%", "$3.00", "$159.00", "One was chipped", "$5.00"]) {
    await expect(main.getByText(text).last()).toBeVisible();
  }
  const table = main.getByRole("table", { name: "Past Pots" });
  await expect(table.getByRole("row")).toHaveText(["ItemQuantityEachTotal", "Past mug2$20.00$40.00", "Past bowl5$20.00$100.00", "Past vase1$20.00$20.00", "Delivery$6.00"]);
  await expect(page).toHaveTitle("Receipt ALL-" + run.slice(0, 8));
  expect(await findBarriers(page)).toEqual([]);
  await expectToFit(page);

  await page.evaluate(() => { window.print = () => { document.body.dataset.printed = "yes"; }; });
  await page.getByRole("button", { name: "Print or save" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");

  await page.emulateMedia({ media: "print" });
  for (const hidden of [page.getByRole("banner"), page.getByRole("contentinfo"), page.getByRole("navigation", { name: "Your account" }), page.getByRole("button", { name: "Print or save" })]) {
    await expect(hidden).toBeHidden();
  }
  // The receipt takes the whole sheet, not the narrow column that the menu left behind.
  expect((await table.boundingBox())!.width).toBeGreaterThan(1000);
  await page.emulateMedia({ media: "screen" });

  await main.getByRole("link", { name: "Back to the order" }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/orders/${ids.ALL}$`));
  await expect(page.getByRole("link", { name: "Receipt" })).toBeVisible();
  await expect(page).toHaveTitle("Your order | Velabro");
});

test("an order that was paid back still has a receipt", async ({ page }) => {
  await openOrder(page, "BACK");
  await page.getByRole("link", { name: "Receipt" }).click();
  await expect(page.getByRole("heading", { name: "Receipt", exact: true })).toBeVisible();
});

test("an order that nobody paid for has no receipt", async ({ page }) => {
  await openOrder(page, "UNPAID");
  await expect(page.getByRole("link", { name: "Receipt" })).toHaveCount(0);
  await page.goto(`/dashboard/orders/${ids.UNPAID}/receipt`);
  await expect(page.getByRole("heading", { name: "There’s no receipt for this order" })).toBeVisible();
});

test("buying again fills the cart with what is left and says what isn't", async ({ page }) => {
  await openOrder(page, "ALL");
  await page.getByRole("button", { name: "Buy again" }).click();
  await expect(page.getByText("What we still have is in your cart, at today’s prices.")).toBeVisible();
  await expect(page.getByText("Past bowl: only 2 of 5 left.")).toBeVisible();
  await expect(page.getByText("Past vase is sold out.")).toBeVisible();
  await expectToFit(page);
  await expect(page.getByRole("link", { name: "Cart (4)" })).toBeVisible();

  await page.getByRole("button", { name: "Buy again" }).click();
  await expect(page.getByText("What we still have is in your cart, at today’s prices.")).toBeVisible();
  await page.getByRole("link", { name: "Go to your cart" }).click();
  await expect(page.getByRole("heading", { name: "Cart", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Cart (4)" })).toBeVisible();
  expect((await db.cartItem.findMany({ where: { cart: { user: { email: buyer } } }, include: { product: true } })).map(({ product, quantity }) => [product.title, quantity]).sort())
    .toEqual([["Past bowl", 2], ["Past mug", 2]]);

  await page.goto("/dashboard/orders/" + ids.NONE);
  await page.getByRole("button", { name: "Buy again" }).click();
  await expect(page.getByText("You can’t buy any of this right now.")).toBeVisible();
});

test("someone without an account gets a receipt from the link in their email", async ({ page }) => {
  await page.goto("/orders/" + linkKey);
  await page.getByRole("link", { name: "Receipt" }).click();
  await expect(page.getByRole("heading", { name: "Receipt" })).toBeVisible();
  await expect(page.getByText("Vera Visitor")).toBeVisible();
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  await expectToFit(page);

  // Whoever has the address of this page can open the order, and browsers print it on the paper.
  await page.evaluate(() => window.addEventListener("beforeprint", () => { document.body.dataset.printed = window.location.pathname; }));
  await page.pdf();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "/");
  await expect(page).toHaveURL(new RegExp(`/orders/${linkKey}/receipt$`));
  await page.getByRole("link", { name: "Back to the order" }).click();
  await expect(page).toHaveURL(new RegExp(`/orders/${linkKey}$`));
});

test("someone without an account buys again from the link in their email", async ({ page }) => {
  await page.goto("/orders/" + linkKey);
  await page.getByRole("button", { name: "Buy again" }).click();
  await expect(page.getByText("It’s all in your cart, at today’s prices.")).toBeVisible();
  await page.getByRole("link", { name: "Go to your cart" }).click();
  await expect(page.getByText("Past mug").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Cart (1)" })).toBeVisible();
});
