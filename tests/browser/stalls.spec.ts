import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const short = run.slice(0, 8);
const password = randomUUID();
const email = (who: string) => who + "-stalls-" + run + "@example.invalid";
const slug = "fern-clay-" + run;
const name = "Fern & Clay " + short;
const photo = "http://127.0.0.1:15130/images/catalog-collection.webp";
let storeId: string;
let closedId: string;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const [cups, vases] = await Promise.all(["Cups", "Vases"].map((title) => db.category.create({ data: { name: title + " " + short, slug: title.toLowerCase() + "-" + run } })));

  async function openStall(who: string, stall: object, bio?: string, status: "APPROVED" | "SUSPENDED" = "APPROVED") {
    const user = await db.user.create({ data: { email: email(who), fullName: who, passwordHash, role: "SELLER" } });
    const profile = await db.sellerProfile.create({ data: { userId: user.id, status: "APPROVED", bio, phone: "+000 555 0199" } });
    return (await db.store.create({ data: { name, slug, description: "Cups and vases thrown by hand.", ...stall, sellerProfileId: profile.id, status } })).id;
  }
  const list = (title: string, categoryId: string, status: "APPROVED" | "ARCHIVED" = "APPROVED") => db.product.create({ data: { storeId, categoryId, title, status,
    slug: title.toLowerCase().replace(/ /g, "-") + "-" + run, description: "Fired twice.", priceCents: 2800, stockQuantity: 9, images: { create: { url: photo, altText: title } } } });

  storeId = await openStall("maker", {}, "Two potters sharing one studio.");
  closedId = await openStall("closed", { name: "Closed " + short, slug: "closed-" + run }, undefined, "SUSPENDED");
  const pieces = [await list("Speckled Tumbler", cups.id), await list("Halo Vase", vases.id), await list("Retired Mug", cups.id, "ARCHIVED")];

  await db.user.create({ data: { email: email("shopper"), fullName: "Hana Shopper", passwordHash } });
  for (let n = 0; n < 7; n++) {
    const buyer = await db.user.create({ data: { email: email("buyer" + n), fullName: "Buyer " + n, passwordHash } });
    await db.review.create({ data: { productId: pieces[n % 3].id, buyerId: buyer.id, rating: n ? 5 : 1, comment: "Review number " + n, createdAt: new Date(Date.now() - n * 60000) } });
  }
});
test.afterAll(() => db.$disconnect());

async function signIn(page: Page, who: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email(who));
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
const pieces = (page: Page) => page.getByRole("region", { name: "Products", exact: true }).getByRole("heading", { level: 2 });

test("a visitor finds a stall's words, pieces and reviews on its own page", async ({ page }) => {
  await page.goto("/products/speckled-tumbler-" + run);
  await page.getByRole("link", { name: "Visit stall" }).first().click();
  await expect(page).toHaveURL(new RegExp("/stalls/" + slug + "$"));
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText("Two potters sharing one studio.")).toBeVisible();
  await expect(page.getByText("You have 30 days to return what you bought.")).toBeVisible();
  await expect(page.getByText("You pay the postage, unless it’s damaged or not what you ordered.")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("555 0199");
  await expect(pieces(page)).toHaveText(["Halo Vase", "Speckled Tumbler"]);

  await page.getByRole("navigation", { name: "In this stall" }).getByRole("link", { name: "Cups" }).click();
  await expect(pieces(page)).toHaveText(["Speckled Tumbler"]);
  await expect(page).toHaveURL(new RegExp("category=cups-" + run));

  await page.getByRole("searchbox", { name: "Search this stall" }).fill("halo");
  await page.keyboard.press("Enter");
  await expect(pieces(page)).toHaveText(["Halo Vase"]);
  await page.getByRole("searchbox", { name: "Search this stall" }).fill("no-such-thing");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Nothing here matches “no-such-thing”" })).toBeVisible();

  // The bad review of the retired mug still counts, but it doesn't link to a page that's gone.
  await expect(page.getByText("from 7 verified")).toBeVisible();
  await expect(page.getByText(/^Review number/)).toHaveCount(6);
  await page.getByRole("button", { name: "Show more reviews" }).click();
  await expect(page.getByText(/^Review number/)).toHaveCount(7);
  // The button is gone, so the keyboard goes on with the first new review.
  await expect(page.locator(":focus").getByText(/^Review number/)).toHaveText((await page.getByText(/^Review number/).allTextContents())[6]);
  await expect(page.getByRole("button", { name: "Show more reviews" })).toHaveCount(0);
  await expect(page.getByText("bought something that’s no longer on sale")).toHaveCount(2);
  await expect(page.locator("body")).not.toContainText("Retired Mug");
});

test("old addresses still lead to the stall, and a closed stall can't be opened or followed", async ({ page, request }) => {
  await page.goto("/products?storeSlug=" + slug);
  await expect(page).toHaveURL(new RegExp("/stalls/" + slug + "$"));

  expect((await page.goto("/stalls/closed-" + run))?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "That page has packed up and gone" })).toBeVisible();
  expect((await request.get(api + "/stalls/closed-" + run + "/reviews")).status()).toBe(404);

  const { data } = await (await request.get(api + "/stalls/" + slug)).json();
  expect(data).toMatchObject({ name, averageRating: 4.43, reviewCount: 7 });
  expect(JSON.stringify(data)).not.toMatch(/phone|userId|sellerProfile|example\.invalid/);

  for (const send of [request.get, request.put, request.delete]) {
    expect((await send.call(request, api + "/follows/" + storeId)).status()).toBe(401);
  }
  const { data: session } = await (await request.post(api + "/auth/login", { data: { email: email("buyer0"), password } })).json();
  expect((await request.put(api + "/follows/" + closedId, { headers: { Authorization: "Bearer " + session.accessToken } })).status()).toBe(404);
});

test("a shopper follows a stall, finds it in their account and stops again", async ({ page }) => {
  await page.goto("/stalls/" + slug);
  await expect(page.getByRole("link", { name: "Sign in to follow" })).toBeVisible();

  const other = await db.user.findUniqueOrThrow({ where: { email: email("buyer1") } });
  await db.storeFollow.create({ data: { userId: other.id, storeId } });
  await signIn(page, "shopper");
  await page.goto("/dashboard/following");
  await expect(page.getByRole("heading", { name: "You don’t follow any stalls yet" })).toBeVisible();

  await page.goto("/stalls/" + slug);
  await expect(page.getByRole("button", { name: "Follow stall" })).toBeEnabled();
  await page.getByRole("button", { name: "Follow stall" }).press("Enter");
  await expect(page.getByText("You follow this stall.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop following" })).toBeFocused();
  await page.reload();
  await expect(page.getByRole("button", { name: "Stop following" })).toBeVisible();

  await page.getByRole("link", { name: "See all you follow" }).click();
  await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  await page.getByRole("link", { name: new RegExp("^Visit stall ?, " + name) }).click();
  await page.getByRole("button", { name: "Stop following" }).click();
  await expect(page.getByRole("button", { name: "Follow stall" })).toBeVisible();
  // Someone else who follows it still does.
  expect(await db.storeFollow.findMany({ where: { storeId }, select: { userId: true } })).toEqual([{ userId: other.id }]);
});

test("a seller changes what the page says and shows", async ({ page }) => {
  await signIn(page, "maker");
  await page.goto("/dashboard/seller/settings");
  // Nobody chose a colour yet, so the one that shoppers see now is ticked.
  await expect(page.getByRole("group", { name: "Colour of your awning" }).getByRole("radio", { checked: true })).toHaveCount(1);
  await page.getByText("Blue", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Blue", exact: true })).toBeChecked();
  await page.getByLabel(/^What you sell/).fill("Pots for people who cook.");
  await page.getByLabel(/^Your story/).fill("");
  await page.getByLabel(/^How you send orders/).fill("We fire on Tuesdays.");
  await page.getByLabel(/^Returns/).fill("Send it back unused.");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved. Shoppers see your changes right away.")).toBeVisible();
  await page.getByLabel("Add a photo of your stall").setInputFiles({ name: "stall.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
  await expect(page.getByText("Saved. Shoppers see your new photo right away.")).toBeVisible();

  await page.getByRole("link", { name: "your stall’s page" }).click();
  await expect(page.getByRole("img", { name: "A photo from " + name })).toBeVisible();
  await expect(page.locator("main .awning-cobalt").first()).toBeVisible();
  const about = page.locator("#about");
  await expect(about).toContainText("Pots for people who cook.");
  await expect(about).toContainText("We fire on Tuesdays.");
  await expect(about).toContainText("You have 30 days to return what you bought. Send it back unused.");
  await expect(page.locator("body")).not.toContainText("Two potters");
});

test("a seller takes a break, and until the stall opens again shoppers can look but not buy", async ({ browser, page }) => {
  const shopper = await (await browser.newContext()).newPage();
  const vase = "/products/halo-vase-" + run;
  await shopper.goto(vase);
  await shopper.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(shopper.getByText("It’s in your cart.")).toBeVisible();

  const day = new Date(Date.now() + 10 * 24 * 60 * 60_000).toISOString().slice(0, 10);
  const inWords = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC", year: "numeric" }).format(new Date(day));
  await signIn(page, "maker");
  await page.goto("/dashboard/seller");
  await page.getByRole("button", { name: "Pause stall" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Pause your stall" });
  await dialog.getByLabel(/^Open again on/).fill(day);
  await dialog.getByRole("button", { name: "Pause stall" }).click();
  await expect(page.getByText(`Your stall is on a break, and opens again on ${inWords}.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Open again" })).toBeFocused();

  const why = `${name} is taking a break. It opens again on ${inWords}.`;
  await shopper.goto("/stalls/" + slug);
  await expect(shopper.getByText(why)).toBeVisible();
  await expect(pieces(shopper)).toHaveText(["Halo Vase", "Speckled Tumbler"]);
  await expect(shopper.getByText("On a break", { exact: true })).toHaveCount(2);
  await expect(shopper.locator("#about")).not.toContainText("Order today");
  await shopper.goto(vase);
  await expect(shopper.getByText(why)).toBeVisible();
  await expect(shopper.getByRole("button", { name: /^Add to cart/ })).toHaveCount(0);
  await shopper.goto("/products?categorySlug=vases-" + run);
  await expect(shopper.locator("main")).not.toContainText("Halo Vase");
  await shopper.goto("/cart");
  await expect(shopper.getByText(why)).toBeVisible();
  await expect(shopper.getByRole("button", { name: /^Check out/ })).toBeDisabled();
  await expect(shopper.getByRole("button", { name: "One more Halo Vase" })).toBeDisabled();

  await page.goto("/dashboard/seller/settings");
  await page.getByRole("button", { name: "Change the day" }).click();
  await page.getByRole("dialog", { name: "When do you open again?" }).getByLabel(/^Open again on/).fill("");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Your stall is on a break until you open it again.")).toBeVisible();
  await page.getByRole("button", { name: "Open again" }).click();
  await expect(page.getByRole("button", { name: "Pause stall" })).toBeFocused();
  await expect(page.getByText("Your stall is on a break")).toHaveCount(0);

  await shopper.reload();
  await expect(shopper.getByRole("button", { name: /^Check out/ })).toBeEnabled();
  await shopper.goto(vase);
  await expect(shopper.getByRole("button", { name: /^Add to cart/ })).toBeVisible();
  await shopper.context().close();
});
