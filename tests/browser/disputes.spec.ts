import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const seller = `dispute-seller-${run}@example.invalid`;
const buyer = `dispute-buyer-${run}@example.invalid`;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Disputes " + run, slug: "disputes-" + run } });
  const { sellerProfile } = await db.user.create({ data: { email: seller, fullName: "Tigist Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Lost Pots", slug: "lost-pots-" + run, description: "Fixture", status: "APPROVED",
      products: { create: ["Lost mug", "Lost bowl"].map((title) => ({ title, slug: title.toLowerCase().replace(" ", "-") + "-" + run, description: "Fixture", priceCents: 2000, stockQuantity: 5, status: "APPROVED" as const, categoryId })) } } } } } },
    include: { sellerProfile: { include: { store: { include: { products: { orderBy: { id: "asc" } } } } } } } });
  const { id: storeId, products } = sellerProfile!.store!;
  const { id: buyerId } = await db.user.create({ data: { email: buyer, fullName: "Bethel Buyer", passwordHash } });
  Object.assign(ids, { buyerId, storeId });

  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminId + "@example.invalid", fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });

  // A mug and a bowl, and 6 dollars for delivery. It should have been there so many days ago.
  const order = async (name: string, late: number, status: "SHIPPED" | "DELIVERED" = "SHIPPED") => {
    const items = products.map(({ id: productId, title }) => ({ productId, storeId, productTitle: title, unitPriceCents: 2000, quantity: 1, totalCents: 2000, paidCents: 2000, sellerFulfillmentStatus: status, courier: "DHL",
      trackingNumber: "JD-1", sentAt: daysAgo(late + 3), deliveredAt: status === "DELIVERED" ? daysAgo(late) : null }));
    ids[name] = (await db.order.create({ data: { orderNumber: name + "-" + run, buyerId, status, placedAt: daysAgo(late + 4), subtotalCents: 4000, shippingCents: 600, totalCents: 4600,
      shippingAddress: { line1: "Test Street 1", city: "Addis Ababa", country: "ET" }, items: { create: items },
      deliveries: { create: { storeId, priceCents: 600, paidCents: 600, sendBy: daysAgo(late + 3), arrivesFrom: daysAgo(late + 1), arrivesTo: daysAgo(late) } },
      payment: { create: { providerRef: "cs_paid_" + randomUUID(), amountCents: 4600, currency: "USD", status: "PAID" } } } })).id;
  };
  await order("LATE", 2);
  await order("SOON", -1);
  await order("SLOW", 2);
  await db.orderItem.updateMany({ where: { orderId: ids.SLOW }, data: { sentAt: new Date() } });
  await order("THERE", 1, "DELIVERED");
  await order("SELL", 2);
  await order("DECIDE", 2);
});
test.afterAll(async () => {
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const claim = (page: Page) => main(page).getByRole("article").filter({ hasText: "It never arrived" });

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("dialog")].some((element) => element.scrollWidth > element.clientWidth))).toBe(false);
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

/** The buyer never got the mug nor the bowl. */
async function claimInDatabase(order: string, data: object = {}) {
  const items = await db.orderItem.findMany({ where: { orderId: ids[order] } });

  return db.orderReturn.create({ data: { orderId: ids[order], storeId: ids.storeId, reason: "NOT_ARRIVED", deliveryCents: 600, items: { create: items.map(({ id }) => ({ orderItemId: id, quantity: 1, amountCents: 2000 })) }, ...data } });
}

test("a buyer says that a late parcel never came, and takes it back when it is there", async ({ page }) => {
  await signIn(page, buyer);
  await page.goto("/dashboard/orders/" + ids.SOON);
  await expect(page.getByRole("button", { name: "Return something to Lost Pots" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^It hasn’t arrived/ })).toHaveCount(0);
  await expect(main(page).getByText(/It was sent late/)).toHaveCount(0);

  // It left later than promised, so it may also arrive later.
  await page.goto("/dashboard/orders/" + ids.SLOW);
  await expect(main(page).getByText(/^Promised for .+\. It was sent late, so expect it .+\.$/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^It hasn’t arrived/ })).toHaveCount(0);

  await page.goto("/dashboard/orders/" + ids.LATE);
  await page.getByRole("button", { name: "It hasn’t arrived from Lost Pots" }).click();
  const dialog = page.getByRole("dialog", { name: "Tell Lost Pots what hasn’t arrived" });
  // Usually the whole parcel is missing.
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await expect(dialog.getByLabel("Why?")).toHaveValue("NOT_ARRIVED");
  await expect(dialog.getByText("If it doesn’t turn up, you get $46.00 back, with the $6.00 you paid for delivery.")).toBeVisible();
  await expect(dialog.getByText("Photos", { exact: true })).toBeHidden();
  await expectToFit(page);
  await dialog.getByLabel("Tell them more").fill("DHL says it was never handed over.");
  await dialog.getByRole("button", { name: "Ask Lost Pots" }).click();

  await expect(main(page).getByText("We asked Lost Pots where it is. You get an email when they answer.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "What hasn’t arrived" })).toBeVisible();
  await expect(claim(page).getByRole("heading", { level: 3 })).toHaveText("We asked Lost Pots where it is");
  await expect(claim(page).getByText("“DHL says it was never handed over.”")).toBeVisible();
  await expect(page.getByRole("button", { name: /^(It hasn’t arrived|Return something)/ })).toHaveCount(0);
  await expectToFit(page);

  // The mug comes first, and then the bowl.
  await claim(page).getByRole("button", { name: "It’s here now" }).click();
  const here = page.getByRole("dialog", { name: "What is here now?" });
  await here.getByRole("checkbox", { name: "Lost bowl" }).uncheck();
  await here.getByRole("checkbox", { name: "Lost mug" }).uncheck();
  await here.getByRole("button", { name: "Yes, I have it" }).click();
  await expect(here.getByText("Choose what is here now.")).toBeVisible();
  await expectToFit(page);
  await here.getByRole("checkbox", { name: "Lost mug" }).check();
  await here.getByRole("button", { name: "Yes, I have it" }).click();
  await expect(main(page).getByText("Good. If something is wrong with it, you can return it.")).toBeVisible();
  await expect(claim(page).getByText("1 × Lost bowl")).toBeVisible();
  await expect(claim(page).getByText("1 × Lost mug")).toHaveCount(0);
  // Two bowls are missing now, and one of them comes.
  await db.orderItem.updateMany({ where: { orderId: ids.LATE, productTitle: "Lost bowl" }, data: { quantity: 2 } });
  await db.orderReturnItem.updateMany({ where: { return: { orderId: ids.LATE } }, data: { quantity: 2 } });
  await page.reload();
  await claim(page).getByRole("button", { name: "It’s here now" }).click();
  await here.getByLabel("How many of Lost bowl").selectOption("1");
  await expectToFit(page);
  await here.getByRole("button", { name: "Yes, I have it" }).click();
  await expect(claim(page).getByText("1 × Lost bowl")).toBeVisible();
  await claim(page).getByRole("button", { name: "It’s here now" }).click();
  await page.getByRole("dialog", { name: "Did it arrive?" }).getByRole("button", { name: "Yes, I have it" }).click();
  await expect(claim(page)).toHaveCount(0);

  // Now they can return both, but not say again that they never came.
  await expect(page.getByRole("button", { name: /^It hasn’t arrived/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Return something to Lost Pots" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: /Lost mug/ }).check();
  await expect(page.getByRole("dialog").getByLabel("Why?").getByRole("option")).toHaveText(["Choose one", /damaged/, /what the page showed/, /wrong thing/, /fit/, /changed my mind/]);
});

test("a buyer disagrees when the stall says that it is there", async ({ page }) => {
  await signIn(page, buyer);
  await page.goto("/dashboard/orders/" + ids.THERE);
  await page.getByRole("button", { name: "Return something to Lost Pots" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: /Lost mug/ }).check();
  await page.getByRole("dialog").getByLabel("Why?").selectOption("It never arrived");
  await page.getByRole("dialog", { name: "Tell Lost Pots what hasn’t arrived" }).getByRole("button", { name: "Ask Lost Pots" }).click();
  await expect(claim(page).getByText("1 × Lost mug")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Something hasn’t arrived");

  await db.orderReturn.updateMany({ where: { orderId: ids.THERE }, data: { status: "REFUSED", answeredBy: "SELLER", answeredAt: new Date(), answer: "Your neighbour signed for it." } });
  await page.reload();
  await expect(claim(page).getByRole("heading", { level: 3 })).toHaveText("Lost Pots doesn’t give you money back for this");
  await claim(page).getByRole("button", { name: "Ask Velabro to look at it" }).click();
  await page.getByRole("dialog").getByLabel("What should we know?").fill("My neighbour has nothing.");
  await page.getByRole("dialog").getByRole("button", { name: "Ask Velabro" }).click();
  await expect(claim(page).getByText("We’re looking at it for you.")).toBeVisible();
  // It can still turn up while we look.
  await expect(claim(page).getByRole("button")).toHaveText(["It’s here now"]);
  await expectToFit(page);
});

test("a seller finds out where it is, and says no or gives the money back", async ({ page }) => {
  await claimInDatabase("SELL");
  await signIn(page, seller);
  await page.goto("/dashboard/seller/returns");
  const card = claim(page).filter({ hasText: "SELL-" + run });
  await expect(card.getByText("Find out where it is. If you can’t, give the money back.")).toBeVisible();
  await card.getByRole("button", { name: "Answer" }).click();
  const dialog = page.getByRole("dialog", { name: "Answer the buyer" });
  await expect(dialog.getByRole("radio")).toHaveCount(2);
  await dialog.getByRole("radio", { name: /^Say no/ }).check();
  await dialog.getByLabel("Why?").fill("DHL has it, and brings it on Monday.");
  await expectToFit(page);
  await dialog.getByRole("button", { name: "Send your answer" }).click();
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("You said no");

  await db.orderReturn.updateMany({ where: { orderId: ids.SELL }, data: { helpAskedAt: new Date(), helpNote: "It is Friday now." } });
  await page.reload();
  await expect(card.getByText("If there is more that we should know, write it to the buyer there.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Velabro is deciding" }).getByRole("article").filter({ hasText: "SELL-" + run })).toBeVisible();
  await expect(page.getByText("It is Friday now.")).toHaveCount(0);
  await card.getByRole("button", { name: "Give money back" }).click();
  await expect(page.getByRole("dialog").getByLabel("Reason")).toHaveValue("It never arrived.");
  await expect(page.getByRole("dialog").getByLabel("Put it back in the shop")).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Give back $46.00" }).click();
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("The buyer got $46.00 back");
});

test("an administrator sees the order, the photos and the messages together, and decides", async ({ page }) => {
  const texts = ["Where is it?", ...Array.from({ length: 30 }, (_, index) => `Message ${index + 1}`)];
  await claimInDatabase("DECIDE", { status: "REFUSED", answeredBy: "SELLER", answeredAt: new Date(), answer: "DHL says that it is there.", helpAskedAt: daysAgo(500), helpNote: "Nobody was here.",
    photos: { create: { orderId: ids.DECIDE, publicId: "x", url: "/photo.jpg" } } });
  const chat = await db.chat.create({ data: { orderId: ids.DECIDE, storeId: ids.storeId, buyerId: ids.buyerId,
    messages: { create: texts.map((text, index) => ({ side: index % 2 ? ("STALL" as const) : ("BUYER" as const), text, createdAt: new Date(Date.now() - (texts.length - index) * 60_000) })) } } });
  await signIn(page, adminId + "@example.invalid");
  await page.goto("/dashboard/admin?show=returns");
  const line = main(page).getByRole("listitem").filter({ hasText: "Order DECIDE-" + run });
  await expect(line).toContainText("Missing parcel");
  await expect(line).toContainText("Something never arrived, they don’t agree about it, and the buyer asked you to decide.");
  await line.getByRole("link", { name: /^Review/ }).click();

  await expect(page.getByRole("heading", { level: 2, name: "What hasn’t arrived" })).toBeFocused();
  const card = claim(page);
  await expect(card.getByRole("link", { name: /^Photo 1 from the buyer/ })).toBeVisible();
  await expect(card.getByText("Lost Pots: DHL says that it is there.")).toBeVisible();
  // The days that were promised, next to the days that it was sent.
  await expect(main(page).getByText(/^To be sent by /)).toBeVisible();
  await expect(card.getByText("“Nobody was here.”")).toBeVisible();
  expect(await db.auditLog.count({ where: { entityId: chat.id } })).toBe(0);
  const messages = card.getByRole("region", { name: "Their messages" });
  await messages.getByRole("button", { name: "Read their messages" }).click();
  await expect(messages.getByText("Message 30", { exact: true })).toBeVisible();
  await expect(messages.getByRole("heading")).toBeFocused();
  await expect(messages.getByText("Where is it?")).toHaveCount(0);
  await messages.getByRole("button", { name: "Show earlier messages" }).click();
  await expect(messages.getByText("Where is it?")).toBeVisible();
  await expect(messages.getByRole("button")).toHaveCount(0);
  await expect(messages.getByText("Bethel Buyer")).toHaveCount(16);
  await expectToFit(page);
  expect(await db.auditLog.findMany({ where: { entityId: chat.id }, select: { action: true, actorUserId: true } })).toEqual(Array(2).fill({ action: "ADMIN_CHAT_READ", actorUserId: adminId }));

  await card.getByRole("button", { name: "Answer" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: /^Give the money back now/ }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Choose the amount" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Give back $46.00" }).click();
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("The buyer got $46.00 back");
  // It is decided, so it is between the two of them again.
  await expect(messages).toHaveCount(0);
  await expect(card.getByRole("button")).toHaveCount(0);
});
