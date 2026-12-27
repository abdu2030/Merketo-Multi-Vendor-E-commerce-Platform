import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient, Prisma } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { findBarriers } = require("./axe.cjs");
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const short = run.slice(0, 8);
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const adminEmail = adminId + "@example.invalid";
const buyer = "home-buyer-" + run + "@example.invalid";
const photo = "http://127.0.0.1:15130/images/catalog-collection.webp";
const [tote, cup, bowl] = ["Tote", "Cup", "Bowl"].map((name) => `${name} ${short}`);
const stall = "Reed & Rush " + short;
const usualPage = { draft: Prisma.DbNull, published: Prisma.DbNull, publishedAt: null };

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const category = await db.category.create({ data: { name: "Home page " + short, slug: "home-page-" + run } });
  const maker = await db.user.create({ data: { email: "home-seller-" + run + "@example.invalid", fullName: "Maker", passwordHash, role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: maker.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: stall, slug: "reed-" + run, description: "Woven by the river." } });
  for (const title of [tote, cup, bowl]) {
    await db.product.create({ data: { storeId: store.id, categoryId: category.id, title, slug: title.toLowerCase().replace(" ", "-"), status: "APPROVED",
      description: "For the home page.", priceCents: 4200, stockQuantity: 5, images: { create: { url: photo, altText: title } } } });
  }
  await db.user.create({ data: { email: buyer, fullName: "Buyer", passwordHash } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN" },
    create: { id: adminId, email: adminEmail, fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
});
test.beforeEach(() => db.homePage.updateMany({ data: usualPage }));
test.afterAll(async () => {
  await db.homePage.updateMany({ data: usualPage });
  // Another test makes this person itself, starting as a buyer.
  await db.user.delete({ where: { id: adminId } });
  await db.$disconnect();
});

// Each code works once, so clear it before and after. Other tests may need the same one.
async function adminLogin() {
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  return { email: adminEmail, password, otp: new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate() };
}

async function openEditor(page: Page) {
  const { email, otp } = await adminLogin();
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Authenticator code").fill(otp);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await page.goto("/dashboard/admin/home");
  await expect(page.getByRole("heading", { name: "Main photo" })).toBeVisible();
}

async function addProducts(page: Page, ...titles: string[]) {
  const dialog = page.getByRole("dialog");
  for (const title of titles) {
    await dialog.getByLabel("Find a product").fill(title);
    await dialog.getByRole("button", { name: "Add " + title }).click();
  }
  await dialog.getByRole("button", { name: "Done" }).click();
}

test("an admin builds the home page, sees it first, and then publishes it", async ({ browser, page }) => {
  const shopper = await (await browser.newContext()).newPage();
  await openEditor(page);

  await page.getByRole("button", { name: "Add a tag" }).click();
  await addProducts(page, tote);
  const marker = page.getByRole("button", { name: new RegExp("^Move the tag for " + tote) });
  const frame = (await marker.locator("..").boundingBox())!;
  const dot = (await marker.boundingBox())!;
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width * 0.37, frame.y + frame.height * 0.5, { steps: 4 });
  await page.mouse.up();
  await expect(marker).toHaveAccessibleName(/37% across, 50% down/);
  await marker.press("ArrowRight");
  await marker.press("Shift+ArrowUp");
  await expect(marker).toHaveAccessibleName(/38% across, 40% down/);

  await page.getByLabel("Large words").fill("Woven for the weekend.");
  await page.getByLabel("First stall").selectOption(stall);
  await page.getByRole("button", { name: "Add a collection" }).click();
  await page.getByLabel("Title").fill("Table things " + short);
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText(`Add at least one product to “Table things ${short}”.`)).toBeVisible();
  await page.getByRole("button", { name: "Add products" }).click();
  await addProducts(page, cup, bowl);
  await page.getByRole("button", { name: `Move ${bowl} up` }).click();
  await page.getByRole("button", { name: "Choose a photo" }).click();
  await page.getByRole("dialog").getByLabel("Upload a photo").setInputFiles("apps/web/public/images/catalog-collection.webp");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText(`Say what the photo of “Table things ${short}” shows`)).toBeVisible();
  await page.getByLabel("What the photo shows").fill("Cups on a table");
  await page.getByRole("button", { name: "Preview" }).click();

  // The preview shows it all, and a shopper sees none of it.
  await expect(page.getByText("Shoppers can’t see this yet.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Woven for the weekend." })).toBeVisible();
  await expect(page.getByRole("link", { name: tote + " $42.00", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Shop the list" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Table things " + short })).toBeVisible();
  await shopper.goto("/");
  await expect(shopper.getByRole("heading", { level: 1, name: "Everything here has a maker." })).toBeVisible();
  await expect(shopper.getByRole("heading", { name: "Good gifts under $50" })).toBeVisible();
  expect((await shopper.goto("/collections/table-things-" + short))!.status()).toBe(404);

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("This is what shoppers see now.")).toBeVisible();
  await shopper.goto("/");
  await expect(shopper.getByRole("heading", { level: 1, name: "Woven for the weekend." })).toBeVisible();
  await expect(shopper.getByRole("heading", { name: "This week’s stalls" })).toBeVisible();
  await expect(shopper.getByRole("link", { name: new RegExp("^Visit stall ?, " + stall) })).toBeVisible();
  await expect(shopper.getByRole("heading", { name: "Good gifts under $50" })).toBeHidden();
  await expect(shopper.getByRole("img", { name: "Cups on a table" })).toBeVisible();
  await shopper.getByRole("link", { name: "Shop the list" }).click();
  await expect(shopper).toHaveURL(/\/collections\/table-things-/);
  // In the order the admin chose.
  await expect(shopper.locator("#content li h2")).toHaveText([bowl, cup]);
  expect(await findBarriers(shopper), "a collection").toEqual([]);
  expect(await db.auditLog.count({ where: { action: "HOME_PAGE_PUBLISHED", actorUserId: adminId } })).toBeGreaterThan(0);
  await shopper.context().close();
});

test("the tags stay on their products, show today's price and go when a product does", async ({ page }) => {
  const product = await db.product.findFirstOrThrow({ where: { title: tote } });
  const empty = { photoId: null, photoAlt: "", title: "", text: "" };
  await db.homePage.updateMany({ data: { published: { scene: { ...empty, tags: [{ productId: product.id, x: 37, y: 43 }] }, storeIds: [], collections: [] } } });
  const tag = page.getByRole("link", { name: new RegExp("^" + tote + "\\s*\\$") });

  // The tote is in the same place in the photo, whatever part of it the screen shows.
  for (const width of [1440, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(tag).toBeVisible();
    const [point, box] = await Promise.all([tag.locator("[aria-hidden]").boundingBox(), page.locator("#content img").first().boundingBox()]);
    const scale = Math.max(box!.width / 1440, box!.height / 960);
    const at = (point!.x + point!.width / 2 - box!.x - (box!.width - 1440 * scale) * 0.4) / (1440 * scale);
    expect(at, "at " + width).toBeCloseTo(0.37, 2);
  }

  await db.product.update({ where: { id: product.id }, data: { priceCents: 3900 } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("heading", { name: "In the photo" })).toBeVisible();
  await expect(tag).toHaveText(tote + "$39.00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  await db.product.update({ where: { id: product.id }, data: { stockQuantity: 0 } });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "In the photo" })).toBeHidden();
  await db.product.update({ where: { id: product.id }, data: { priceCents: 4200, stockQuantity: 5 } });
});

test("two admins can't overwrite each other, and unsaved changes aren't lost by accident", async ({ page }) => {
  await openEditor(page);
  await page.getByLabel("Large words").fill("Mine");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Categories" }).click();
  await expect(page.getByLabel("Large words")).toHaveValue("Mine");

  await db.homePage.updateMany({ data: { revision: { increment: 1 } } });
  await page.getByRole("button", { name: "Save for later" }).click();
  await expect(page.getByText("Someone else changed the home page")).toBeVisible();
  await expect(page.getByLabel("Large words")).toHaveValue("Mine");

  page.once("dialog", (dialog) => dialog.accept());
  await page.reload();
  await page.getByLabel("Large words").fill("Ours");
  await page.getByRole("button", { name: "Save for later" }).click();
  await expect(page.getByText("Saved. Shoppers won’t see it until you publish.")).toBeVisible();
  await page.getByRole("button", { name: "Throw them away" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Throw them away" }).click();
  await expect(page.getByLabel("Large words")).toHaveValue("");
  expect((await db.homePage.findFirstOrThrow()).draft).toBeNull();
});

test("a sign-in key that runs out halfway loses no work", async ({ page }) => {
  await openEditor(page);
  await page.getByLabel("Large words").fill("Twenty minutes of work");
  // The key only works for 15 minutes. Send one that the API refuses, like an old one.
  await page.route("**/admin/home/draft", (route) => route.request().method() === "PUT"
    ? route.continue({ headers: { ...route.request().headers(), authorization: "Bearer old" } }) : route.fallback(), { times: 1 });
  const refused = page.waitForResponse((response) => response.url().endsWith("/admin/home/draft") && response.status() === 401);
  await page.getByRole("button", { name: "Save for later" }).click();
  await refused;
  await expect(page.getByText("Saved. Shoppers won’t see it until you publish.")).toBeVisible();
  await expect(page.getByLabel("Large words")).toHaveValue("Twenty minutes of work");
  await expect(page.getByText("Everything is saved.")).toBeVisible();
});

test("only an admin can read or change the draft", async ({ request }) => {
  const token = async (data: object) => {
    const response = await request.post(api + "/auth/login", { data });
    expect(response.status()).toBe(201);
    return (await response.json()).data.accessToken as string;
  };
  const asBuyer = { Authorization: "Bearer " + (await token({ email: buyer, password })) };
  const asAdmin = { Authorization: "Bearer " + (await token(await adminLogin())) };
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  const calls = [["GET", ""], ["GET", "/preview"], ["GET", "/preview/collections/any"], ["PUT", "/draft"], ["POST", "/draft/discard"], ["POST", "/publish"], ["POST", "/photos"]];

  for (const [method, path] of calls) {
    const send = (headers = {}) => request.fetch(api + "/admin/home" + path, { method, headers, ...(method === "GET" ? {} : { data: {} }) });
    expect((await send()).status(), method + path + " signed out").toBe(401);
    expect((await send(asBuyer)).status(), method + path + " as a buyer").toBe(403);
    expect([200, 400, 404], method + path + " as an admin").toContain((await send(asAdmin)).status());
  }
  expect((await (await request.get(api + "/home")).json()).data ?? null).toBeNull();
});
