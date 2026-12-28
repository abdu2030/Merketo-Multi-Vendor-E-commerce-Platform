import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const seller = `packing-seller-${run}@example.invalid`;
const day = (days: number) => new Date(new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10));
let ids: Record<"soon" | "later" | "done", string>;

test.beforeAll(async () => {
  const { id: categoryId } = await db.category.create({ data: { name: "Packed " + run, slug: "packed-" + run } });
  const { id: userId } = await db.user.create({ data: { email: seller, fullName: "Tigist Packer", passwordHash: await hash(password, 8), role: "SELLER" } });
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { userId, status: "APPROVED" } });
  const { id: storeId } = await db.store.create({ data: { sellerProfileId, name: "Packed Pots", slug: "packed-" + run, description: "Fixture", status: "APPROVED" } });
  const { id: productId } = await db.product.create({ data: { storeId, categoryId, title: "Packed mug", slug: "packed-mug-" + run, description: "Fixture", priceCents: 2345, stockQuantity: 9, status: "APPROVED" } });
  const order = async (orderNumber: string, contactName: string, sendIn: number, things: { productTitle: string; quantity?: number; optionLabel?: string; sellerFulfillmentStatus?: "SHIPPED" | "CANCELLED" | "DELIVERED"; trackingNumber?: string }[]) =>
    (await db.order.create({ data: { orderNumber: orderNumber + "-" + run, linkKey: randomUUID(), status: "PAID", contactName, contactEmail: "packed-" + run + "@example.invalid", subtotalCents: 2345, totalCents: 2345,
      shippingAddress: { label: "Mum’s house", line1: "12 Bole Road", line2: "Second floor", city: "Addis Ababa", country: "ET", phone: "+251 911 000000" },
      deliveries: { create: { storeId, priceCents: 600, sendBy: day(sendIn), arrivesFrom: day(sendIn + 1), arrivesTo: day(sendIn + 3) } },
      items: { create: things.map((thing, index) => ({ productId, storeId, unitPriceCents: 2345, quantity: 1, totalCents: 2345, sellerFulfillmentStatus: "PAID" as const, createdAt: new Date(Date.now() + index), ...thing })) } } })).id;
  ids = {
    later: await order("LATER", "Lidya Later", 5, [{ productTitle: "Later vase" }]),
    soon: await order("SOON", "Sara Soon", 1, [
      { productTitle: "Packed mug", optionLabel: "Colour: Blue", quantity: 2 }, { productTitle: "Packed bowl" },
      { productTitle: "Sent plate", sellerFulfillmentStatus: "SHIPPED", trackingNumber: "JD9" }, { productTitle: "Cancelled jug", sellerFulfillmentStatus: "CANCELLED" }]),
    done: await order("DONE", "Dawit Done", -5, [{ productTitle: "Old pot", sellerFulfillmentStatus: "DELIVERED" }])
  };
});
test.afterAll(() => db.$disconnect());

const main = (page: Page) => page.getByRole("main");
const slips = (page: Page) => main(page).getByRole("article");

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(seller);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("a seller prints the slip of one order, and goes on to its tracking number", async ({ page }) => {
  await page.goto("/dashboard/seller");
  await main(page).getByRole("link", { name: "Packing slip for order SOON-" + run }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Packing slip" })).toBeVisible();
  await expect(page).toHaveTitle("Packing slip SOON-" + run);
  await expect(slips(page)).toHaveCount(1);
  for (const text of ["Packed Pots", "SOON-" + run, "Sara Soon", "12 Bole Road", "Second floor", "+251 911 000000", "3 items in this parcel", "In another parcel: 1 × Sent plate"]) {
    await expect(slips(page).getByText(text, { exact: true })).toBeVisible();
  }
  await expect(slips(page).getByRole("row")).toHaveText([/Quantity/, /^2Packed mugColour: Blue$/, /^1Packed bowl$/]);
  // What was cancelled doesn't go in, the buyer's name for the address is theirs, and a gift has no price.
  await expect(slips(page)).not.toContainText(/Cancelled jug|Mum’s house|\$|23\.45/);

  // The bowl isn't ready, so it follows in another parcel. A parcel with nothing in it makes no sense.
  const choice = slips(page).getByRole("group", { name: "What goes in this parcel?" });
  await choice.getByRole("checkbox", { name: "Packed bowl" }).uncheck();
  await expect(slips(page).getByRole("row")).toHaveText([/Quantity/, /^2Packed mugColour: Blue$/]);
  await expect(slips(page).getByText("2 items in this parcel", { exact: true })).toBeVisible();
  await expect(slips(page).getByText("In another parcel: 1 × Packed bowl, 1 × Sent plate", { exact: true })).toBeVisible();
  await choice.getByRole("checkbox", { name: "Packed mug, Colour: Blue × 2" }).click();
  await expect(choice.getByRole("checkbox", { name: "Packed mug, Colour: Blue × 2" })).toBeChecked();

  // The menu, the buttons and the links stay off the paper.
  await page.emulateMedia({ media: "print" });
  for (const gone of [page.getByRole("banner"), page.getByRole("navigation"), page.getByRole("button"), page.getByRole("checkbox"), page.getByRole("link"), page.getByRole("heading", { level: 1 })]) await expect(gone).toHaveCount(0);
  await expect(slips(page).getByText("Sara Soon")).toBeVisible();
  // When it was due is between the stall and us.
  await expect(slips(page).getByText("Due tomorrow")).toBeHidden();
  await page.emulateMedia({ media: null });
  await expect(slips(page).getByText("Due tomorrow")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.evaluate(() => (window.print = () => (document.body.dataset.printed = "yes")));
  await page.getByRole("button", { name: "Print" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");
  await page.getByRole("link", { name: "Enter the tracking number for SOON-" + run }).click();
  await expect(main(page).getByRole("listitem").filter({ hasText: "SOON-" + run })).toBeFocused();
});

test("a seller prints every slip at once, the most urgent first", async ({ page }) => {
  await page.goto("/dashboard/seller/orders");
  await main(page).getByRole("link", { name: "Print all packing slips" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "2 packing slips" })).toBeVisible();
  await expect(slips(page)).toHaveText([/Sara Soon.*Packed mug/, /Lidya Later.*Later vase/]);
  // Each starts on its own page.
  const file = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  expect(file.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
});

test("an order that has arrived has no slip any more, and one on its way can be printed again", async ({ page }) => {
  await page.goto("/dashboard/seller/orders");
  await expect(main(page).getByRole("listitem").filter({ hasText: "DONE-" + run }).getByRole("link", { name: /^Packing slip/ })).toHaveCount(0);
  await page.goto("/dashboard/seller/orders/packing-slips?order=" + ids.done);
  await expect(page.getByRole("heading", { level: 1, name: "There’s nothing to pack for this order" })).toBeVisible();

  await db.orderItem.updateMany({ where: { orderId: ids.later }, data: { sellerFulfillmentStatus: "SHIPPED", courier: "DHL", trackingNumber: "JD7" } });
  await page.goto("/dashboard/seller/orders/packing-slips?order=" + ids.later);
  await expect(slips(page).getByText("JD7", { exact: true })).toBeVisible();
  await expect(main(page).getByText(/^Due/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "See the order LATER-" + run })).toBeVisible();
});

test("when the orders can't be loaded, the page says so and tries again", async ({ page }) => {
  await page.route("**/api/seller/orders", (route) => route.abort());
  await page.goto("/dashboard/seller/orders/packing-slips");
  await expect(main(page).getByRole("alert")).toBeVisible();
  await page.unroute("**/api/seller/orders");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(slips(page).first()).toBeVisible();
});
