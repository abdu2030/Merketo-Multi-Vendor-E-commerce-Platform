import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
// The page and the orders below agree on what day it is, also when these tests run around midnight.
const now = new Date();
const run = randomUUID();
const password = randomUUID();
const seller = "today-seller-" + run + "@example.invalid";
const newcomer = "today-newcomer-" + run + "@example.invalid";
let storeId: string;
let shoeId: string;
let mugId: string;

// Each test goes on with what the one before it left.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Today " + run.slice(0, 8), slug: "today-" + run } });
  const createStall = async (email: string, name: string) =>
    (await db.user.create({ data: { email, fullName: "Selam Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
      store: { create: { name, slug: name.toLowerCase() + "-" + run, description: "Fixture", status: "APPROVED", dispatchDays: 1 } } } } }, include: { sellerProfile: { include: { store: true } } } })).sellerProfile!.store!.id;
  const list = (title: string, more: Partial<Prisma.ProductUncheckedCreateInput>) =>
    db.product.create({ data: { storeId, categoryId, title, slug: title.toLowerCase().replace(/ /g, "-") + "-" + run, description: "Fixture", priceCents: 2500, stockQuantity: 9, status: "APPROVED", ...more } });

  storeId = await createStall(seller, "Kiln");
  await createStall(newcomer, "Newcomer");
  mugId = (await list("Last mug", { stockQuantity: 2 })).id;
  shoeId = (await list("Runner", { optionNames: ["Size"], stockQuantity: 31, variants: { create: [["41", 30], ["42", 0], ["43", 1]].map(([size, stockQuantity], sortOrder) => ({ optionValues: [String(size)], stockQuantity: Number(stockQuantity), sortOrder })) } })).id;
  await list("Big pile", { stockQuantity: 80 });

  const { id: buyerId } = await db.user.create({ data: { email: "today-buyer-" + run + "@example.invalid", fullName: "Bethel Buyer", passwordHash } });
  await db.review.create({ data: { productId: mugId, buyerId, rating: 4, comment: "Good" } });
  await sell("TOMORROW", { sendIn: 1, city: "Adama", things: [{ productTitle: "Runner", optionLabel: "Size: 41", quantity: 2, totalCents: 5000 }, { productTitle: "Last mug" }] });
  await sell("TODAY", { sendIn: 0, things: [{ sellerFulfillmentStatus: "PROCESSING" }] });
  await sell("LATE", { sendIn: -2, things: [{ productTitle: "Late mug" }] });
  await sell("SENT", { sendIn: -3, things: [{ sellerFulfillmentStatus: "SHIPPED", totalCents: 1000 }] });
});
test.afterAll(() => db.$disconnect());

type Thing = Partial<Prisma.OrderItemUncheckedCreateWithoutOrderInput>;

function sell(name: string, { city = "Hawassa", sendIn, things }: { city?: string; sendIn: number; things: Thing[] }) {
  const sendBy = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + sendIn));
  const items = things.map((thing, index) => ({ productId: mugId, storeId, productTitle: "Last mug", quantity: 1, unitPriceCents: 2500, totalCents: 2500, createdAt: new Date(now.getTime() + index), ...thing }));
  const subtotalCents = items.reduce((total, { totalCents }) => total + totalCents, 0);

  return db.order.create({ data: { orderNumber: `${name}-${run}`, status: "PAID", linkKey: randomUUID(), contactName: "Vera Visitor", contactEmail: "vera-" + run + "@example.invalid", subtotalCents, shippingCents: 600, totalCents: subtotalCents + 600,
    shippingAddress: { line1: "12 Demo Street", city, country: "ET" }, items: { create: items }, deliveries: { create: { storeId, priceCents: 600, sendBy, arrivesFrom: sendBy, arrivesTo: sendBy } } } });
}

const main = (page: Page) => page.getByRole("main");
const toSend = (page: Page) => main(page).getByRole("listitem").filter({ has: page.getByRole("link", { name: /^Send order/ }) });
const title = (page: Page, name: string) => expect(main(page).getByRole("heading", { level: 1, name, exact: true })).toBeVisible();

async function signIn(page: Page, email = seller) {
  await page.clock.setFixedTime(now);
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test("the most urgent order is on top, and an order with two things is one order", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard/seller");
  await title(page, "3 orders to send");
  await expect(toSend(page)).toHaveText([/Late mug.*LATE.*1 item, Hawassa.*Late, it was due/, /Last mug.*TODAY.*Due today.*Being packed/, /Runner × 2Size: 41Last mug.*TOMORROW.*3 items, Adama.*Due tomorrow/]);
  await expect(page.getByRole("link", { name: "Orders 3", exact: true })).toBeVisible();
  // Who it is for is on the page where the parcel is sent.
  await expect(main(page).getByText("Vera Visitor")).toHaveCount(0);
  await expectToFit(page);
});

test("sales, the rating and what is running low are there in plain numbers", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard/seller");
  const figure = (label: string) => main(page).locator("dl > div").filter({ hasText: label });
  await expect(figure("Sales, last 14 days")).toContainText("$135.00");
  await expect(figure("Orders, last 14 days")).toContainText("4$33.75 on average");
  await expect(figure("Rating")).toContainText("4.01 review");
  await page.getByText("See the figures").click();
  await expect(page.getByRole("row").last()).toContainText("$135.00");

  const low = main(page).getByRole("listitem").filter({ hasText: "Restock" });
  await expect(low).toHaveText([/Runner42 Sold out43 1 left/, /Last mug2 left/]);
  await low.first().getByRole("link", { name: "Restock Runner" }).click();
  await expect(page).toHaveURL(new RegExp("/dashboard/seller/products/stock#" + shoeId));
  await expect(page.getByLabel("42")).toBeFocused();
});

test("a new stall sees where its first order will show up", async ({ page }) => {
  await signIn(page, newcomer);
  await page.goto("/dashboard/seller");
  await title(page, "Nothing to send right now");
  // Sales, and the next payout.
  await expect(main(page).getByText("$0.00", { exact: true })).toHaveCount(2);
  for (const text of ["New orders show up here as soon as they’re paid.", "None yet", "No sales in the last 14 days.", "Nothing is in the shop yet."]) {
    await expect(main(page).getByText(text, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Orders", exact: true })).toBeVisible();
  await expectToFit(page);
});

test("when the numbers can't be loaded, the page says so and tries again", async ({ page }) => {
  await signIn(page);
  await page.route(api + "/seller/today*", (route) => route.abort());
  await page.goto("/dashboard/seller");
  await expect(main(page).getByRole("alert")).toBeVisible();
  await title(page, "Today");
  await page.unroute(api + "/seller/today*");
  await page.getByRole("button", { name: "Try again" }).click();
  await title(page, "3 orders to send");
  await expect(main(page).getByRole("alert")).toHaveCount(0);
});

test("a page that stays open shows new orders, and a long list can be opened", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard/seller");
  await title(page, "3 orders to send");
  await Promise.all([3, 4, 5, 6].map((sendIn) => sell("MORE-" + sendIn, { sendIn, things: [{}] })));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await title(page, "7 orders to send");
  await expect(page.getByRole("link", { name: "Orders 7", exact: true })).toBeVisible();
  await expect(toSend(page)).toHaveCount(5);
  await page.getByRole("button", { name: "Show 2 more" }).click();
  await expect(toSend(page).last()).toContainText("MORE-6");
  await page.getByRole("button", { name: "Show fewer" }).click();
  await expect(toSend(page)).toHaveCount(5);
});

test("sending an order starts at that order, and takes it off the list", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard/seller");
  await page.getByRole("link", { name: "Send order LATE-" + run }).click();
  const row = main(page).getByRole("listitem").filter({ hasText: "LATE-" + run });
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
  await row.getByLabel("Status").selectOption("SHIPPED");
  await row.getByLabel("Courier").selectOption({ index: 1 });
  await row.getByLabel("Tracking number").fill("1234567890");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`Saved. The buyer of LATE-${run} gets an email with the tracking number.`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Orders 6", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Today", exact: true }).click();
  await title(page, "6 orders to send");
  await expect(toSend(page)).toHaveText([/TODAY/, /TOMORROW/, /MORE-3/, /MORE-4/, /MORE-5/]);
});

test("the menu counts an order that came in while another page was open", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard/seller/products");
  await expect(main(page).getByText("Big pile")).toBeVisible();
  await expect(page.getByRole("link", { name: "Orders 6", exact: true })).toBeVisible();
  await sell("NEWEST", { sendIn: 7, things: [{}] });
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await title(page, "7 orders to send");
  await expect(page.getByRole("link", { name: "Orders 7", exact: true })).toBeVisible();
});
