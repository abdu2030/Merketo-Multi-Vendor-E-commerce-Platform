import { test, expect, Page, Route } from "@playwright/test";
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

/** Holds back the first request of this kind, until the test lets it go. */
async function holdFirst(page: Page, method: string, path: string) {
  const [isAsked, isLetGo] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let isFirst = true;
  await page.route(api + path, async (route: Route) => {
    if (route.request().method() === method && isFirst) {
      isFirst = false;
      isAsked.resolve();
      await isLetGo.promise;
    }
    await route.continue();
  });
  return { asked: isAsked.promise, letGo: isLetGo.resolve };
}

async function expectToFit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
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
  await expect(page.getByText("Sent for review. It’s in the shop once we’ve checked it.")).toBeVisible();
  const { images, priceCents, status, stockQuantity } = await read(id);
  expect([images.length, priceCents, status, stockQuantity]).toEqual([1, 1950, "PENDING_REVIEW", 4]);
});

test("photos are dragged into order, or moved with the keyboard", async ({ page }) => {
  const { id, images: [one, two, three] } = await addProduct({ photos: 3, status: "DRAFT" });
  await signIn(page, "/" + id);
  const tile = (index: number) => page.getByRole("img", { name: `Photo ${index}`, exact: true });
  const [from, to] = [await tile(1).boundingBox(), await tile(3).boundingBox()];

  await page.mouse.move(from!.x + 20, from!.y + 20);
  await page.mouse.down();
  await page.mouse.move(to!.x + 30, to!.y + 30, { steps: 8 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await photoIds(id)).toEqual([one.id, two.id, three.id]);
  await page.mouse.move(from!.x + 20, from!.y + 20);
  await page.mouse.down();
  await page.mouse.move(to!.x + 30, to!.y + 30, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText("Moved to place 3 of 3.")).toBeAttached();
  await expect.poll(() => photoIds(id)).toEqual([two.id, three.id, one.id]);

  await page.getByRole("button", { name: "Move photo 3 earlier" }).press("Enter");
  await expect(page.getByRole("button", { name: "Move photo 2 earlier" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Moved to place 1 of 3. It’s the main photo now.")).toBeAttached();
  await expect(page.getByRole("button", { name: "Move photo 1 later" })).toBeFocused();
  await expect.poll(() => photoIds(id)).toEqual([one.id, two.id, three.id]);
  await page.getByRole("button", { name: "Remove photo 2" }).click();
  await expect.poll(() => photoIds(id)).toEqual([one.id, three.id]);
});

test("removing one of 12 photos makes room again, also for someone who uses the keyboard", async ({ page }) => {
  const { id } = await addProduct({ photos: 12, status: "DRAFT" });
  await signIn(page, "/" + id);
  await expect(page.getByLabel("No room for more photos")).toBeDisabled();
  await page.getByRole("button", { name: "Remove photo 5" }).press("Enter");
  await expect(page.getByLabel("Add more")).toBeFocused();
  await expect.poll(async () => (await photoIds(id)).length).toBe(11);
});

test("what someone did on another device stays, and shows up here", async ({ page }) => {
  const { id, images: [first], title } = await addProduct({ status: "DRAFT" });
  await signIn(page, "/" + id);
  await expect(page.getByLabel("Name")).toHaveValue(title);
  const { images: [, late] } = await db.product.update({ where: { id }, include: { images: { orderBy: { sortOrder: "asc" } } },
    data: { description: "Written on a phone, on the bus.", images: { create: { sortOrder: 1, url: first.url + "-late" } }, tags: ["phone"] } });

  await page.getByLabel("Name").fill(title + " one");
  await saved(page);
  await expect(page.getByLabel("Description")).toHaveValue("Written on a phone, on the bus.");
  await expect(page.getByRole("img", { name: "Photo 2", exact: true })).toBeVisible();
  await page.getByLabel("Price in US dollars").fill("21");
  await expect.poll(async () => (await read(id)).priceCents).toBe(2100);
  await saved(page);

  const now = await read(id);
  expect([now.title, now.description, now.tags]).toEqual([title + " one", "Written on a phone, on the bus.", ["phone"]]);
  expect(await photoIds(id)).toEqual([first.id, late.id]);
});

test("typing goes on while a save is slow", async ({ page }) => {
  const { id } = await addProduct({ status: "DRAFT", stockQuantity: 10 });
  await signIn(page, "/" + id);
  const slow = await holdFirst(page, "PATCH", "/seller/products/" + id);
  const box = page.getByLabel("How many you have");
  await box.fill("1");
  await slow.asked;
  await box.pressSequentially("0");
  await page.getByLabel("Description").fill("Longer than it was.");
  slow.letGo();
  await saved(page);
  await expect(box).toHaveValue("10");
  const { description: words, stockQuantity } = await read(id);
  expect([stockQuantity, words]).toEqual([10, "Longer than it was."]);
});

test("a draft that went on sale since this page was opened doesn't save itself any more", async ({ page }) => {
  const { id, title } = await addProduct({ status: "DRAFT" });
  await signIn(page, "/" + id);
  await expect(page.getByLabel("Name")).toHaveValue(title);
  await db.product.update({ where: { id }, data: { status: "APPROVED" } });
  await page.getByLabel("Name").fill("Half a na");
  await expect(page.getByText("This product has changed since you opened it. Look at it again, then save.")).toBeVisible();
  await expect(page.getByText("In the shop", { exact: true })).toBeVisible();
  await page.getByLabel("Name").fill("Half a name");
  await page.waitForTimeout(1600);
  const { status, title: now } = await read(id);
  expect([status, now]).toEqual(["APPROVED", title]);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved. We check what’s new first, so shoppers can’t see it until then.")).toBeVisible();
});

test("a finger drags a photo sideways, and still scrolls the page", async ({ browser }) => {
  const { id, images: [one, two] } = await addProduct({ photos: 2, status: "DRAFT" });
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 700 } });
  const page = await context.newPage();
  await signIn(page, "/" + id);
  const finger = await context.newCDPSession(page);
  const swipe = async (x: number, y: number, dx: number, dy: number) => {
    await finger.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let step = 1; step <= 10; step += 1) await finger.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * step) / 10, y: y + (dy * step) / 10 }] });
    await finger.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const place = async (index: number) => (await page.getByRole("img", { name: `Photo ${index}`, exact: true }).boundingBox())!;

  const first = await place(1);
  await swipe(first.x + 50, first.y + 80, 0, -70);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(20);
  await page.evaluate(() => window.scrollTo(0, 0));
  const [from, to] = [await place(1), await place(2)];
  await swipe(from.x + 50, from.y + 50, to.x - from.x, 4);
  await expect.poll(() => photoIds(id)).toEqual([two.id, one.id]);
  await expectToFit(page);
  await context.close();
});

test("a photo that couldn't be sent can be tried again, and nothing goes for review without it", async ({ page }) => {
  const { id } = await addProduct({ status: "DRAFT" });
  await signIn(page, "/" + id);
  await page.route(api + "/seller/uploads/**", (route) => route.abort());
  await page.getByLabel("Add more").setInputFiles(picture);
  await expect(page.getByText("Couldn’t reach the marketplace.").first()).toBeVisible();
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByText("Some photos couldn’t be added. Try them again, or remove them.")).toBeVisible();
  expect((await read(id)).status).toBe("DRAFT");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Your products" }).click();
  await expect(page.getByLabel("Name")).toBeVisible();
  await page.unroute(api + "/seller/uploads/**");
  const slow = await holdFirst(page, "POST", "/seller/uploads/**");
  await page.getByRole("button", { name: "Try again" }).first().click();
  await slow.asked;
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Your products" }).click();
  await expect(page.getByLabel("Name")).toBeVisible();
  slow.letGo();
  await expect.poll(async () => (await photoIds(id)).length).toBe(2);
  await saved(page);
});

test("the grid takes numbers like a spreadsheet, and the preview shows what isn't saved yet", async ({ page }) => {
  const { id } = await addProduct({ photos: 2, status: "DRAFT", stockQuantity: 0 });
  await signIn(page, "/" + id);
  await page.getByRole("button", { name: "Add options" }).click();
  await page.getByLabel("Option", { exact: true }).fill("Colour");
  await page.getByLabel("Choices").pressSequentially("Blue,Red\n");
  await page.getByRole("button", { name: "Add a second option" }).click();
  await page.getByLabel("Second option").fill("Size");
  await page.getByLabel("Choices").nth(1).pressSequentially("Small,Large\n");
  await page.getByLabel("Same for all").fill("3");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  await page.getByLabel("How many Blue, Large").fill("7");
  await page.getByLabel("How many Blue, Large").press("Enter");
  await expect(page.getByLabel("How many Red, Large")).toBeFocused();
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: "Prices" }).click();
  await expect(page.getByLabel("Price of Red, Large")).toBeDisabled();
  await page.getByLabel("Price of Red, Small").fill("26");
  await saved(page);
  await expect.poll(async () => (await read(id)).variants.map(({ optionValues, priceDeltaCents, stockQuantity }) => [optionValues.join(" "), priceDeltaCents, stockQuantity]))
    .toEqual([["Blue Small", 0, 3], ["Blue Large", 0, 7], ["Red Small", 600, 3]]);

  // Nothing reaches the server from here on.
  await page.route(api + "/seller/products/" + id, (route) => route.abort());
  await page.getByLabel("Name").fill("Not saved yet");
  await page.getByRole("button", { name: "Preview" }).click();
  const preview = page.getByRole("dialog");
  await expect(preview.getByRole("heading", { name: "Not saved yet" })).toBeVisible();
  await expect(preview.getByText("From $20.00")).toBeVisible();
  await preview.locator("label", { hasText: /^Red/ }).click();
  await preview.locator("label", { hasText: /^Large/ }).click();
  await expect(preview.getByText("The stall doesn’t sell this combination.")).toBeVisible();
  await preview.locator("label", { hasText: /^Small/ }).click();
  await preview.getByRole("button", { name: "Add to cart, $26.00" }).click();
  await expect(preview.getByText("This is only a preview.")).toBeVisible();
  expect(await db.cartItem.count({ where: { productId: id } })).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectToFit(page);
  await preview.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: "Preview" })).toBeFocused();
  await expectToFit(page);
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
  await expect(page.getByText("Saved. It’s still in the shop.")).toBeVisible();

  await page.getByLabel("Name").fill(title + " new");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved. We check what’s new first, so shoppers can’t see it until then.")).toBeVisible();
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
  await expect(page.getByText("Saved. It’s still in the shop.")).toBeVisible();
  expect((await read(id)).stockQuantity).toBe(13);
});

test("a draft doesn't push a refused number through, whatever else has changed", async ({ page }) => {
  const { id } = await addProduct({ status: "ARCHIVED" });
  await signIn(page, "/" + id);
  await expect(page.getByLabel("How many you have")).toHaveValue("5");
  await db.product.update({ where: { id }, data: { description: "Written on a phone, on the bus.", stockQuantity: 3 } });
  await page.getByLabel("How many you have").fill("15");
  await expect(page.getByText("Check it, then save again. There are 3 now.")).toBeVisible();
  await expect(page.getByLabel("Description")).toHaveValue("Written on a phone, on the bus.");
  await page.waitForTimeout(1600);
  expect((await read(id)).stockQuantity).toBe(3);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => (await read(id)).stockQuantity).toBe(15);
});

test("removing the options doesn't bring back what was sold", async ({ page }) => {
  const { id, variants: [small] } = await db.product.update({ where: { id: (await addProduct({ stockQuantity: 8, optionNames: ["Size"] })).id }, include: { variants: { orderBy: { sortOrder: "asc" } } },
    data: { variants: { create: [{ optionValues: ["42"], sortOrder: 0, stockQuantity: 3 }, { optionValues: ["43"], sortOrder: 1, stockQuantity: 5 }] } } });
  await signIn(page, "/" + id);
  await page.getByRole("button", { name: "Remove Size" }).click();
  await expect(page.getByRole("button", { name: "Add options" })).toBeFocused();
  await expect(page.getByLabel("How many you have")).toHaveValue("8");
  await db.product.update({ where: { id }, data: { stockQuantity: 7, variants: { update: { where: { id: small.id }, data: { stockQuantity: 2 } } } } });

  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Check it, then save again. Left now: 2 of 42.")).toBeVisible();
  await expect(page.getByLabel("How many you have")).toHaveValue("7");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved. It’s still in the shop.")).toBeVisible();
  const { optionNames, stockQuantity, variants } = await read(id);
  expect([optionNames, stockQuantity, variants]).toEqual([[], 7, []]);
});

test("a seller reads why something was turned down, and can delete it", async ({ page }) => {
  const { id, title } = await addProduct({ status: "PENDING_REVIEW" });
  await signIn(page, "/" + id);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await db.product.update({ where: { id }, data: { status: "REJECTED" } });
  await db.auditLog.create({ data: { action: "PRODUCT_REJECTED", entity: "Product", entityId: id, metadata: { isForSeller: true, reason: "The photo is too dark." } } });
  await page.getByLabel("Name").fill(title + "?");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("We couldn’t put this in the shop: The photo is too dark.")).toBeVisible();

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

test("new numbers for many products are saved together, unless something was sold", async ({ page }) => {
  const [plain, shoe] = [await addProduct(), await addProduct({ title: "Runner " + run.slice(0, 8), stockQuantity: 9, optionNames: ["Size"],
    variants: { create: [{ optionValues: ["42"], sortOrder: 0, stockQuantity: 0 }, { optionValues: ["43"], sortOrder: 1, stockQuantity: 9 }] } })];
  await signIn(page, "");
  await page.getByRole("link", { name: "Change stock" }).click();
  await page.getByLabel("How many " + plain.title).fill("20");
  await page.getByRole("button", { name: "Sold out" }).click();
  // What was typed stays in sight.
  await expect(page.getByLabel("How many " + plain.title)).toHaveValue("20");
  await page.getByLabel("Find a product").fill("runner");
  await expect(page.getByLabel("How many " + plain.title)).toHaveCount(0);
  const sizes = page.getByRole("group", { name: shoe.title });
  await sizes.getByLabel("42").fill("6");
  await db.product.update({ where: { id: plain.id }, data: { stockQuantity: 4 } });
  await page.getByRole("button", { name: "Save 2 changes" }).click();
  await expect(page.getByText("The number in stock has changed since you opened this page.")).toBeVisible();
  expect((await read(shoe.id)).stockQuantity).toBe(9);

  await page.getByLabel("Find a product").fill("");
  await expect(page.getByRole("listitem").filter({ hasText: plain.title })).toContainText("4 now");
  await page.setViewportSize({ width: 390, height: 844 });
  await expectToFit(page);
  const slow = await holdFirst(page, "PATCH", "/seller/products/stock");
  await page.getByRole("button", { name: "Save 2 changes" }).click();
  await slow.asked;
  await sizes.getByLabel("43").fill("11");
  slow.letGo();
  await expect(page.getByText("Saved. 2 numbers changed.")).toBeVisible();
  expect([(await read(plain.id)).stockQuantity, (await read(shoe.id)).stockQuantity]).toEqual([20, 15]);
  await expect(sizes.getByLabel("43")).toHaveValue("11");
  await page.getByRole("button", { name: "Save 1 change" }).click();
  await expect(page.getByText("Saved. 1 number changed.")).toBeVisible();
  expect((await read(shoe.id)).stockQuantity).toBe(17);
});
