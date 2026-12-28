import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { Queue } from "bullmq";
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const emails = new Queue("emails", { connection: { host: "127.0.0.1", port: 16387 }, prefix: "marketobrowser" });
const run = randomUUID();
const password = randomUUID();
const seller = `tracking-seller-${run}@example.invalid`;
const visitor = `tracking-visitor-${run}@example.invalid`;
const changing = `tracking-changing-${run}@example.invalid`;
const linkKey = "tracking-" + run;
const day = (days: number) => new Date(new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10));

// The buyer follows what the seller sends in the first test.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const { id: categoryId } = await db.category.create({ data: { name: "Tracked " + run, slug: "tracked-" + run } });
  const list = (title: string) => ({ title, slug: title.toLowerCase().replace(" ", "-") + "-" + run, description: "Fixture", priceCents: 2500, stockQuantity: 9, status: "APPROVED" as const, categoryId });
  const { sellerProfile } = await db.user.create({ data: { email: seller, fullName: "Tigist Sender", passwordHash: await hash(password, 8), role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Tracked Pots", slug: "tracked-" + run, description: "Fixture", status: "APPROVED", products: { create: [list("Sent mug"), list("Sent bowl")] } } } } } },
    include: { sellerProfile: { include: { store: { include: { products: { orderBy: { id: "asc" } } } } } } } });
  const { id: storeId, products } = sellerProfile!.store!;
  const order = (orderNumber: string, key: string, placedAt: Date, titles = products.map(({ title }) => title), contactEmail = visitor) => db.order.create({ data: { orderNumber, linkKey: key, placedAt, status: "PAID", contactName: "Vera Visitor", contactEmail, subtotalCents: 5000, totalCents: 5000,
    shippingAddress: { line1: "Visitor Street 1", city: "Addis Ababa", country: "ET" },
    deliveries: { create: { storeId, priceCents: 0, sendBy: day(1), arrivesFrom: day(3), arrivesTo: day(5) } },
    items: { create: titles.map((title, index) => ({ productId: products[0].id, storeId, productTitle: title, createdAt: new Date(Date.now() + index), unitPriceCents: 2500, quantity: 1, totalCents: 2500, sellerFulfillmentStatus: "PAID" as const })) } } });
  await order("TRACK-" + run, linkKey, day(0));
  await order("CHANGE-" + run, "change-" + run, day(-1), ["First cup", "Second cup", "Third cup"], changing);
  await db.order.create({ data: { orderNumber: "OLDER-" + run, linkKey: "older-" + run, placedAt: day(-40), status: "DELIVERED", contactName: "Vera Visitor", contactEmail: visitor, subtotalCents: 0, totalCents: 0, shippingAddress: {} } });
});
test.afterAll(async () => {
  await emails.close();
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const parcels = (page: Page) => page.getByRole("region", { name: "Parcel from Tracked Pots" });
// The queue lists what it sent last, or tries again last, at the end. We want them in the order in which they came in.
const mailTo = async (address: string, kind: string) => (await emails.getJobs()).filter(({ data }) => data.to === address && data.kind === kind).sort((a, b) => a.timestamp - b.timestamp).map(({ data }) => data);

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function openOrders(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(seller);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/seller/orders");
}

test("a seller says who brings a parcel, and the buyer can follow it", async ({ page, browser }) => {
  const buyer = await (await browser.newContext()).newPage();
  await buyer.goto("/orders/" + linkKey);
  await expect(parcels(buyer)).toHaveCount(1);
  await expect(parcels(buyer).getByText(/^To be sent by \d/)).toBeVisible();
  await expect(buyer.getByRole("link", { name: /^Track parcel/ })).toHaveCount(0);

  await openOrders(page);
  const parcelsOf = main(page).getByRole("listitem").filter({ hasText: "TRACK-" + run }).getByRole("group", { name: /^Parcel with/ });
  const parcel = (title: string) => parcelsOf.filter({ hasText: title });
  // Everything that is still at the stall leaves in one parcel, unless the seller says otherwise.
  await expect(parcelsOf).toHaveCount(1);
  const together = parcel("Sent mug");
  await expect(together.getByLabel("Status")).toHaveValue("PAID");
  await expect(together.getByLabel("Courier")).toHaveCount(0);
  // Being packed is about all of it, so there is nothing to choose.
  await together.getByLabel("Status").selectOption("PROCESSING");
  await expect(together.getByRole("checkbox")).toHaveCount(0);
  await together.getByLabel("Status").selectOption("SHIPPED");
  await together.getByRole("button", { name: "Save and tell the buyer" }).click();
  // It says what is missing beside each field, and starts with the first one.
  await expect(together.getByLabel("Courier")).toBeFocused();
  await expect(together.getByLabel("Courier")).toHaveAccessibleDescription("Choose who brings the parcel.");
  await expect(together.getByLabel("Tracking number")).toHaveAccessibleDescription(/^Enter the number/);
  await together.getByLabel("Courier").selectOption("DHL");
  await together.getByLabel("Tracking number").fill(" JD 014 ");
  await expectToFit(page);
  await together.getByRole("button", { name: "Save" }).click();
  await expect(main(page).getByRole("status")).toHaveText(`Saved. The buyer of TRACK-${run} gets an email with the tracking number.`);
  await expect(together.getByText(/^Sent \d/)).toBeVisible();
  await expect(together.getByRole("button", { name: "Save" })).toBeDisabled();
  await buyer.reload();
  await expect(buyer.getByRole("heading", { name: "Your parcel is on the way" })).toBeVisible();
  await expect(parcels(buyer)).toHaveCount(1);
  const news = async () => (await mailTo(visitor, "shipping-update")).map(({ courier, isCorrection, items, trackingPage }) => [[...items].sort(), courier, isCorrection, Boolean(trackingPage)]);
  expect(await news()).toEqual([[["1 × Sent bowl", "1 × Sent mug"], "DHL", false, true]]);

  // The bowl went with somebody else after all, so the number is only about the mug.
  await together.getByLabel("Courier").selectOption("Another courier");
  const inParcel = together.getByRole("group", { name: "In this parcel" });
  await inParcel.getByRole("checkbox", { name: "Sent mug" }).uncheck();
  await inParcel.getByRole("checkbox", { name: "Sent bowl" }).uncheck();
  await together.getByRole("button", { name: "Save" }).click();
  await expect(together.getByLabel("Name of the courier")).toBeFocused();
  await together.getByLabel("Name of the courier").fill("Zemen Express");
  await together.getByRole("button", { name: "Save" }).click();
  await expect(inParcel.getByRole("checkbox").first()).toBeFocused();
  await expect(inParcel.getByRole("checkbox").first()).toHaveAccessibleDescription("Choose at least one.");
  await inParcel.getByRole("checkbox", { name: "Sent bowl" }).check();
  await together.getByLabel("Tracking number").fill("Z-");
  await expectToFit(page);
  await together.getByRole("button", { name: "Save" }).click();
  await expect(parcelsOf).toHaveCount(2);
  const [mug, bowl] = [parcel("Sent mug"), parcel("Sent bowl")];
  await expect(mug.getByLabel("Tracking number")).toHaveValue("JD 014");
  await expect(bowl.getByLabel("Tracking number")).toHaveValue("Z-");

  // The answer to a save comes back while someone is still typing. What they typed stays.
  let answer = () => {};
  const typed = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/parcel", async (route) => {
    await typed;
    await route.continue();
  }, { times: 1 });
  await bowl.getByLabel("Tracking number").fill("Z-8");
  await bowl.getByRole("button", { name: "Save" }).click();
  await bowl.getByLabel("Tracking number").fill("Z-9");
  answer();
  await expect(bowl.getByRole("button", { name: "Save and tell the buyer" })).toBeEnabled();
  await expect(bowl.getByLabel("Tracking number")).toHaveValue("Z-9");
  await bowl.getByRole("button", { name: "Save" }).click();
  await expect(bowl.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  expect((await news()).slice(1)).toEqual(Array(3).fill([["1 × Sent bowl"], "Zemen Express", true, false]));

  await buyer.reload();
  await expect(parcels(buyer)).toHaveCount(2);
  const [first, second] = [parcels(buyer).filter({ hasText: "Sent mug" }), parcels(buyer).filter({ hasText: "Sent bowl" })];
  await expect(first.getByText("DHL, tracking number JD 014")).toBeVisible();
  const link = first.getByRole("link", { name: "Track parcel from Tracked Pots, opens in a new tab" });
  await expect(link).toHaveAttribute("href", /^https:\/\/www\.dhl\.com\/.*tracking-id=JD014&/);
  await expect(link).toHaveAttribute("rel", "noreferrer");
  await expect(first.getByRole("listitem").filter({ hasText: "On the way" })).toHaveText(/\d{1,2} \w{3,4}, \d\d:\d\d/);
  await expect(second.getByText("Zemen Express, tracking number Z-9")).toBeVisible();
  await expect(second.getByRole("link", { name: /^Track parcel/ })).toHaveCount(0);
  await expectToFit(buyer);

  await mug.getByLabel("Status").selectOption("DELIVERED");
  await mug.getByRole("button", { name: "Save and tell the buyer" }).click();
  await expect(mug.getByText(/^Delivered \d/)).toBeVisible();
  await buyer.reload();
  await expect(first.getByRole("listitem").filter({ hasText: "Delivered" })).toHaveText(/\d\d:\d\d$/);

  // A mistake is put right, and the buyer no longer sees a parcel that isn't on its way.
  await mug.getByLabel("Status").selectOption("PROCESSING");
  await expect(mug.getByLabel("Courier")).toHaveCount(0);
  await mug.getByRole("button", { name: "Save", exact: true }).click();
  await expect(mug.getByText("Being packed").first()).toBeVisible();
  await buyer.reload();
  await expect(first.getByRole("listitem").filter({ hasText: "Being packed" })).toHaveAttribute("aria-current", "step");
  await expect(buyer.getByRole("link", { name: /^Track parcel/ })).toHaveCount(0);
  await buyer.context().close();
});

test("what a seller typed stays with what is left when something is cancelled", async ({ page }) => {
  await openOrders(page);
  const order = main(page).getByRole("listitem").filter({ hasText: "CHANGE-" + run });
  const parcel = (title: string) => order.getByRole("group", { name: /^Parcel with/ }).filter({ hasText: title });
  const cancel = (productTitle: string) => db.orderItem.updateMany({ where: { productTitle, order: { orderNumber: "CHANGE-" + run } }, data: { sellerFulfillmentStatus: "CANCELLED" } });
  const alert = main(page).getByRole("alert");
  await parcel("First cup").getByLabel("Status").selectOption("SHIPPED");
  await parcel("First cup").getByLabel("Courier").selectOption("DHL");
  await parcel("First cup").getByLabel("Tracking number").fill("JD 77");
  await cancel("First cup");
  await parcel("First cup").getByRole("button", { name: "Save and tell the buyer" }).click();
  await expect(alert).toHaveText("“First cup” was cancelled or refunded, so please don’t send it.");
  await expect(parcel("First cup").getByLabel("Status")).toHaveCount(0);
  const rest = parcel("Second cup");
  await expect(rest.getByLabel("Tracking number")).toHaveValue("JD 77");
  await expect(rest.getByRole("checkbox")).toHaveCount(2);

  // The number is only about the third cup now. Without that one, it isn't about anything.
  await rest.getByRole("checkbox", { name: "Second cup" }).uncheck();
  await cancel("Third cup");
  await rest.getByRole("button", { name: "Save and tell the buyer" }).click();
  await expect(alert).toHaveText("“Third cup” was cancelled or refunded, so please don’t send it.");
  await expect(rest.getByLabel("Status")).toHaveValue("PAID");
  await expect(rest.getByRole("button", { name: "Save" })).toBeDisabled();
  expect(await mailTo(changing, "shipping-update")).toEqual([]);

  await rest.getByLabel("Status").selectOption("SHIPPED");
  await rest.getByLabel("Courier").selectOption("DHL");
  await rest.getByLabel("Tracking number").fill("JD 78");
  await rest.getByRole("button", { name: "Save and tell the buyer" }).click();
  await expect(rest.getByText(/^Sent \d/)).toBeVisible();
  expect((await mailTo(changing, "shipping-update")).map(({ items, trackingNumber }) => [items, trackingNumber])).toEqual([[["1 × Second cup"], "JD 78"]]);
});

test("someone without an account gets the links to their orders again", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Track an order" }).click();
  await expect(page.getByRole("heading", { name: "Track an order" })).toBeVisible();
  await expectToFit(page);
  await page.getByRole("button", { name: "Send me the link" }).click();
  await expect(page.getByLabel("Email")).toBeFocused();
  await page.getByLabel("Email").fill(visitor.toUpperCase());
  await page.getByRole("button", { name: "Send me the link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeFocused();
  const [sent, ...others] = await mailTo(visitor, "order-links");
  expect(others).toEqual([]);
  expect(sent.orders.map(({ linkKey }: { linkKey: string }) => linkKey)).toEqual([linkKey, "older-" + run]);

  // A stranger's address gets the same answer, and no email.
  const answer = (await main(page).innerText()).replace(visitor.toUpperCase(), "");
  const stranger = `nobody-${run}@example.invalid`;
  await page.goto("/orders/lost");
  await page.getByRole("link", { name: "Send me the link again" }).click();
  await page.getByLabel("Email").fill(stranger);
  await page.getByRole("button", { name: "Send me the link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  expect((await main(page).innerText()).replace(stranger, "")).toBe(answer);
  expect(await mailTo(stranger, "order-links")).toEqual([]);

  await page.goto("/track");
  await page.getByRole("link", { name: "See your orders" }).click();
  await expect(page).toHaveURL(/\/login/);
});
