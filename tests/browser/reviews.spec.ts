import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const short = run.slice(0, 8);
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const seller = `review-seller-${run}@example.invalid`;
const buyer = `review-buyer-${run}@example.invalid`;
const shoe = "/products/review-shoe-" + run;
const words = "Three weeks of daily runs, and they still look new.";
let orderId: string;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Reviews " + run, slug: "reviews-" + run } });
  const { sellerProfile } = await db.user.create({ data: { email: seller, fullName: "Tigist Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Review Shoes", slug: "review-shoes-" + run, description: "Fixture", status: "APPROVED",
      products: { create: ["Review shoe", "Review mug", "Review belt"].map((title) => ({ title, slug: title.toLowerCase().replace(" ", "-") + "-" + run, description: "Fixture", priceCents: 2000, stockQuantity: 5, status: "APPROVED" as const, categoryId })) } } } } } },
    include: { sellerProfile: { include: { store: { include: { products: { orderBy: { id: "asc" } } } } } } } });
  const { id: storeId, products } = sellerProfile!.store!;
  const { id: buyerId } = await db.user.create({ data: { email: buyer, fullName: "Bethel Alemu Buyer", passwordHash } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminId + "@example.invalid", fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
  const order = (who: object) => db.order.create({ data: { orderNumber: randomUUID(), ...who, status: "DELIVERED", subtotalCents: 6000, totalCents: 6000, shippingAddress: { line1: "Test Street 1", city: "Addis Ababa", country: "ET" },
    items: { create: products.map(({ id: productId, title }) => ({ productId, storeId, productTitle: title, optionLabel: title === "Review shoe" ? "Colour: Blue, Size: EU 42" : null, unitPriceCents: 2000, quantity: 1, totalCents: 2000,
      sellerFulfillmentStatus: title === "Review belt" ? "PROCESSING" as const : "DELIVERED" as const })) } } });

  orderId = (await order({ buyerId })).id;
  await order({ linkKey: "review-" + run, contactName: "Vera Visitor", contactEmail: "visitor-" + buyer });
});
test.afterAll(async () => {
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const reviewsOf = (page: Page) => page.locator("#reviews").getByRole("article");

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

test("a buyer reviews what they got with the keyboard, and everyone sees it with its photos", async ({ page }) => {
  await signIn(page, buyer);
  await page.goto(shoe);
  await expect(page.getByText("No reviews yet. If you buy this, yours could be the first.")).toBeVisible();
  await page.getByRole("link", { name: "Review it from your order" }).click();
  await expect(page).toHaveURL(/\/dashboard\/orders$/);

  await page.goto("/dashboard/orders/" + orderId);
  // The belt is still at the stall.
  await expect(page.getByRole("button", { name: /^Write a review/ })).toHaveCount(2);
  await page.getByRole("button", { name: "Write a review of Review shoe" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Review Review shoe" });
  const post = dialog.getByRole("button", { name: "Post review" });
  await post.press("Enter");
  await expect(dialog.getByText("Choose 1 to 5 stars.")).toBeVisible();
  await expect(dialog.getByRole("radio", { name: "1 star" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  for (const stars of ["3 stars", "4 stars"]) {
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByRole("radio", { name: stars })).toBeChecked();
  }
  await post.press("Enter");
  const comment = dialog.getByLabel("What should other buyers know?");
  await expect(dialog.getByText("Write at least 10 characters about it.")).toBeVisible();
  await expect(comment).toBeFocused();
  await comment.fill("Cheaper at www.example.com");
  await dialog.getByText("Runs small").click();
  await dialog.getByLabel("The size you usually wear (optional)").fill("EU 41");
  const photo = { name: "worn.webp", mimeType: "image/webp", buffer: await (await page.request.get("/images/catalog-collection.webp")).body() };
  await dialog.getByLabel("Add photos").setInputFiles([photo, photo]);
  await expect(dialog.getByRole("button", { name: /^Remove photo/ })).toHaveCount(2);
  await expectToFit(page);
  await post.click();
  await expect(dialog.getByText("Leave out web and email addresses, and put a space after each full stop.")).toBeVisible();
  await expect(comment).toBeFocused();
  await comment.fill(words);
  await post.click();

  await expect(page.getByText("Thank you. Your review is posted.")).toBeVisible();
  const own = page.getByRole("region", { name: "Your review of Review shoe" });
  await expect(own).toContainText("Bought Blue, EU 42, usually wears EU 41. Runs small.");
  await expect(own).toBeFocused();
  await expect(page.getByRole("button", { name: /^Write a review/ })).toHaveCount(1);
  await expectToFit(page);

  await page.goto(shoe);
  await expect(reviewsOf(page)).toHaveCount(1);
  await expect(reviewsOf(page)).toContainText(words);
  await expect(reviewsOf(page)).toContainText("Bethel B.");
  await expect(page.locator("body")).not.toContainText("Alemu");
  await expect(page.locator("#reviews")).toContainText("4.0from 1 verified");
  await page.getByRole("button", { name: "Photo 2 from Bethel B., larger" }).click();
  const photos = page.getByRole("dialog", { name: "Photos from Bethel B." });
  await expect(photos.getByRole("img")).toHaveCount(2);
  await expect(photos.getByRole("img").first()).toHaveAccessibleName("Photo 2 from Bethel B.");
  await expectToFit(page);
  await page.keyboard.press("Escape");
  await expect(photos).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Photo 2 from Bethel B., larger" })).toBeFocused();
  await expectToFit(page);
});

test("someone without an account reviews from their link, and can take it back", async ({ page }) => {
  await page.goto(shoe);
  await expect(page.getByRole("link", { name: "Review it from your order" })).toHaveAttribute("href", "/track");
  await page.goto("/orders/review-" + run);
  await page.getByRole("button", { name: "Write a review of Review mug" }).click();
  const dialog = page.getByRole("dialog", { name: "Review Review mug" });
  // Nobody buys a mug in a size.
  await expect(dialog.getByText("How does it fit?")).toHaveCount(0);
  await dialog.getByText("2 stars").locator("..").click();
  await dialog.getByLabel("What should other buyers know?").fill("Smaller than it looks.");
  await dialog.getByRole("button", { name: "Post review" }).click();
  const own = page.getByRole("region", { name: "Your review of Review mug" });
  await expect(own).toContainText("Vera V.");

  await own.getByRole("button", { name: "Delete your review" }).click();
  await page.getByRole("dialog", { name: "Delete your review?" }).getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page.getByText("Your review is gone. You can write a new one.")).toBeVisible();
  await expect(own).toHaveCount(0);
  // The keyboard goes on from the place where the review was.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Write a review of Review mug" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
});

test("the stall finds the review, and replies to it", async ({ page }) => {
  await signIn(page, seller);
  await page.goto("/dashboard/seller/reviews");
  await page.getByRole("button", { name: "Without a reply (1)" }).click();
  const review = main(page).getByRole("article");
  await expect(review).toContainText("Bought Review shoe, Blue, EU 42, usually wears EU 41. Runs small.");
  await expect(main(page)).not.toContainText(buyer);
  await review.getByRole("button", { name: "Reply to Bethel B." }).click();
  const dialog = page.getByRole("dialog", { name: "Reply to Bethel B." });
  await expect(dialog).toContainText(`Bethel B. gave it 4 stars: “${words}”`);
  await dialog.getByLabel("Your reply").fill("Write to shoes@example.com");
  await dialog.getByRole("button", { name: "Post your reply" }).click();
  await expect(dialog.getByText("Leave out web and email addresses, and put a space after each full stop.")).toBeVisible();
  await expectToFit(page);
  await dialog.getByLabel("Your reply").fill("Thank you, Bethel!");
  await dialog.getByRole("button", { name: "Post your reply" }).click();
  await expect(page.getByText("Posted. Everyone can read it now.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "You’ve replied to all of them" })).toBeVisible();

  await page.getByRole("button", { name: "All" }).click();
  await review.getByRole("button", { name: "Change your reply to Bethel B." }).click();
  await expect(dialog.getByLabel("Your reply")).toHaveValue("Thank you, Bethel!");
  await dialog.getByLabel("Your reply").fill("Thank you! The next ones are wider.");
  await dialog.getByRole("button", { name: "Save your reply" }).click();
  await expect(review).toContainText("Review Shoes repliedThank you! The next ones are wider.");
  await expectToFit(page);
  await page.goto(shoe);
  await expect(reviewsOf(page)).toContainText("Review Shoes repliedThank you! The next ones are wider.");

  await page.goto("/dashboard/seller/reviews");
  await review.getByRole("button", { name: "Delete your reply to Bethel B." }).click();
  await page.getByRole("dialog", { name: "Delete your reply?" }).getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page.getByRole("button", { name: "Without a reply (1)" })).toBeVisible();
  await expect(review).not.toContainText("replied");
});

test("a visitor reports a review, and an administrator decides about it", async ({ page }) => {
  await db.review.updateMany({ where: { orderItem: { orderId } }, data: { reply: "You have odd feet.", repliedAt: new Date() } });
  await page.goto(shoe);
  await page.getByRole("button", { name: "Report the review from Bethel B." }).click();
  const report = page.getByRole("dialog", { name: "What is wrong with this review?" });
  await report.getByRole("button", { name: "Send report" }).click();
  await expect(report.getByRole("alert")).toHaveText("Choose what is wrong with it.");
  await expect(report.getByRole("radio").first()).toBeFocused();
  await report.getByText("It’s rude or hateful").click();
  await report.getByLabel("Tell us more (optional)").fill("The reply is " + short);
  await expectToFit(page);
  await report.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Thank you. We’ll have a look at it.")).toBeFocused();
  await expect(reviewsOf(page)).toContainText("You have odd feet.");

  await signIn(page, adminId + "@example.invalid");
  await page.goto("/dashboard/admin");
  await page.getByRole("navigation", { name: "Marketplace" }).getByRole("link", { name: /^Reviews/ }).click();
  const review = main(page).getByRole("article").filter({ hasText: words }).filter({ hasText: short });
  await expect(review).toContainText("It’s rude or hateful");
  await expect(review.getByRole("link", { name: "See the order" })).toHaveAttribute("href", "/dashboard/admin/orders/" + orderId);
  await expectToFit(page);
  await review.getByRole("button", { name: /^Remove the reply/ }).click();
  const decide = (name: string) => page.getByRole("dialog", { name });
  await decide("Remove the stall’s reply?").getByLabel("Reason").fill("It’s rude to the buyer.");
  await decide("Remove the stall’s reply?").getByRole("button", { name: "Remove the reply" }).click();
  await expect(page.getByText("Removed. The stall gets an email with your reason.")).toBeVisible();
  await expect(review).toHaveCount(0);

  const { id } = await db.review.findFirstOrThrow({ where: { orderItem: { orderId } } });
  await db.reviewReport.create({ data: { reviewId: id, reason: "PRIVATE_DETAILS", note: short } });
  await page.reload();
  await expect(review).not.toContainText("odd feet");
  await review.getByRole("button", { name: /^Take it down/ }).click();
  await decide("Take this review down?").getByRole("button", { name: "Take it down" }).click();
  await expect(decide("Take this review down?").getByRole("alert")).toHaveText("Write at least 5 characters.");
  await decide("Take this review down?").getByLabel("Reason").fill("It names someone.");
  await decide("Take this review down?").getByRole("button", { name: "Take it down" }).click();
  await expect(page.getByText("Taken down. The buyer gets an email with your reason.")).toBeVisible();
  await page.getByRole("button", { name: "Taken down" }).click();
  const gone = main(page).getByRole("article").filter({ hasText: words }).first();
  await expect(gone).toContainText("Why it’s gone: It names someone.");
  await expectToFit(page);

  // Another administrator is first.
  await gone.getByRole("button", { name: /^Put it back/ }).click();
  await db.review.update({ where: { id }, data: { status: "APPROVED" } });
  await decide("Put this review back?").getByRole("button", { name: "Yes, put it back" }).click();
  await expect(page.getByText("This review has changed in the meantime. Have another look at it.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await db.review.update({ where: { id }, data: { status: "REJECTED" } });
});

test("a review that we took down says so to its writer, and to nobody else", async ({ page }) => {
  await page.goto(shoe);
  await expect(page.getByText("No reviews yet. If you buy this, yours could be the first.")).toBeVisible();
  await signIn(page, buyer);
  await page.goto("/dashboard/orders/" + orderId);
  const own = page.getByRole("region", { name: "Your review of Review shoe" });
  await expect(own).toContainText("We took your review down, so only you can see it. It names someone.");
  await expect(own.getByRole("button", { name: "Delete your review" })).toHaveCount(0);
  await expectToFit(page);
  await expect(main(page)).toContainText(words);
});
