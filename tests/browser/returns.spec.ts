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
    include: { sellerProfile: { include: { store: { include: { products: true } } } } } });
  const { id: storeId, products } = sellerProfile!.store!;
  const { id: buyerId } = await db.user.create({ data: { email: buyer, fullName: "Bethel Buyer", passwordHash } });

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
  await order("OLD", { buyerId }, 31);
  await order("VISIT", { linkKey: "return-" + run, contactName: "Vera Visitor", contactEmail: "visitor-" + buyer });
});
test.afterAll(async () => {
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
  await expect(page).toHaveURL(/\/dashboard$/);
}

/** A photo as big as a phone makes them. */
const bigPhoto = (page: Page) =>
  page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 4000, height: 3000 });
    canvas.getContext("2d")!.fillRect(500, 500, 900, 900);
    return canvas.toDataURL("image/png").split(",")[1];
  }).then((base64) => ({ name: "crack.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") }));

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
  await expect(returned(page).getByRole("heading")).toHaveText("We asked Return Pots about your return");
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

/** What the other side does while this page is closed. */
const answer = (name: string, data: object) => db.orderReturn.updateMany({ where: { orderId: ids[name] }, data });

test("a buyer sends it back, and asks Velabro when the stall says no", async ({ page }) => {
  await signIn(page, buyer);
  await page.goto("/dashboard/orders/" + ids.ASK);
  await returned(page).getByRole("button", { name: "Keep it after all" }).click();
  await page.getByRole("dialog", { name: "Keep it after all?" }).getByRole("button", { name: "Cancel" }).click();

  await answer("ASK", { status: "ACCEPTED", answeredBy: "SELLER", answeredAt: new Date(), answer: "Return Pots\nBole Road 14, Addis Ababa" });
  await page.reload();
  await expect(returned(page).getByRole("heading")).toHaveText("Send it back to Return Pots");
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
  await expect(returned(page).getByRole("heading")).toHaveText("On its way back to Return Pots");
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
