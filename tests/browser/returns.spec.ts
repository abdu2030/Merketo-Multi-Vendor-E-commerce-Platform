import { test, expect, Page } from "@playwright/test";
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
const seller = `return-seller-${run}@example.invalid`;
const buyer = `return-buyer-${run}@example.invalid`;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Returns " + run, slug: "returns-" + run } });
  const { sellerProfile } = await db.user.create({ data: { email: seller, fullName: "Tigist Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Return Pots", slug: "return-pots-" + run, description: "Fixture", status: "APPROVED",
      products: { create: ["Return mug", "Return bowl"].map((title) => ({ title, slug: title.toLowerCase().replace(" ", "-") + "-" + run, description: "Fixture", priceCents: 2000, stockQuantity: 5, status: "APPROVED" as const, categoryId })) } } } } } },
    include: { sellerProfile: { include: { store: { include: { products: { orderBy: { id: "asc" } } } } } } } });
  const { id: storeId, products } = sellerProfile!.store!;
  const { id: buyerId } = await db.user.create({ data: { email: buyer, fullName: "Bethel Buyer", passwordHash } });

  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminId + "@example.invalid", fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });

  // Three mugs and a bowl with 10% off, and 6 dollars for delivery.
  const order = async (name: string, who: object, arrived = 3) => {
    const items = products.map(({ id: productId, title }) => {
      const quantity = title === "Return mug" ? 3 : 1;
      return { productId, storeId, productTitle: title, unitPriceCents: 2000, quantity, totalCents: 2000 * quantity, paidCents: 1800 * quantity, sellerFulfillmentStatus: "DELIVERED" as const, sentAt: daysAgo(arrived + 2), deliveredAt: daysAgo(arrived) };
    });
    ids[name] = (await db.order.create({ data: { orderNumber: name + "-" + run, ...who, status: "DELIVERED", placedAt: daysAgo(arrived + 4), subtotalCents: 8000, discountCents: 800, shippingCents: 600, totalCents: 7800,
      shippingAddress: { line1: "Test Street 1", city: "Addis Ababa", country: "ET" }, items: { create: items },
      deliveries: { create: { storeId, priceCents: 600, paidCents: 600, sendBy: daysAgo(arrived + 2), arrivesFrom: daysAgo(arrived + 1), arrivesTo: daysAgo(arrived) } },
      payment: { create: { providerRef: "cs_paid_" + randomUUID(), amountCents: 7800, currency: "USD", status: "PAID" } } } })).id;
  };
  await order("ASK", { buyerId });
  await order("KEEP", { buyerId });
  await order("SELL", { buyerId });
  await order("NO", { buyerId });
  await order("HELP", { buyerId });
  await order("OLD", { buyerId }, 31);
  await order("VISIT", { linkKey: "return-" + run, contactName: "Vera Visitor", contactEmail: "visitor-" + buyer });
});
test.afterAll(async () => {
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await emails.close();
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const returned = (page: Page) => main(page).getByRole("article").filter({ hasText: "Asked " });
const mailTo = async (address: string) => (await emails.getJobs()).filter(({ data }) => data.to === address).map(({ data }) => data);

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

/** A photo as big as a phone makes them. */
const bigPhoto = (page: Page) =>
  page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 4000, height: 3000 });
    canvas.getContext("2d")!.fillRect(500, 500, 900, 900);
    return canvas.toDataURL("image/png").split(",")[1];
  }).then((base64) => ({ name: "crack.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") }));

test("a product says how long someone has to return it, and who pays for that", async ({ page }) => {
  await page.goto("/products/return-mug-" + run);
  await expect(main(page).getByText("30 days to return it")).toBeVisible();
  await expect(main(page).getByText("You pay the postage, unless it’s damaged or not what you ordered.")).toBeVisible();
  await expectToFit(page);
});

test("a buyer asks to return two of three things, with photos", async ({ page }) => {
  await signIn(page, buyer);
  await page.goto("/dashboard/orders/" + ids.OLD);
  await expect(main(page).getByRole("link", { name: "Return mug" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Return something/ })).toHaveCount(0);

  await page.goto("/dashboard/orders/" + ids.ASK);
  await page.getByRole("button", { name: "Return something to Return Pots" }).click();
  const dialog = page.getByRole("dialog", { name: "Return something to Return Pots" });
  const ask = dialog.getByRole("button", { name: "Ask Return Pots" });
  await ask.click();
  await expect(dialog.getByText("Choose what you want to return.")).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: /Return mug/ })).toBeFocused();
  await dialog.getByRole("checkbox", { name: /Return mug/ }).check();
  await ask.click();
  await expect(dialog.getByLabel("Why?")).toBeFocused();
  await dialog.getByLabel("How many of Return mug").selectOption("2");
  await dialog.getByLabel("Why?").selectOption("It’s damaged or doesn’t work");
  await expect(dialog.getByText("You get $36.00 back when Return Pots has it.")).toBeVisible();
  await expect(dialog.getByText("Return Pots pays the postage to get it back.")).toBeVisible();

  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/returns/photos")) sent.push(request.postDataJSON().file.slice(0, 23));
  });
  const photo = await bigPhoto(page);
  await dialog.getByLabel("Add photos").setInputFiles([photo, photo, photo, photo, photo]);
  await expect(dialog.getByRole("button", { name: /^Remove photo/ })).toHaveCount(4);
  await expect(dialog.getByText("You can add 4 photos, so we left out the rest.")).toBeVisible();
  expect(sent).toEqual(Array(4).fill("data:image/jpeg;base64,"));
  await dialog.getByRole("button", { name: "Remove photo 4" }).click();
  await dialog.getByLabel("Add more").setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not a photo") });
  await expect(dialog.getByText("We couldn’t read that photo. Try a JPG or a PNG.")).toBeVisible();
  await expectToFit(page);

  await dialog.getByLabel("Tell them more").fill("Look at www.example.com");
  await ask.click();
  await expect(dialog.getByText("Leave out web and email addresses, and put a space after each full stop.")).toBeVisible();
  await dialog.getByLabel("Tell them more").fill("Both have a crack.\nThe box was fine.");
  await ask.click();
  await expect(main(page).getByText("We asked Return Pots. You get an email when they answer.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(returned(page).getByRole("heading", { level: 3 })).toHaveText("We asked Return Pots about your return");
  await expect(returned(page).getByText("2 × Return mug")).toBeVisible();
  await expect(returned(page).getByRole("link", { name: /from the buyer/ })).toHaveCount(3);
  await expectToFit(page);
  expect((await mailTo(seller)).filter(({ orderId }) => orderId === ids.ASK).map(({ items, kind, news }) => [kind, news, items])).toEqual([["seller-order-return", "ASKED", ["2 × Return mug"]]]);

  // One mug and the bowl are left to return.
  await page.getByRole("button", { name: "Return something to Return Pots" }).click();
  await dialog.getByRole("checkbox", { name: /Return mug/ }).check();
  await expect(dialog.getByLabel("How many of Return mug")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).last().click();
});

/** Two of the three mugs, as the API would have saved it. */
async function askInDatabase(name: string, reason: "CHANGED_MIND" | "NOT_AS_SHOWN") {
  const { id: orderItemId, storeId } = await db.orderItem.findFirstOrThrow({ where: { orderId: ids[name], productTitle: "Return mug" } });
  const { id } = await db.orderReturn.create({ data: { orderId: ids[name], storeId, reason, note: "They are green, not blue.", items: { create: { orderItemId, quantity: 2, amountCents: 3600 } } } });
  return id;
}

/** What the other side does while this page is closed. */
const answer = (name: string, data: object) => db.orderReturn.updateMany({ where: { orderId: ids[name] }, data });

test("a buyer sends it back, and asks Velabro when the stall says no", async ({ page }) => {
  await signIn(page, buyer);
  await page.goto("/dashboard/orders/" + ids.ASK);
  await returned(page).getByRole("button", { name: "Keep it after all" }).click();
  await page.getByRole("dialog", { name: "Keep it after all?" }).getByRole("button", { name: "Cancel" }).click();

  await answer("ASK", { status: "ACCEPTED", answeredBy: "SELLER", answeredAt: new Date(), answer: "Return Pots\nBole Road 14, Addis Ababa" });
  await page.reload();
  await expect(returned(page).getByRole("heading", { level: 3 })).toHaveText("Send it back to Return Pots");
  await expect(returned(page).getByText("Bole Road 14, Addis Ababa")).toBeVisible();
  await expect(returned(page).getByText("Return Pots pays the postage. You get $36.00 back when they have it.")).toBeVisible();
  await expectToFit(page);
  await expect(returned(page).getByText(/^Send it by \d+ /)).toBeVisible();
  await returned(page).getByRole("button", { name: "I’ve sent it" }).click();
  const dialog = page.getByRole("dialog", { name: "On its way to Return Pots" });
  await dialog.getByLabel("Tracking number").fill("https://example.com/JD014");
  await dialog.getByRole("button", { name: "Tell Return Pots" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Enter only the tracking number, in 80 characters or fewer.");
  await dialog.getByLabel("Courier or post office").fill("dhl");
  await dialog.getByLabel("Tracking number").fill("JD014");
  await expectToFit(page);
  await dialog.getByRole("button", { name: "Tell Return Pots" }).click();
  await expect(main(page).getByText("Thank you. Return Pots knows that it’s on its way.")).toBeVisible();
  await expect(returned(page).getByRole("heading", { level: 3 })).toHaveText("On its way back to Return Pots");
  await expect(returned(page).getByText("DHL, JD014")).toBeVisible();
  await expect(returned(page).getByRole("link", { name: /^Track it/ })).toHaveAttribute("href", /JD014/);
  await expect(returned(page).getByRole("button", { name: "Keep it after all" })).toHaveCount(0);

  await answer("ASK", { status: "REFUSED", answeredBy: "SELLER", answer: "They came back in pieces" });
  await page.reload();
  await expect(returned(page).getByText("Return Pots: They came back in pieces")).toBeVisible();
  await returned(page).getByRole("button", { name: "Ask Velabro to look at it" }).click();
  const help = page.getByRole("dialog", { name: "Ask Velabro to look at it" });
  await help.getByRole("button", { name: "Ask Velabro" }).click();
  await expect(help.getByRole("alert")).toBeVisible();
  await help.getByLabel("What should we know?").fill("The courier dropped it. ".repeat(30));
  await help.getByRole("button", { name: "Ask Velabro" }).click();
  await expect(help.getByRole("alert")).toHaveText("Tell us what happened, in 5 to 600 characters.");
  await help.getByLabel("What should we know?").fill("The courier dropped the box.");
  await help.getByRole("button", { name: "Ask Velabro" }).click();
  await expect(returned(page).getByText("We’re looking at it for you.")).toBeVisible();
  await expect(returned(page).getByRole("button")).toHaveCount(0);
  await expectToFit(page);
});

test("a buyer who keeps it can ask again, and hears when the stall was first", async ({ page }) => {
  await signIn(page, buyer);
  await page.goto("/dashboard/orders/" + ids.KEEP);
  const ask = async () => {
    await page.getByRole("button", { name: /^Return something/ }).click();
    await page.getByRole("dialog").getByRole("checkbox", { name: /Return bowl/ }).check();
    await page.getByRole("dialog").getByLabel("Why?").selectOption("It doesn’t fit");
    await page.getByRole("dialog").getByRole("button", { name: "Ask Return Pots" }).click();
    await expect(returned(page)).toHaveCount(1);
  };
  const keep = async () => {
    await returned(page).getByRole("button", { name: "Keep it after all" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes, keep it" }).click();
  };
  await ask();
  await keep();
  await expect(main(page).getByText("You’re keeping it, so there is nothing to send back.")).toBeVisible();
  await expect(returned(page)).toHaveCount(0);

  await ask();
  await db.orderReturn.updateMany({ where: { orderId: ids.KEEP, status: "ASKED" }, data: { status: "REFUSED", answeredBy: "SELLER", answer: "It was made for you" } });
  await keep();
  await expect(main(page).getByRole("alert")).toHaveText("This return has just changed. Look at it again before you decide.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(returned(page).getByText("Return Pots: It was made for you")).toBeVisible();
});

test("a seller says where to send it, and gives the money back when it is there", async ({ page }) => {
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: ids.SELL, productTitle: "Return mug" } });
  const stock = async () => (await db.product.findUniqueOrThrow({ where: { id: item.productId } })).stockQuantity;
  const [before, one] = [await stock(), await askInDatabase("SELL", "NOT_AS_SHOWN")];
  await signIn(page, seller);
  await page.goto("/dashboard/seller");
  await expect(main(page).getByText(/returns? (is|are) waiting for you/)).toBeVisible();
  await main(page).getByRole("link", { name: "See your returns" }).click();
  const card = returned(page).filter({ hasText: "SELL-" + run });
  await expect(card.getByRole("heading", { level: 3 })).toHaveText(/^Answer by \d+ /);
  await expect(card.getByText("The buyer expects $36.00 back. You pay the postage.")).toBeVisible();
  await expect(card.getByText("“They are green, not blue.”")).toBeVisible();
  await expectToFit(page);

  await card.getByRole("button", { name: "Answer" }).click();
  const dialog = page.getByRole("dialog", { name: "Answer this return" });
  const send = dialog.getByRole("button", { name: "Send your answer" });
  await send.click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose what to answer.");
  await dialog.getByRole("radio", { name: /^Let them send it back/ }).check();
  await expect(dialog.getByText("You pay the postage for this one, so also say how")).toBeVisible();
  await send.click();
  await expect(dialog.getByLabel("Where should they send it?")).toBeFocused();
  await dialog.getByLabel("Where should they send it?").fill("P.O.Box 14");
  await send.click();
  await expect(dialog.getByText(/put a space after each full stop/)).toBeVisible();
  await dialog.getByLabel("Where should they send it?").fill("Bole Road 14, Addis Ababa");
  await expectToFit(page);
  await send.click();
  await expect(main(page).getByText("Saved. We told the buyer where to send it.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Waiting for the buyer" }).getByText("SELL-" + run)).toBeVisible();
  expect((await mailTo(buyer)).filter(({ orderId }) => orderId === ids.SELL).map(({ answer, kind, news }) => [kind, news, answer])).toEqual([["order-return", "ACCEPTED", "Bole Road 14, Addis Ababa"]]);

  // The buyer still has it, so nothing goes on sale unless the seller says so.
  await expect(card.getByText(/They have until \d+ .* to send it\./)).toBeVisible();
  await card.getByRole("button", { name: "Give money back" }).click();
  await expect(page.getByRole("dialog").getByLabel("Put it back in the shop")).not.toBeChecked();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click();

  // Someone who starts from the order hears that there is a return.
  await page.goto("/dashboard/seller/orders");
  await main(page).getByRole("listitem").filter({ hasText: "SELL-" + run }).getByRole("button", { name: /money back/ }).first().click();
  await expect(page.getByRole("dialog").getByText("The buyer is returning something from this order.")).toBeVisible();
  await expectToFit(page);
  await page.getByRole("dialog").getByRole("link", { name: "from the return" }).click();
  await expect(page).toHaveURL(/\/seller\/returns$/);

  await db.orderReturn.update({ where: { id: one }, data: { status: "SENT", sentAt: new Date(), courier: "DHL", trackingNumber: "JD2" } });
  await page.reload();
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("On its way back to you");
  await card.getByRole("button", { name: "Give money back" }).click();
  const money = page.getByRole("dialog", { name: "Give money back for this return" });
  await expect(money.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await expect(money.getByLabel("Dollars back for Return mug")).toHaveValue("36.00");
  await expect(money.getByLabel("Put it back in the shop")).toBeChecked();
  await expectToFit(page);
  await money.getByRole("button", { name: "Give back $36.00" }).click();
  await expect(main(page).getByText("The buyer gets $36.00 back.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Done" }).filter({ hasText: "SELL-" + run }).getByRole("heading", { name: "The buyer got $36.00 back" })).toBeVisible();
  expect(await stock()).toBe(before + 2);
});

test("a seller says no, or lets the buyer keep it, and starts with the last address", async ({ page }) => {
  await askInDatabase("NO", "CHANGED_MIND");
  await signIn(page, seller);
  await page.goto("/dashboard/seller/returns");
  const card = returned(page).filter({ hasText: "NO-" + run });
  await card.getByRole("button", { name: "Answer" }).click();
  const dialog = page.getByRole("dialog", { name: "Answer this return" });
  await dialog.getByRole("radio", { name: /^Let them send it back/ }).check();
  await expect(dialog.getByLabel("Where should they send it?")).toHaveValue("Bole Road 14, Addis Ababa");
  await expect(dialog.getByText("The buyer pays the postage.")).toBeVisible();
  await dialog.getByRole("radio", { name: /^Say no/ }).check();
  await dialog.getByLabel("Why?").fill("These were made for you.");
  await dialog.getByRole("button", { name: "Send your answer" }).click();
  await expect(main(page).getByText("Saved. We told the buyer why.")).toBeVisible();
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("You said no");
  await expect(card.getByText("You: These were made for you.")).toBeVisible();

  await card.getByRole("button", { name: "Change the answer" }).click();
  await expect(dialog.getByRole("radio")).toHaveCount(2);
  await dialog.getByRole("radio", { name: /^Give the money back now/ }).check();
  await dialog.getByRole("button", { name: "Choose the amount" }).click();
  const money = page.getByRole("dialog", { name: "Give money back for this return" });
  // The buyer still has it.
  await expect(money.getByLabel("Put it back in the shop")).toHaveCount(0);
  await money.getByLabel("Dollars back for Return mug").fill("10");
  await money.getByRole("button", { name: "Give back $10.00" }).click();
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("The buyer got $10.00 back");
  await expect(card.getByRole("button")).toHaveCount(0);
});

test("an administrator finds a return where the two don't agree, and decides", async ({ page }) => {
  const id = await askInDatabase("HELP", "NOT_AS_SHOWN");
  await signIn(page, adminId + "@example.invalid");
  await page.goto("/dashboard/admin/orders?returns=waiting&search=HELP-" + run);
  await expect(page.getByRole("heading", { name: "No return needs us" })).toBeVisible();
  await answer("HELP", { status: "REFUSED", answeredBy: "SELLER", answeredAt: new Date(), answer: "They were green on the page too.", helpAskedAt: daysAgo(400), helpNote: "The page says blue." });

  await page.reload();
  await expect(main(page).getByRole("link", { name: "HELP-" + run })).toBeVisible();
  await page.goto("/dashboard/admin");
  await main(page).getByRole("listitem").filter({ hasText: "the buyer asked you to decide. Order HELP-" + run }).getByRole("link", { name: /^Review/ }).click();
  const card = returned(page);
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("Return Pots said no");
  await expect(card.getByText("Return Pots: They were green on the page too.")).toBeVisible();
  await expect(card.getByText("The buyer asked Velabro to look at it: “The page says blue.”")).toBeVisible();
  await expectToFit(page);
  await card.getByRole("button", { name: "Answer" }).click();
  const dialog = page.getByRole("dialog", { name: "Answer this return" });
  await expect(dialog.getByRole("radio")).toHaveCount(3);
  await dialog.getByRole("radio", { name: /^Let them send it back/ }).check();
  await expect(dialog.getByText("Return Pots pays the postage for this one")).toBeVisible();
  await dialog.getByLabel("Where should they send it?").fill("Bole Road 14, Addis Ababa");
  await expectToFit(page);
  await dialog.getByRole("button", { name: "Send your answer" }).click();
  await expect(main(page).getByText("Saved. We told the buyer and Return Pots.")).toBeVisible();
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("The buyer can send it back");
  expect([...(await mailTo(buyer)), ...(await mailTo(seller))].filter(({ orderId }) => orderId === ids.HELP).map(({ kind, news }) => [kind, news])).toEqual([["order-return", "ACCEPTED"], ["seller-order-return", "ACCEPTED"]]);

  await page.getByRole("button", { name: "Give money back for Return Pots" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "from the return" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // It has been on its way back for too long, so the money goes back from here.
  await answer("HELP", { status: "SENT", sentAt: daysAgo(12) });
  await page.goto("/dashboard/admin/orders?returns=waiting&search=HELP-" + run);
  await main(page).getByRole("link", { name: "HELP-" + run }).click();
  await expect(card.getByText("The buyer still waits for the money. We have to find out whether Return Pots has it.")).toBeVisible();
  await card.getByRole("button", { name: "Give money back" }).click();
  await page.getByRole("dialog").getByLabel("Put it back in the shop").uncheck();
  await page.getByRole("dialog").getByRole("button", { name: "Give back $36.00" }).click();
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("The buyer got $36.00 back");
  await expect(card.getByRole("button")).toHaveCount(0);
  await expectToFit(page);
  expect(await db.refund.count({ where: { returnId: id, decidedBy: "ADMIN" } })).toBe(1);
});

test("a visitor asks with the link in their email, and gets the delivery back with the rest", async ({ page }) => {
  await page.goto("/orders/return-" + run);
  await page.getByRole("button", { name: "Return something to Return Pots" }).click();
  const dialog = page.getByRole("dialog", { name: "Return something to Return Pots" });
  await dialog.getByRole("checkbox", { name: /Return mug/ }).check();
  await dialog.getByRole("checkbox", { name: /Return bowl/ }).check();
  await dialog.getByLabel("Why?").selectOption("I changed my mind");
  await expect(dialog.getByText("You get $72.00 back when Return Pots has it.")).toBeVisible();
  await expect(dialog.getByText("You pay the postage to send it back.")).toBeVisible();
  await dialog.getByLabel("Why?").selectOption("I got the wrong thing");
  await expect(dialog.getByText("You get $78.00 back when Return Pots has it, with the $6.00 you paid for delivery.")).toBeVisible();
  await dialog.getByRole("button", { name: "Ask Return Pots" }).click();
  await expect(returned(page).getByText("3 × Return mug")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Return something/ })).toHaveCount(0);
});
