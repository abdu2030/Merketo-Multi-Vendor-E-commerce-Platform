import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { findBarriers } = require("./axe.cjs");
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const seller = `message-seller-${run}@example.invalid`;
const buyer = `message-buyer-${run}@example.invalid`;
const mug = "/products/message-mug-" + run;
const visit = "/orders/message-" + run;
const orderNumber = "MSG-" + run.slice(0, 8);
let productId: string;
let storeId: string;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Messages " + run, slug: "messages-" + run } });
  const { sellerProfile } = await db.user.create({ data: { email: seller, fullName: "Liya Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Message Pots", slug: "message-pots-" + run, description: "Fixture", status: "APPROVED",
      products: { create: { title: "Message mug", slug: "message-mug-" + run, description: "Fixture", priceCents: 2000, stockQuantity: 5, status: "APPROVED", categoryId } } } } } } },
    include: { sellerProfile: { include: { store: { include: { products: true } } } } } });
  ({ id: storeId, products: [{ id: productId }] } = sellerProfile!.store!);
  await db.user.create({ data: { email: buyer, fullName: "Bethel Alemu Buyer", passwordHash } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminId + "@example.invalid", fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
  await db.order.create({ data: { orderNumber, linkKey: "message-" + run, contactName: "Vera Visitor", contactEmail: "visitor-" + buyer, status: "PAID", subtotalCents: 2000, totalCents: 2000,
    shippingAddress: { line1: "Test Street 1", city: "Addis Ababa", country: "ET" },
    items: { create: { productId, storeId, productTitle: "Message mug", unitPriceCents: 2000, quantity: 1, totalCents: 2000, sellerFulfillmentStatus: "PAID" } } } });
});
test.afterAll(async () => {
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await db.$disconnect();
});

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("dialog")].some((element) => element.scrollWidth > element.clientWidth))).toBe(false);
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function fillSignIn(page: Page, email: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (email.startsWith(adminId)) {
    await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
    await page.getByRole("button", { name: "Sign in" }).click();
  }
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await fillSignIn(page, email);
  await expect(page).toHaveURL(/\/dashboard$/);
}

const messages = (page: Page) => page.getByRole("region", { name: "Messages" });
/** What someone sees when they come back to this window. */
const lookAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

test("a shopper asks about a product, and the stall answers", async ({ browser, page }) => {
  await page.goto(mug);
  await page.getByRole("button", { name: "Ask Message Pots a question" }).click();
  await page.getByRole("dialog", { name: "Ask Message Pots about Message mug" }).getByRole("link", { name: "Sign in" }).click();
  await fillSignIn(page, buyer);
  await expect(page).toHaveURL(new RegExp(mug + "$"));

  const ask = page.getByRole("button", { name: "Ask Message Pots a question" });
  await ask.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Ask Message Pots about Message mug" });
  const field = dialog.getByLabel("Your message");
  await dialog.getByRole("button", { name: "Send" }).press("Enter");
  await expect(dialog.getByText("Write a message first.")).toBeVisible();
  await expect(field).toBeFocused();
  await field.fill("Is it on www.example.com too?");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Leave out web and email addresses");
  await expectToFit(page);
  await field.fill("Can it go in the oven?\nI bake a lot.");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Your message is with Message Pots. You find their answer in your messages. We also email it to you, if you’ve confirmed your email address.")).toBeFocused();
  await page.getByRole("link", { name: "See the conversation" }).click();
  await expect(page).toHaveURL(/\/dashboard\/messages\/\w+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Message Pots" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Message mug" })).toHaveAttribute("href", mug);
  await expect(messages(page)).toContainText("Can it go in the oven?");
  await expectToFit(page);
  expect(await findBarriers(page), "a conversation").toEqual([]);

  // The email brings the seller here, also when they have to sign in first.
  const stall = await (await browser.newContext()).newPage();
  const { id } = await db.chat.findFirstOrThrow({ where: { storeId, productId } });
  await stall.goto("/dashboard/seller/messages/" + id);
  await expect(stall).toHaveURL(/\/login\?to=dashboard\/seller\/messages\//);
  await fillSignIn(stall, seller);
  await expect(stall).toHaveURL(new RegExp("/dashboard/seller/messages/" + id + "$"));
  await expect(stall.getByRole("heading", { level: 1, name: "Bethel B." })).toBeVisible();
  await expect(stall.locator("body")).not.toContainText("Alemu");
  await expect(messages(stall)).toContainText("I bake a lot.");
  await expect.poll(async () => (await db.chat.findUniqueOrThrow({ where: { id } })).stallReadAt).not.toBeNull();
  await expect(stall.getByRole("link", { exact: true, name: "Messages" })).toBeVisible();

  // The buyer asks something else while the seller has the page open.
  await page.getByLabel("Write to Message Pots").fill("And in the dishwasher?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(messages(page).getByRole("listitem").filter({ hasText: "And in the dishwasher?" })).toContainText("You");
  await expect(page.getByLabel("Write to Message Pots")).toBeFocused();
  await expect(page.getByLabel("Write to Message Pots")).toHaveValue("");
  await lookAgain(stall);
  await expect(messages(stall)).toContainText("And in the dishwasher?");
  await expect(stall.getByRole("status").filter({ hasText: "New message from Bethel B.: And in the dishwasher?" })).toHaveCount(1);
  await expectToFit(stall);
  await stall.getByLabel("Write to Bethel B.").fill("Both, up to 200 degrees.");
  await stall.getByRole("button", { name: "Send" }).click();
  await expect(messages(stall)).toContainText("Both, up to 200 degrees.");

  // It waits in the list, and in the menu.
  await page.goto("/dashboard");
  const menu = page.getByRole("navigation", { name: "Your account" });
  await menu.getByRole("link", { name: "Messages 1" }).click();
  const row = page.getByRole("main").getByRole("listitem");
  await expect(row).toContainText("Both, up to 200 degrees.New");
  expect(await findBarriers(page), "the list of messages").toEqual([]);
  await expectToFit(page);
  await row.getByRole("link").click();
  await expect(messages(page)).toContainText("Both, up to 200 degrees.");
  await expect(menu.getByRole("link", { name: /^Messages/ })).toHaveText("Messages");

  // The next person on this computer can be somebody else.
  await page.getByRole("button", { exact: true, name: "Sign out" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await stall.context().close();
});

test("someone without an account writes about their order, and the seller finds it there", async ({ browser, page }) => {
  await page.goto(visit);
  await page.getByRole("button", { name: "Message Message Pots" }).click();
  const dialog = page.getByRole("dialog", { name: "Write to Message Pots about this order" });
  await dialog.getByLabel("Your message").fill("It never arrived.");
  await dialog.getByRole("button", { name: "Send" }).click();
  await dialog.getByRole("button", { exact: true, name: "Close" }).last().click();
  const link = page.getByRole("link", { name: "Message Message Pots" });
  await expect(link).toBeFocused();
  await expectToFit(page);
  await link.click();
  await expect(page).toHaveURL(new RegExp(visit + "/messages/\\w+$"));
  await expect(messages(page)).toContainText("It never arrived.");
  await expect(page.getByRole("link", { name: "Order " + orderNumber })).toHaveAttribute("href", visit);
  const conversation = page.url();

  const stall = await (await browser.newContext()).newPage();
  await signIn(stall, seller);
  await stall.goto("/dashboard/seller");
  await expect(stall.getByText("A buyer wrote to you.")).toBeVisible();
  await stall.goto("/dashboard/seller/orders");
  await stall.getByRole("link", { name: /^Message the buyer of / }).click();
  await expect(stall.getByRole("heading", { level: 1, name: "Vera V." })).toBeVisible();
  await stall.getByLabel("Write to Vera V.").fill("I’ll send you another one.");
  await stall.getByRole("button", { name: "Send" }).click();
  await expect(messages(stall)).toContainText("I’ll send you another one.");
  await lookAgain(page);
  await expect(messages(page)).toContainText("I’ll send you another one.");

  // The link of another order doesn't open it.
  await page.goto(conversation.replace(visit, visit + "x"));
  await expect(page.getByRole("heading", { name: "We couldn’t find that conversation" })).toBeVisible();
  await stall.context().close();
});

test("an administrator reads what was reported, and closes it", async ({ browser, page }) => {
  const { id: buyerId } = await db.user.findUniqueOrThrow({ where: { email: buyer } });
  const { id } = await db.chat.upsert({ where: { productId_buyerId: { productId, buyerId } }, create: { productId, buyerId, storeId, productTitle: "Message mug" }, update: {} });
  const lastWeek = Date.now() - 7 * 86_400_000;
  await db.chatMessage.deleteMany({ where: { chatId: id } });
  await db.chatMessage.createMany({ data: Array.from({ length: 45 }, (_, n) => ({ chatId: id, side: n % 2 ? "STALL" as const : "BUYER" as const, text: "Message number " + (n + 1), createdAt: new Date(lastWeek + n * 60_000) })) });
  await db.chat.update({ where: { id }, data: { lastMessageAt: new Date(lastWeek + 44 * 60_000) } });

  await signIn(page, buyer);
  await page.goto("/dashboard/messages/" + id);
  await expect(messages(page).getByText("Message number 45")).toBeInViewport();
  // Long conversations scroll in their own box, without an empty page below it.
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(2000);
  await messages(page).getByRole("button", { name: "Show earlier messages" }).click();
  await expect(messages(page).getByText("Message number 1", { exact: true })).toHaveCount(1);
  // What was on top is still about there.
  await expect(messages(page).getByText("Message number 16")).toBeInViewport();
  await expect(messages(page).getByRole("button", { name: "Show earlier messages" })).toHaveCount(0);

  // What comes in while someone reads older ones waits until they look at it.
  const now = new Date();
  await db.chatMessage.create({ data: { chatId: id, side: "STALL", text: "Message number 46", createdAt: now } });
  await db.chat.update({ where: { id }, data: { stallWroteAt: now, lastMessageAt: now } });
  await lookAgain(page);
  const isUnread = async () => { const { buyerReadAt, stallWroteAt } = await db.chat.findUniqueOrThrow({ where: { id } }); return !buyerReadAt || buyerReadAt < stallWroteAt!; };
  await expect(page.getByRole("button", { name: "See the new message" })).toBeVisible();
  expect(await isUnread()).toBe(true);
  await page.getByRole("button", { name: "See the new message" }).click();
  await expect(messages(page).getByText("Message number 46")).toBeInViewport();
  await expect(messages(page)).toBeFocused();
  await expect.poll(isUnread).toBe(false);

  await page.getByRole("button", { name: "Report this conversation" }).click();
  const dialog = page.getByRole("dialog", { name: "What is wrong with this conversation?" });
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByText("Choose what is wrong with it.")).toBeVisible();
  await dialog.getByLabel("They want to pay or be paid outside Velabro").check();
  await dialog.getByLabel("Tell us more (optional)").fill("Look at the last ones, " + run);
  await expectToFit(page);
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Thank you. We’ll have a look at it.")).toBeFocused();

  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, adminId + "@example.invalid");
  await admin.goto("/dashboard/admin/messages");
  const row = admin.getByRole("main").getByRole("listitem").filter({ hasText: "Look at the last ones, " + run }).first();
  await expect(row).toContainText("Bethel B. and Message Pots");
  await expect(row).toContainText("Bethel B.: They want to pay or be paid outside Velabro");
  await expectToFit(admin);
  await row.getByRole("link", { name: /^Read it/ }).click();
  await expect(admin.getByText("Message number 45")).toBeVisible();
  await expect(admin.getByText("Message number 10", { exact: true })).toHaveCount(0);
  await admin.getByRole("button", { name: "Show earlier messages" }).click();
  await expect(admin.getByText("Message number 10", { exact: true })).toBeVisible();
  await expectToFit(admin);
  await admin.getByRole("button", { name: "Close it" }).click();
  const decision = admin.getByRole("dialog", { name: "Close this conversation?" });
  await decision.getByLabel("Reason").fill("Asked for money outside Velabro.");
  await decision.getByRole("button", { name: "Close it" }).click();
  await expect(admin.getByText("Closed. The buyer and the stall get an email with your reason.")).toBeVisible();
  await expect(admin.getByText("Message number 45")).toHaveCount(0);
  await admin.goto("/dashboard/admin/messages");
  await admin.getByRole("button", { name: "Closed" }).click();
  await expect(admin.getByRole("main").getByRole("listitem").filter({ hasText: "Asked for money outside Velabro." }).first()).toContainText("Bethel B. and Message Pots");

  // The buyer was still writing.
  await page.getByLabel("Write to Message Pots").fill("Hello?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("The reason: Asked for money outside Velabro.")).toBeVisible();
  await expect(page.getByLabel("Write to Message Pots")).toHaveCount(0);
  await expect(messages(page).getByText("Message number 45")).toBeVisible();
  await admin.context().close();
});
