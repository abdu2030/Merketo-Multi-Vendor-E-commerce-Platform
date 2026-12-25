import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const seller = "editor-seller-" + run + "@example.invalid";
const description = "Thrown by hand, and fired twice in a small kiln.";
const picture = "apps/web/public/images/seller-studio.webp";

let categoryId: string;
let storeId: string;

test.beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: "Editor " + run.slice(0, 8), slug: "editor-" + run } })).id;
  const { sellerProfile } = await db.user.create({ data: { email: seller, fullName: "Liya Maker", passwordHash: await hash(password, 8), role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "Editor stall", slug: "editor-" + run, description: "Fixture", status: "APPROVED" } } } } }, include: { sellerProfile: { include: { store: true } } } });
  storeId = sellerProfile!.store!.id;
});
test.afterAll(() => db.$disconnect());

const addProduct = ({ photos = 1, ...data }: Record<string, unknown> & { photos?: number } = {}) => db.product.create({
  data: { storeId, categoryId, title: "Mug " + randomUUID().slice(0, 8), slug: randomUUID(), description, priceCents: 2000, stockQuantity: 5, status: "APPROVED",
    images: { create: Array.from({ length: photos }, (_, sortOrder) => ({ sortOrder, url: "http://127.0.0.1:15130/images/catalog-collection.webp?" + randomUUID() })) }, ...data },
  include: { images: { orderBy: { sortOrder: "asc" } } }
});
const read = (id: string) => db.product.findUniqueOrThrow({ where: { id }, include: { images: { orderBy: { sortOrder: "asc" } }, variants: { orderBy: { sortOrder: "asc" } } } });
const photoIds = async (id: string) => (await read(id)).images.map((image) => image.id);
const saved = (page: Page) => expect(page.getByText("Saved", { exact: true })).toBeVisible();

async function signIn(page: Page, path: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(seller);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/seller/products" + path);
}

test("a draft starts with a name, saves itself, and goes for review when nothing is missing", async ({ page }) => {
  const title = "Tumbler " + randomUUID().slice(0, 8);
  await signIn(page, "");
  await page.getByRole("link", { name: "Add a product" }).first().click();
  await page.getByLabel("Name").fill(title);
  await page.getByLabel("Category").selectOption({ label: "Editor " + run.slice(0, 8) });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText("Still needed: a photo, a description of at least 20 characters, a price.")).toBeVisible();
  const { id } = await db.product.findFirstOrThrow({ where: { title } });

  await page.getByLabel("Description").fill("Half a");
  await saved(page);
  await expect.poll(async () => (await read(id)).description).toBe("Half a");
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByText("It still needs a photo, a description of at least 20 characters, a price.")).toBeVisible();

  // The page is left in the middle of a sentence. What was typed is saved, and the list knows it already.
  await page.getByLabel("Name").fill(title + " two");
  await page.getByLabel("Description").fill(description);
  await page.getByRole("link", { name: "Your products" }).click();
  await page.getByRole("link", { name: "Edit " + title + " two" }).click();
  await expect(page.getByLabel("Description")).toHaveValue(description);

  await page.getByLabel("Price in US dollars").fill("nineteen");
  await expect(page.getByText("Enter a price in dollars, such as 19.99, up to 1,000,000.")).toBeVisible();
  // One number that can't be right doesn't hold back the rest, and the page says so.
  await page.getByLabel("Price in US dollars").fill("2000000");
  await page.getByLabel("Description").fill(description + " Yes.");
  await expect.poll(async () => (await read(id)).description).toBe(description + " Yes.");
  await expect(page.getByText("Not all saved")).toBeVisible();
  await page.getByLabel("Price in US dollars").fill("19.50");
  await page.getByLabel("How many you have").fill("4");
  await page.getByLabel("Add photos").setInputFiles(picture);
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByText("Sent for review. It goes on sale once we’ve checked it.")).toBeVisible();
  const { images, priceCents, status, stockQuantity } = await read(id);
  expect([images.length, priceCents, status, stockQuantity]).toEqual([1, 1950, "PENDING_REVIEW", 4]);
});

test("removing one of 12 photos makes room again, also for someone who uses the keyboard", async ({ page }) => {
  const { id } = await addProduct({ photos: 12, status: "DRAFT" });
  await signIn(page, "/" + id);
  await expect(page.getByLabel("No room for more photos")).toBeDisabled();
  await page.getByRole("button", { name: "Remove photo 5" }).press("Enter");
  await expect(page.getByLabel("Add more")).toBeFocused();
  await expect.poll(async () => (await photoIds(id)).length).toBe(11);
});

test("something on sale is only saved when asked, and new words are checked first", async ({ page }) => {
  const { id, title } = await addProduct();
  await signIn(page, "/" + id);
  await page.getByLabel("Price in US dollars").fill("25");
  await expect(page.getByText("Not saved yet")).toBeVisible();
  await page.waitForTimeout(1600);
  expect((await read(id)).priceCents).toBe(2000);
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Your products" }).click();
  await expect(page.getByLabel("Price in US dollars")).toHaveValue("25");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved. It’s still on sale.")).toBeVisible();

  await page.getByLabel("Name").fill(title + " new");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved. We check what’s new first, so it’s off sale until then.")).toBeVisible();
  const { priceCents, status } = await read(id);
  expect([priceCents, status]).toEqual([2500, "PENDING_REVIEW"]);
  await page.getByRole("button", { name: "Take it back to drafts" }).click();
  await expect(page.getByText("It’s a draft again. Only you can see it.")).toBeVisible();
});

test("a sale in the meantime isn't undone, and the seller sees the new number", async ({ page }) => {
  const { id } = await addProduct();
  await signIn(page, "/" + id);
  await page.getByLabel("How many you have").fill("15");
  await db.product.update({ where: { id }, data: { stockQuantity: 3 } });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Check it, then save again. There are 3 now.")).toBeVisible();
  expect((await read(id)).stockQuantity).toBe(3);
  await page.getByLabel("How many you have").fill("13");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved. It’s still on sale.")).toBeVisible();
  expect((await read(id)).stockQuantity).toBe(13);
});

test("a seller reads why something was turned down, and can delete it", async ({ page }) => {
  const { id, title } = await addProduct({ status: "PENDING_REVIEW" });
  await signIn(page, "/" + id);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await db.product.update({ where: { id }, data: { status: "REJECTED" } });
  await db.auditLog.create({ data: { action: "PRODUCT_REJECTED", entity: "Product", entityId: id, metadata: { isForSeller: true, reason: "The photo is too dark." } } });
  await page.getByLabel("Name").fill(title + "?");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("We couldn’t put this on sale: The photo is too dark.")).toBeVisible();

  // It can't be deleted at first. Nothing that was typed is lost.
  await page.route(api + "/seller/products/" + id, (route) => (route.request().method() === "DELETE" ? route.abort() : route.continue()));
  await page.getByLabel("Name").fill(title + "!");
  await page.getByRole("button", { name: "Delete this product" }).click();
  await page.getByRole("button", { name: "Delete it" }).click();
  await expect(page.getByRole("dialog").getByText("Couldn’t reach the marketplace.")).toBeVisible();
  await expect.poll(async () => (await read(id)).title).toBe(title + "!");
  await page.unroute(api + "/seller/products/" + id);

  const saves: string[] = [];
  page.on("request", (request) => (request.method() === "PATCH" ? saves.push(request.url()) : undefined));
  await page.getByRole("button", { name: "Keep it" }).click();
  await page.getByLabel("Name").fill(title + "!!");
  await page.getByRole("button", { name: "Delete this product" }).click();
  await page.getByRole("button", { name: "Delete it" }).click();
  await expect(page).toHaveURL(/\/dashboard\/seller\/products$/);
  await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  expect(await db.product.count({ where: { id } })).toBe(0);
  await page.waitForTimeout(1500);
  expect(saves).toEqual([]);
});
