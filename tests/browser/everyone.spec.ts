import { test, expect, Locator, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { findBarriers } = require("./axe.cjs");
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const word = "quillon" + run.slice(0, 6).replace(/\d/g, "x").replace(/-/g, "x");
const stall = "Everyone Pots " + run.slice(0, 8);
const password = randomUUID();
const buyer = `everyone-buyer-${run}@example.invalid`;
const seller = `everyone-seller-${run}@example.invalid`;
const photo = "http://127.0.0.1:15130/images/catalog-collection.webp";
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const [shopper, maker] = await Promise.all([buyer, seller].map((email) => db.user.create({ data: { email, fullName: "Ellen Everyone", passwordHash, role: email === seller ? "SELLER" : "BUYER" } })));
  ids.buyer = shopper.id;
  const profile = await db.sellerProfile.create({ data: { userId: maker.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: stall, slug: "everyone-" + run, description: "Fixture stall for tests.", dispatchDays: 1,
    deliveryRates: { create: { place: "ET", priceCents: 400, minDays: 2, maxDays: 4 } } } });
  const category = await db.category.create({ data: { name: "Everyone", slug: "everyone-" + run } });
  const product = (name: string, more: object) => db.product.create({ data: { storeId: store.id, categoryId: category.id, title: `${word} ${name}`, slug: `${name}-${run}`,
    description: "Fixture", priceCents: 1000, stockQuantity: 3, status: "APPROVED", images: { create: Array.from({ length: name === "jug" ? 3 : 1 }, (_, sortOrder) => ({ url: photo, sortOrder })) }, ...more } });
  ids.jug = (await product("jug", { optionNames: ["Colour"], variants: { create: ["Blue", "White"].map((value, sortOrder) => ({ optionValues: [value], sortOrder, stockQuantity: 5 })) } })).id;
  ids.cup = (await product("cup", {})).id;
  ids.bowl = (await product("bowl", {})).id;
  await db.address.create({ data: { userId: shopper.id, label: "Home", line1: "Test Street 1", city: "Addis Ababa", country: "ET", isDefault: true } });
  const sentAt = new Date(Date.now() - 86400000);
  ids.order = (await db.order.create({ data: { buyerId: shopper.id, orderNumber: "EVERY-" + run, status: "DELIVERED", subtotalCents: 1000, totalCents: 1000, placedAt: sentAt, payment: { create: { providerRef: "cs_paid_" + randomUUID(), amountCents: 1000, currency: "USD", status: "PAID" } },
    shippingAddress: { label: "Home", line1: "Test Street 1", city: "Addis Ababa", country: "ET" },
    items: { create: { productId: ids.cup, storeId: store.id, productTitle: word + " cup", unitPriceCents: 1000, quantity: 1, totalCents: 1000, paidCents: 1000, sellerFulfillmentStatus: "DELIVERED", sentAt, deliveredAt: new Date() } } } })).id;
});
test.afterAll(() => db.$disconnect());

/** Where the keyboard is now has to be somewhere, and nothing may cover all of it. */
async function expectToSeeTheKeyboard(page: Page) {
  const at = await page.evaluate(() => {
    const element = document.activeElement!;
    const { left, right, top, bottom } = (element.closest("label") ?? element).getBoundingClientRect();
    const [middleX, middleY] = [(left + right) / 2, (top + bottom) / 2];
    const isSeen = [[middleX, middleY], [middleX, top + 3], [middleX, bottom - 3], [left + 3, middleY], [right - 3, middleY]].some(([x, y]) => {
      const found = document.elementFromPoint(x, y);
      return found && (element.contains(found) || found.contains(element) && !["BODY", "HTML"].includes(found.tagName) || element.closest("label")?.contains(found));
    });
    return { isSeen, name: element === document.body ? "nowhere" : element.outerHTML.slice(0, 160) };
  });
  expect(at, "the keyboard is on " + at.name).toEqual({ isSeen: true, name: expect.not.stringMatching(/^nowhere$/) });
}

async function goTo(page: Page, place: Locator, key: "Tab" | "Shift+Tab" = "Tab") {
  for (let presses = 0; presses < 80; presses++) {
    await page.keyboard.press(key);
    await expectToSeeTheKeyboard(page);
    if (await place.evaluate((element) => element === document.activeElement, undefined, { timeout: 3000 })) return;
  }
  throw new Error(`The ${key} key never came to ${place}.`);
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(buyer);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("someone finds, chooses and changes things with only a keyboard, on a phone-sized screen", async ({ page }) => {
  // Screen readers miss a message that arrives together with its place.
  await page.addInitScript(() => {
    const early: string[] = Object.assign(window, { early: [] }).early;
    new MutationObserver((changes) => changes.flatMap(({ addedNodes }) => [...addedNodes]).forEach((node) => {
      if (!(node instanceof HTMLElement)) return;
      for (const place of [node, ...node.querySelectorAll<HTMLElement>("*")]) if (place.role === "status" && place.innerText.trim()) early.push(place.innerText);
    })).observe(document, { childList: true, subtree: true });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await goTo(page, page.getByRole("link", { name: "Skip to the page" }));
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();

  // Suggestions, and the way out of the menu.
  await page.reload();
  const menu = page.getByRole("button", { name: "Open menu" });
  await goTo(page, menu);
  await page.keyboard.press("Enter");
  await goTo(page, page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Stalls", exact: true }));
  expect(await findBarriers(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await goTo(page, page.getByRole("combobox", { name: "Search products" }).filter({ visible: true }));
  await page.keyboard.type(word + " jug");
  await expect(page.getByRole("option", { name: word + " jug" })).toBeVisible();
  expect(await findBarriers(page)).toEqual([]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: word + " jug" })).toBeVisible();

  // The photos scroll sideways, and the keyboard can do that too.
  const photos = page.getByRole("group", { name: "Photos" });
  await goTo(page, photos);
  expect(await photos.evaluate((strip) => strip.scrollWidth > strip.clientWidth)).toBe(true);

  // The button that says what is missing takes them there.
  await goTo(page, page.getByRole("button", { name: "Choose your colour" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("radio", { name: "Blue" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "White" })).toBeChecked();
  const add = page.getByRole("button", { name: /^Add to cart/ });
  await goTo(page, add);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "It’s in your cart." })).toBeVisible();
  await expect(add).toBeFocused();
  expect((await page.evaluate(() => (window as unknown as { early: string[] }).early)).join()).not.toContain("in your cart");
  expect(await findBarriers(page)).toEqual([]);
  await goTo(page, page.getByRole("link", { name: "Go to your cart" }), "Shift+Tab");
  await page.keyboard.press("Enter");

  // Each button in the cart can be pressed again and again, also when the answer takes a while.
  await page.route(api + "/cart/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    await route.continue();
  });
  const [fewer, more] = ["fewer", "more"].map((which) => page.getByRole("button", { name: `One ${which} ${word} jug, ` }));
  await goTo(page, more);
  for (const quantity of [2, 3]) {
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status", { name: "Quantity " + quantity })).toBeVisible();
    await expect(more).toBeFocused();
  }
  await goTo(page, fewer, "Shift+Tab");
  for (const quantity of [2, 1]) {
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status", { name: "Quantity " + quantity })).toBeVisible();
    await expect(fewer).toBeFocused();
  }
  // As few as it gets: the button says so, and does nothing.
  await expect(fewer).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status", { name: "Quantity 1" })).toBeVisible();
  await expect(fewer).toBeFocused();
});

test("taking things out of the cart leaves the keyboard on what comes next", async ({ page }) => {
  for (const slug of ["cup", "bowl", "jug"]) {
    await page.goto(`/products/${slug}-${run}`);
    if (slug === "jug") await page.getByText("Blue", { exact: true }).click();
    await page.getByRole("button", { name: /^Add to cart/ }).click();
    await expect(page.getByText("It’s in your cart.")).toBeVisible();
  }
  await page.goto("/cart");
  const names = page.locator("article a:not([aria-hidden])");
  await expect(names).toHaveCount(3);
  expect(await findBarriers(page)).toEqual([]);
  const list = await names.allTextContents();
  const remove = (name: string) => page.getByRole("button", { name: "Remove " + name });

  await goTo(page, remove(list[1]));
  await page.keyboard.press("Enter");
  await expect(names).toHaveText([list[0], list[2]]);
  await expect(names.nth(1)).toBeFocused();
  await expect(names.nth(1)).toHaveJSProperty("tabIndex", 0);
  await expect(page.getByRole("status").filter({ hasText: list[1] })).toContainText("is out of your cart.");
  // The last one goes, so the keyboard goes back to the one before it.
  await goTo(page, remove(list[2]));
  await page.keyboard.press("Enter");
  await expect(names).toHaveText([list[0]]);
  await expect(names).toBeFocused();

  // Someone who goes elsewhere while it takes a while stays there.
  await page.goto(`/products/bowl-${run}`);
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await page.getByRole("link", { name: "Go to your cart" }).click();
  await expect(names).toHaveCount(2);
  await page.route(api + "/cart/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await remove(word + " bowl").click();
  const search = page.getByRole("combobox", { name: "Search products" });
  await search.click();
  await expect(names).toHaveCount(1);
  await expect(search).toBeFocused();

  await remove(await names.innerText()).click();
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeFocused();
});

test("the way back leads to the same place in a list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/products?q=" + word);
  const last = page.getByRole("main").getByRole("listitem").last();
  await last.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(200);
  await last.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp("/products/\\w+-" + run));
  await expect(page.getByRole("heading", { level: 1, name: new RegExp("^" + word) })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/q=/);
  await expect(last).toBeVisible();
  // Longer than anything waits before it moves the keyboard.
  await page.waitForTimeout(400);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(40);
});

test("nothing is covered when a laptop shows everything four times as large", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 200 });
  await page.goto(`/products/cup-${run}`);
  const add = page.getByRole("button", { name: /^Add to cart/ });
  await goTo(page, add);
  await page.keyboard.press("Enter");
  await expect(page.getByText("It’s in your cart.")).toBeVisible();
  await expect(page.locator(".bottom-bar")).toHaveCSS("position", "static");
  await goTo(page, page.getByRole("combobox", { name: "Deliver to" }).last());
});

test("the arrow keys can pass every way to sort before one is used", async ({ page }) => {
  await page.goto("/products?q=" + word);
  const sort = page.getByRole("combobox", { name: "Sort by" });
  await sort.focus();
  for (const value of ["newest", "rating_desc", "price_asc", "price_desc"]) {
    await page.keyboard.press("ArrowDown");
    await expect(sort).toHaveValue(value);
  }
  await expect(sort).toBeFocused();
  await expect(page).not.toHaveURL(/sort=/);
  await goTo(page, page.getByRole("button", { name: "Sort", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/sort=price_desc/);
  await expect(page.getByRole("button", { name: "Sort", exact: true })).toHaveCount(0);

  // With a mouse or a finger, choosing is enough.
  await sort.selectOption("price_asc");
  await expect(page).toHaveURL(/sort=price_asc/);
});

test("windows and mistakes keep nobody out", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(buyer);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Enter your email and password." })).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  expect(await findBarriers(page)).toEqual([]);

  await signIn(page);
  await page.goto("/dashboard/orders/" + ids.order);
  for (const [button, act] of [["Return something to " + stall, "Ask " + stall], ["Message " + stall, "Send"], [`Write a review of ${word} cup`, "Post review"]]) {
    const opener = page.getByRole("button", { name: button });
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(await findBarriers(page), button).toEqual([]);
    // Nothing is filled in, so it says what is missing and goes there.
    await dialog.getByRole("button", { name: act.length > 24 ? "Ask the stall" : act, exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(dialog.locator(".text-tomato").first()).toBeVisible();
    await expect(dialog.locator("input:focus, textarea:focus, select:focus")).toHaveCount(1);
    expect(await findBarriers(page), button + ", with a mistake").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  }

  const items = { create: { productId: ids.bowl, quantity: 1 } };
  await db.cart.upsert({ where: { userId: ids.buyer }, create: { userId: ids.buyer, items }, update: { items } });
  await page.goto("/checkout");
  await page.getByText("Another address").click();
  // The only country that this stall sends to.
  await page.getByRole("main").getByRole("combobox", { name: "Country" }).selectOption("ET");
  await page.getByRole("button", { name: /^Continue to Stripe/ }).click();
  await expect(page.locator("[aria-invalid=true]").first()).toBeFocused();
  expect(await findBarriers(page), "a checkout with mistakes").toEqual([]);
});
