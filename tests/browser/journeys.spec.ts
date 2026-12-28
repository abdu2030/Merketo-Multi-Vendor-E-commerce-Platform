// Whole trips, from the first page to the money. The other tests look closely at one page and put what it needs in the database.
// Here people do it all on the pages, and come back through their emails. docs/journeys.md says what isn't real in it.
import { test, expect, Locator, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { Job, Queue } from "bullmq";
import { TOTP } from "otpauth";
import Stripe from "stripe";
const { MailService } = require("../../apps/api/dist/modules/mail/mail.service");
const { PayoutMaker } = require("../../apps/api/dist/modules/payouts/payout-maker.service");
const { api, database, web, webhookSecret } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const emails = new Queue("emails", { connection: { host: "127.0.0.1", port: 16387 }, prefix: "marketobrowser" });
const run = randomUUID();
const short = run.slice(0, 8);
const password = "Aa1-" + randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const adminEmail = adminId + "@example.invalid";
const seller = `journey-seller-${run}@example.invalid`;
const buyer = `journey-buyer-${run}@example.invalid`;
const visitor = `journey-visitor-${run}@example.invalid`;
const doubter = `journey-doubter-${run}@example.invalid`;
const stall = "Pots " + short;
const jug = "Journey jug " + short;
const bowl = "Journey bowl " + short;
const category = "Journeys " + short;
const picture = { name: "photo.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") };

test.use({ actionTimeout: 20_000 });
// Each test goes on with what the one before it left.
test.describe.configure({ mode: "serial", timeout: 180_000 });

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  await db.category.create({ data: { name: category, slug: "journeys-" + run, feeRate: { create: { basisPoints: 1200 } } } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminEmail, fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
});
test.afterAll(async () => {
  await db.feeRate.deleteMany({ where: { category: { name: category } } });
  // Another test makes this person itself, starting as a buyer.
  await db.user.deleteMany({ where: { id: adminId } });
  await emails.close();
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const title = (page: Page, name: string | RegExp) => expect(main(page).getByRole("heading", { level: 1, name })).toBeVisible();
const figure = (page: Page, label: string) => main(page).locator("dl > div").filter({ hasText: label });
const stockOf = async (name: string) => (await db.product.findFirstOrThrow({ where: { title: name } })).stockQuantity;

const opened = new Set<string>();
const post = new MailService({ get: (key: string) => ({ FRONTEND_URL: web, GMAIL_USER: "shop@example.invalid", GMAIL_APP_PASSWORD: "nothing is sent" })[key] });

/** Opens the oldest email of this kind that this person hasn't read yet, as it would arrive, and presses its button. */
async function openEmail(page: Page, to: string, kind: string, button: string) {
  let job: Job | undefined;
  await expect.poll(async () => {
    const unread = (await emails.getJobs()).filter(({ data, id }) => data.to === to && data.kind === kind && !opened.has(id!));
    job = unread.sort((a, b) => a.timestamp - b.timestamp)[0];
    return Boolean(job);
  }, { message: `${to} gets ${kind}` }).toBe(true);
  const { data, id } = job!;
  opened.add(id!);
  let letter = "";
  post.transporter = { close: () => {}, sendMail: async ({ html }: { html: string }) => ((letter = html), { messageId: id }) };
  await post.sendQueuedEmail(data);

  await page.goto("about:blank");
  await page.setContent(letter);
  const link = page.getByRole("link", { name: button, exact: true });
  const address = new URL((await link.getAttribute("href"))!);
  await link.click();
  return address.pathname;
}

async function fillSignIn(page: Page, email: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Someone reads their email on a device where they aren't signed in. After signing in, they are where the email said. */
async function openEmailAndSignIn(page: Page, email: string, kind: string, button: string) {
  const path = await openEmail(page, email, kind, button);
  await expect(page).toHaveURL(/\/login/);
  await fillSignIn(page, email);
  await expect(page).toHaveURL(web + path);
}

async function openAsAdmin(page: Page, path: string) {
  // Every code works once, and another test may have used this one.
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await page.goto("/login");
  await fillSignIn(page, adminEmail);
  await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(path);
}

/** The oldest comes first in the lists of an administrator, so what is new can be behind "Show more". */
async function findInList(page: Page, item: Locator) {
  const more = main(page).getByRole("button", { name: /^Show more/ });
  await expect(async () => {
    if (!(await item.count()) && (await more.count())) await more.click({ timeout: 1000 });
    await expect(item).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  return item;
}

async function register(page: Page, name: string, email: string) {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

/** Finds something with the search box, and puts it in the cart. */
async function add(page: Page, name: string, quantity = 1) {
  await page.goto("/");
  const search = page.getByRole("combobox", { name: "Search products" });
  await search.fill(name);
  await search.press("Enter");
  await main(page).getByRole("link", { name }).first().click();
  await title(page, name);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(page.getByText("It’s in your cart.")).toBeVisible();
  await page.goto("/cart");
  for (let n = 1; n < quantity; n++) {
    await page.getByRole("button", { name: "One more " + name }).click();
    await expect(page.getByLabel("Quantity " + (n + 1))).toBeVisible();
  }
}

async function fillAddress(page: Page) {
  await page.getByRole("textbox", { name: "Address", exact: true }).fill("Bole Road 14");
  await page.getByRole("textbox", { name: "City" }).fill("Addis Ababa");
  await page.getByLabel("Country").selectOption("ET");
}

async function pay(page: Page, total: string) {
  await page.getByRole("button", { name: `Continue to Stripe, ${total}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  const payload = JSON.stringify({ id: "evt_" + randomUUID(), type: "checkout.session.completed", data: { object: { id: new URL(page.url()).searchParams.get("session_id") } } });
  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  expect((await page.request.post(api + "/checkout/webhooks/stripe", { headers: { "Content-Type": "application/json", "stripe-signature": signature }, data: payload })).ok()).toBeTruthy();
  await expect(page.getByRole("heading", { name: "Your order is placed" })).toBeVisible();
}

/** Three weeks go by for everything that this stall has sold, and then the job that adds up the payouts runs. Fridays stay Fridays. */
async function threeWeeksGoBy() {
  const { id } = await db.store.findFirstOrThrow({ where: { name: stall } });
  const columns = { order_items: ["packingAt", "sentAt", "deliveredAt", "buyerGotItAt"], order_deliveries: ["sendBy", "arrivesFrom", "arrivesTo"], order_returns: ["createdAt", "answeredAt", "sentAt", "helpAskedAt"], refunds: ["createdAt", "sentAt"], balance_lines: ["createdAt"], payouts: ["dueOn", "paidAt"] };
  for (const [table, names] of Object.entries(columns)) {
    await db.$executeRawUnsafe(`UPDATE "${table}" SET ${names.map((name) => `"${name}" = "${name}" - interval '21 days'`).join(", ")} WHERE "storeId" = $1`, id);
  }
  await db.$executeRawUnsafe(`UPDATE orders SET "placedAt" = "placedAt" - interval '21 days' WHERE id IN (SELECT "orderId" FROM order_items WHERE "storeId" = $1)`, id);
  await new PayoutMaker(db).makeDue();
}

/** What buyers paid, less what they got back, is what the stall has or still gets and what the marketplace keeps. */
async function moneyOf() {
  const { id: storeId } = await db.store.findFirstOrThrow({ where: { name: stall } });
  const payments = await db.payment.findMany({ where: { order: { items: { some: { storeId } } } } });
  const refunds = await db.refund.findMany({ where: { storeId } });
  const lines = await db.balanceLine.findMany({ where: { storeId } });
  const sum = (amounts: number[]) => amounts.reduce((total, cents) => total + cents, 0);
  return {
    kept: sum(payments.map(({ amountCents }) => amountCents)) - sum(refunds.map(({ amountCents }) => amountCents)),
    fee: sum(lines.map(({ feeCents }) => feeCents)),
    forStall: sum(lines.map(({ deliveryCents, feeCents, itemsCents }) => itemsCents + deliveryCents - feeCents))
  };
}

/** The administrator sends what is ready to this stall's account. */
async function sendPayout(admin: Page, amount: string, reference: string) {
  await openAsAdmin(admin, "/dashboard/admin/payouts");
  const row = await findInList(admin, main(admin).getByRole("listitem").filter({ hasText: stall }));
  await expect(row).toContainText(amount);
  await expect(row).toContainText("+251 91 234 5678");
  await row.getByRole("button", { name: /^I sent it/ }).click();
  await admin.getByRole("dialog").getByLabel("Reference").fill(reference);
  await admin.getByRole("button", { name: "Yes, I sent it" }).click();
  await expect(main(admin).getByRole("status")).toContainText("We told " + stall);
}

test("someone applies, sets up a stall, and it opens once we have checked their first product", async ({ browser, page }) => {
  // They have no account yet, and come back to the application after making one.
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Open a stall" }).first().click();
  await page.getByRole("link", { name: "Create an account" }).click();
  await register(page, "Selam Seller", seller);
  await title(page, "Open a stall");
  await page.getByLabel("Stall name").fill(stall);
  await page.getByLabel("What do you sell?").fill("Jugs and bowls from a small kiln in Addis Ababa.");
  await page.getByLabel("Business phone").fill("+251 91 234 5678");
  await page.getByLabel("Business address").fill("Bole Road 14, Addis Ababa");
  await page.getByRole("button", { name: "Send application" }).click();
  await title(page, "We’re reading your application");

  const admin = await (await browser.newContext()).newPage();
  await openAsAdmin(admin, "/dashboard/admin");
  await (await findInList(admin, main(admin).getByRole("link", { name: "Review " + stall }))).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(main(admin).getByText(stall + " is approved.")).toBeVisible();

  // They signed in before they had a stall, and that has to be enough.
  await openEmail(page, seller, "seller-decision", "Open seller dashboard");
  await title(page, "You have a stall");
  await main(page).getByRole("link", { name: "Go to your stall" }).click();
  await title(page, "4 things left before your stall can open");

  await page.getByRole("link", { name: "Add a photo" }).click();
  await page.getByLabel("Add a photo of your stall").setInputFiles(picture);
  await expect(main(page).getByText("Your stall isn’t open yet. 3 things left.")).toBeVisible();

  await main(page).getByRole("link", { name: "See what’s left" }).click();
  await page.getByRole("link", { name: "Set prices" }).click();
  await page.getByLabel("Days you need to pack an order").fill("1");
  await page.getByLabel("Add a place").selectOption("ET");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const ethiopia = page.getByRole("group", { name: "Ethiopia" });
  await ethiopia.getByLabel("Price in dollars").fill("3");
  await ethiopia.getByLabel("Fewest days").fill("1");
  await ethiopia.getByLabel("Most days").fill("3");
  await page.getByRole("button", { name: "Save delivery" }).click();
  await expect(main(page).getByText("Your stall isn’t open yet. 2 things left.")).toBeVisible();

  await main(page).getByRole("link", { name: "See what’s left" }).click();
  await page.getByRole("link", { name: "Add your account" }).click();
  await page.getByRole("button", { name: "Add your details" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Bank or mobile money service").fill("Telebirr");
  await dialog.getByLabel("Name on the account").fill("Selam Seller");
  await dialog.getByLabel(/^Account number/).fill("+251 91 234 5678");
  await dialog.getByLabel(/^Your .* password/).fill(password);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);

  await page.goto("/dashboard/seller");
  await page.getByRole("link", { name: "Add a product" }).first().click();
  await page.getByLabel("Name").fill(jug);
  await page.getByLabel("Category").selectOption({ label: category });
  await expect(page.getByLabel("Category")).toHaveAccessibleDescription("We keep 12% of the price when it sells.");
  await page.getByRole("button", { name: "Continue" }).click();
  await title(page, jug);
  await page.getByLabel("Description").fill("A tall jug, thrown by hand and fired twice.");
  await page.getByLabel("Price in US dollars").fill("25");
  await page.getByLabel("How many you have").fill("4");
  await page.getByLabel("Add photos").setInputFiles(picture);
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(main(page).getByText("Sent for review.")).toBeVisible();

  await admin.goto("/dashboard/admin");
  await (await findInList(admin, main(admin).getByRole("link", { name: "Review " + jug }))).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(main(admin).getByText(jug + " is approved.")).toBeVisible();
  await admin.context().close();

  await openEmail(page, seller, "stall-open", "See your stall");
  await title(page, stall);
  await expect(main(page).getByRole("link", { name: jug }).first()).toBeVisible();
});

test("a visitor finds it, pays without an account, and follows it from the email until it is there", async ({ browser, page }) => {
  await add(page, jug, 2);
  await page.getByRole("button", { name: "Check out, $50.00" }).click();
  await page.getByLabel("Email").fill(visitor);
  await page.getByLabel("Full name").fill("Vera Visitor");
  await fillAddress(page);
  await pay(page, "$53.00");
  expect(await stockOf(jug)).toBe(2);

  // On another device, with nothing but the email.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await openEmail(phone, visitor, "order-confirmation", "View order");
  await expect(main(phone).getByText("Bole Road 14")).toBeVisible();
  await expect(main(phone).getByText(/^To be sent by \d/)).toBeVisible();

  const stallPage = await (await browser.newContext()).newPage();
  await openEmailAndSignIn(stallPage, seller, "seller-new-order", "Manage order");
  const order = main(stallPage).getByRole("listitem").filter({ hasText: "Vera Visitor" });
  await expect(order.locator("address")).toContainText("Bole Road 14");
  await order.getByLabel("Status").selectOption("SHIPPED");
  await order.getByLabel("Courier").selectOption("DHL");
  await order.getByLabel("Tracking number").fill("JD014");
  await order.getByRole("button", { name: "Save and tell the buyer" }).click();
  await expect(main(stallPage).getByRole("status")).toContainText("gets an email with the tracking number");

  await openEmail(phone, visitor, "shipping-update", "View order");
  await title(phone, "Your parcel is on the way");
  await expect(phone.getByRole("link", { name: /^Track parcel/ })).toHaveAttribute("href", /dhl\.com.*JD014/);

  await order.getByLabel("Status").selectOption("DELIVERED");
  await order.getByRole("button", { name: "Save and tell the buyer" }).click();
  await expect(order.getByText(/^Delivered \d/)).toBeVisible();
  await openEmail(phone, visitor, "shipping-update", "View order");
  await expect(main(phone).getByRole("listitem").filter({ hasText: "Delivered" })).toHaveText(/\d\d:\d\d$/);
  await phone.context().close();

  // The stall sees its money coming, but not before the visitor had time to look at it.
  await stallPage.goto("/dashboard/seller/payouts");
  await expect(figure(stallPage, "Later")).toContainText("$47.00");
  await expect(figure(stallPage, "Next payout")).toContainText("$0.00");
  await stallPage.context().close();
});

test("the stall gets its money, and every cent is accounted for", async ({ browser, page }) => {
  await threeWeeksGoBy();
  const admin = await (await browser.newContext()).newPage();
  // Two jugs of $25, less our 12%, and the $3 for delivery.
  await sendPayout(admin, "$47.00", "FT-1");
  await admin.context().close();

  await openEmailAndSignIn(page, seller, "payout", "See what is in it");
  await title(page, "$47.00");
  await expect(main(page).getByText("The reference is FT-1.")).toBeVisible();
  await expect(figure(page, "Marketplace fee")).toContainText("-$6.00");
  await main(page).getByRole("link", { name: "Back to your payouts" }).click();
  await expect(figure(page, "Sent to you so far")).toContainText("$47.00");
  await expect(figure(page, "Later")).toContainText("$0.00");
  expect(await moneyOf()).toEqual({ kept: 5300, fee: 600, forStall: 4700 });
});

test("a buyer gets money back for what can't be sent and for what they return, and the stall is paid for the rest", async ({ browser, page }) => {
  // The first jug went through our check above, so this one doesn't have to.
  const { categoryId, storeId } = await db.product.findFirstOrThrow({ where: { title: jug } });
  await db.product.create({ data: { categoryId, storeId, title: bowl, slug: "journey-bowl-" + run, description: "Fixture", priceCents: 1800, stockQuantity: 3, status: "APPROVED" } });

  // They fill their cart first, and it is still full after they made an account on the way.
  await add(page, jug, 2);
  await add(page, bowl);
  await page.getByRole("link", { name: "sign in", exact: true }).click();
  await page.getByRole("link", { name: "Create an account" }).click();
  await register(page, "Bethel Buyer", buyer);
  await expect(page).toHaveURL(/\/cart$/);
  await page.getByRole("button", { name: "Check out, $68.00" }).click();
  await fillAddress(page);
  await pay(page, "$71.00");
  expect([await stockOf(jug), await stockOf(bowl)]).toEqual([0, 2]);

  // The stall can't send the bowl after all.
  const stallPage = await (await browser.newContext()).newPage();
  await openEmailAndSignIn(stallPage, seller, "seller-new-order", "Manage order");
  // The visitor's order is there too, and this one is newer.
  const order = main(stallPage).getByRole("listitem").filter({ hasText: "Bethel Buyer" });
  await order.getByRole("button", { name: "Cancel or give money back for " + bowl }).click();
  const back = stallPage.getByRole("dialog");
  await expect(back.getByLabel("Dollars back for " + bowl)).toHaveValue("18.00");
  await back.getByLabel("Reason").fill("The glaze needs another week");
  await back.getByRole("button", { name: "Give back $18.00" }).click();
  await expect(main(stallPage).getByText(/gets \$18\.00 back\./)).toBeVisible();
  // All of it went back, and the jugs still can.
  await expect(order.getByRole("button", { name: /money back for/ })).toHaveCount(1);
  await order.getByLabel("Status").selectOption("DELIVERED");
  await order.getByRole("button", { name: "Save and tell the buyer" }).click();
  await expect(order.getByText(/^Delivered \d/)).toBeVisible();

  await page.context().clearCookies();
  await openEmailAndSignIn(page, buyer, "order-refund", "View order");
  await expect(page.getByRole("complementary").getByText(/\$18\.00/).first()).toBeVisible();

  // One of the jugs isn't what they wanted.
  await page.getByRole("button", { name: "Return something to " + stall }).click();
  const ask = page.getByRole("dialog");
  await ask.getByRole("checkbox", { name: new RegExp(jug) }).check();
  await ask.getByLabel("How many of " + jug).selectOption("1");
  await ask.getByLabel("Why?").selectOption("I changed my mind");
  await expect(ask.getByText(`You get $25.00 back when ${stall} has it.`)).toBeVisible();
  await ask.getByRole("button", { name: "Ask " + stall }).click();
  await expect(main(page).getByText(`We asked ${stall}. You get an email when they answer.`)).toBeVisible();

  await openEmail(stallPage, seller, "seller-order-return", "Answer the buyer");
  await stallPage.getByRole("button", { name: "Answer", exact: true }).click();
  const answer = stallPage.getByRole("dialog", { name: "Answer this return" });
  await answer.getByRole("radio", { name: /^Let them send it back/ }).check();
  await answer.getByLabel("Where should they send it?").fill("Bole Road 14, Addis Ababa");
  await answer.getByRole("button", { name: "Send your answer" }).click();
  await expect(main(stallPage).getByText("Saved. We told the buyer where to send it.")).toBeVisible();

  await openEmail(page, buyer, "order-return", "View order");
  await page.getByRole("button", { name: "I’ve sent it" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tell " + stall }).click();
  await expect(main(page).getByText(`Thank you. ${stall} knows that it’s on its way.`)).toBeVisible();

  await openEmail(stallPage, seller, "seller-order-return", "See your returns");
  await stallPage.getByRole("button", { name: "Give money back" }).click();
  await stallPage.getByRole("dialog").getByRole("button", { name: "Give back $25.00" }).click();
  await expect(main(stallPage).getByText("The buyer gets $25.00 back.")).toBeVisible();
  expect(await stockOf(jug)).toBe(1);

  await threeWeeksGoBy();
  const admin = await (await browser.newContext()).newPage();
  // One jug of $25, less our 12%, and the $3 for delivery.
  await sendPayout(admin, "$25.00", "FT-2");
  await admin.context().close();
  await openEmail(stallPage, seller, "payout", "See what is in it");
  await title(stallPage, "$25.00");
  await main(stallPage).getByRole("link", { name: "Back to your payouts" }).click();
  await expect(figure(stallPage, "Sent to you so far")).toContainText("$72.00");
  await stallPage.context().close();
  expect(await moneyOf()).toEqual({ kept: 5300 + 2800, fee: 600 + 300, forStall: 4700 + 2500 });
});

test("a visitor who thinks again gets everything back, and nobody is owed anything for it", async ({ page }) => {
  const before = [await moneyOf(), await stockOf(bowl)];
  await add(page, bowl);
  await page.getByRole("button", { name: "Check out, $18.00" }).click();
  await page.getByLabel("Email").fill(doubter);
  await page.getByLabel("Full name").fill("Dawit Doubter");
  await fillAddress(page);
  await pay(page, "$21.00");
  await openEmail(page, doubter, "order-confirmation", "View order");
  await page.getByRole("button", { name: "Cancel order" }).click();
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(main(page).getByText("Cancelled. You get $21.00 back.")).toBeVisible();
  await title(page, "This order was cancelled");
  expect([await moneyOf(), await stockOf(bowl)]).toEqual(before);

  // The stall hears that it shouldn't send it, and it isn't on its list.
  await openEmailAndSignIn(page, seller, "seller-order-refund", "See your orders");
  await page.goto("/dashboard/seller");
  await title(page, "Nothing to send right now");
});
