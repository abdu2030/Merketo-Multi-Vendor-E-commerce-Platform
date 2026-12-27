import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const email = (who: string) => who + "-saved-" + run + "@example.invalid";
const photo = "http://127.0.0.1:15130/images/catalog-collection.webp";
const ids: Record<string, string> = {};
let blue43: string;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const category = await db.category.create({ data: { name: "Kept " + run.slice(0, 8), slug: "kept-" + run } });
  const seller = await db.user.create({ data: { email: email("maker"), fullName: "Maker", passwordHash, role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: seller.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: "Keep " + run.slice(0, 8), slug: "keep-" + run, description: "Fixture stall.", status: "APPROVED" } });
  for (const [title, stockQuantity] of [["Tall Cup", 9], ["Wide Bowl", 0], ["Old Plate", 4]] as const) {
    const slug = title.toLowerCase().replace(" ", "-") + "-" + run;
    ids[title] = (await db.product.create({ data: { storeId: store.id, categoryId: category.id, title, slug, description: "Fired twice.", priceCents: 2800, stockQuantity, status: "APPROVED",
      images: { create: { url: photo, altText: title } } } })).id;
  }
  const shoe = await db.product.create({ data: { storeId: store.id, categoryId: category.id, title: "Knit Shoe", slug: "knit-shoe-" + run, description: "Light.", priceCents: 9000, stockQuantity: 3, status: "APPROVED",
    optionNames: ["Colour", "Size"], variants: { create: [["Blue", "42", 3], ["Blue", "43", 0], ["Red", "42", 0]].map(([colour, size, stock], sortOrder) =>
      ({ optionValues: [String(colour), String(size)], stockQuantity: Number(stock), sortOrder })) } }, include: { variants: true } });
  blue43 = shoe.variants.find(({ optionValues }) => optionValues.join() === "Blue,43")!.id;
  for (const who of ["shopper", "other"]) await db.user.create({ data: { email: email(who), fullName: who, passwordHash } });
});
test.afterAll(() => db.$disconnect());

async function signIn(page: Page, who: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email(who));
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
const heart = (page: Page, title: string) => page.getByRole("button", { name: "Save " + title, exact: true });
const cards = (page: Page) => page.getByRole("main").getByRole("listitem").getByRole("heading", { level: 2 });
const savedBy = async (who: string) => (await db.savedProduct.findMany({ where: { user: { email: email(who) } }, orderBy: { createdAt: "desc" }, include: { product: true } })).map(({ product }) => product.title);

test("a visitor saves without an account, and signing in keeps the list", async ({ page }) => {
  await page.goto("/saved");
  await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();

  await page.goto("/stalls/keep-" + run);
  for (const title of ["Tall Cup", "Wide Bowl", "Old Plate"]) {
    await heart(page, title).press("Enter");
    await expect(heart(page, title)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(page).toHaveURL(new RegExp("/stalls/keep-" + run + "$"));
  await page.getByRole("status").getByRole("link", { name: "See your list" }).click();
  await expect(page.getByText("This list is only on this device.")).toBeVisible();
  await expect(cards(page)).toHaveText(["Old Plate", "Wide Bowl", "Tall Cup"]);

  // Something taken off stays in sight until the page opens again.
  await heart(page, "Old Plate").click();
  await expect(heart(page, "Old Plate")).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await expect(cards(page)).toHaveText(["Wide Bowl", "Tall Cup"]);

  await signIn(page, "shopper");
  await page.getByRole("banner").getByRole("link", { name: "Saved" }).click();
  await expect(cards(page)).toHaveText(["Wide Bowl", "Tall Cup"]);
  await expect(page.getByText("This list is only on this device.")).toHaveCount(0);
  expect(await savedBy("shopper")).toEqual(["Wide Bowl", "Tall Cup"]);
  expect(await savedBy("other")).toEqual([]);

  // The list belongs to the account now, so it leaves this device with its owner.
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Welcome back" })).toBeVisible();
  await page.goto("/saved");
  await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
});

test("someone who is signed in saves to their account, and hears about it when that fails", async ({ page }) => {
  await signIn(page, "other");
  await page.goto("/products/tall-cup-" + run);
  await heart(page, "Tall Cup").click();
  await expect.poll(() => savedBy("other")).toEqual(["Tall Cup"]);
  await page.reload();
  await expect(heart(page, "Tall Cup")).toHaveAttribute("aria-pressed", "true");

  await page.route(api + "/saved/**", (route) => route.abort());
  await heart(page, "Tall Cup").click();
  const problem = page.getByRole("status").filter({ hasText: "Couldn’t reach" });
  await expect(problem).not.toContainText("Saved.");
  await problem.getByRole("button", { name: "Close" }).click();
  await expect(problem).toHaveCount(0);
  await expect(heart(page, "Tall Cup")).toHaveAttribute("aria-pressed", "true");
  await page.unroute(api + "/saved/**");
  await heart(page, "Tall Cup").click();
  await expect.poll(() => savedBy("other")).toEqual([]);
  await expect(heart(page, "Tall Cup")).toHaveAttribute("aria-pressed", "false");
});

test("a list says when something on it is no longer on sale, and nobody else can read it", async ({ page, request }) => {
  const shopper = await db.user.findUniqueOrThrow({ where: { email: email("other") } });
  await db.savedProduct.createMany({ data: ["Tall Cup", "Old Plate"].map((title) => ({ userId: shopper.id, productId: ids[title] })) });
  await db.product.update({ where: { id: ids["Old Plate"] }, data: { status: "ARCHIVED" } });
  await signIn(page, "other");
  await page.goto("/saved");
  await expect(cards(page)).toHaveText(["Tall Cup"]);
  await expect(page.getByText("1 thing you saved isn’t on sale right now.")).toBeVisible();

  expect((await request.get(api + "/saved")).status()).toBe(401);
  expect((await request.post(api + "/saved", { data: { productIds: [ids["Tall Cup"]] } })).status()).toBe(401);
  expect((await request.delete(api + "/saved/" + ids["Tall Cup"])).status()).toBe(401);
});

test("people ask for an email when a size or a saved thing is back", async ({ page }) => {
  await page.goto("/products/knit-shoe-" + run);
  await expect(page.getByRole("button", { name: /Email me/ })).toHaveCount(0);
  await page.getByText("Blue", { exact: true }).click();
  await page.getByText("43 (sold out)", { exact: true }).click();
  await expect(page.getByText("Blue, 43 is sold out.")).toBeVisible();
  await page.getByRole("button", { name: /^Email me when it’s back/ }).click();
  await expect(page.getByLabel("Your email")).toBeFocused();
  await page.getByLabel("Your email").fill(email("visitor"));
  await page.keyboard.press("Enter");
  await expect(page.getByText("We’ll email " + email("visitor") + " once, when it’s back.")).toBeVisible();

  // Red doesn't come in 43, so there is nothing to wait for.
  await page.getByText("Red (sold out)", { exact: true }).click();
  await expect(page.getByText("The stall doesn’t sell this combination.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Email me/ })).toHaveCount(0);

  const shopper = await db.user.findUniqueOrThrow({ where: { email: email("shopper") } });
  await db.savedProduct.createMany({ data: { userId: shopper.id, productId: ids["Wide Bowl"] }, skipDuplicates: true });
  await signIn(page, "shopper");
  await page.goto("/saved");
  await page.getByRole("button", { name: /^Email me when it’s back ?: Wide Bowl$/ }).click();
  await expect(page.getByText("We’ll email " + email("shopper") + " once, when it’s back.")).toBeVisible();
  expect(await db.stockAlert.findMany({ where: { email: { in: [email("visitor"), email("shopper")] } }, orderBy: { createdAt: "asc" }, select: { email: true, productId: true, variantId: true } }))
    .toEqual([{ email: email("visitor"), productId: expect.any(String), variantId: blue43 }, { email: email("shopper"), productId: ids["Wide Bowl"], variantId: null }]);
});
