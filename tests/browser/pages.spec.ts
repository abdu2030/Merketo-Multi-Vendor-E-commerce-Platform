import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { findBarriers } = require("./axe.cjs");
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const buyer = "pages-buyer-" + run + "@example.invalid";
const seller = "pages-seller-" + run + "@example.invalid";
const newcomer = "pages-newcomer-" + run + "@example.invalid";
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const productSlug = "tumbler-" + run;
const stallName = "Fern & Clay " + run.slice(0, 8);
const waitingProduct = "Halo Stem Vase " + run.slice(0, 8);
let productId: string;
let orderId: string;
// Photos on these pages come from the project itself, so nothing here needs the internet.
const photo = "http://127.0.0.1:15130/images/catalog-collection.webp";

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const parent = await db.category.create({ data: { name: "Kitchen", slug: "kitchen-" + run } });
  const category = await db.category.create({ data: { name: "Tableware", slug: "tableware-" + run, parentId: parent.id } });
  const maker = await db.user.create({ data: { email: seller, fullName: "Liya Maker", passwordHash, role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: maker.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: stallName, slug: "stall-" + run,
    description: "Tableware fired in small runs by two people." } });
  const product = (title: string, status: "APPROVED" | "PENDING_REVIEW", slug: string) => db.product.create({ data: {
    storeId: store.id, categoryId: category.id, title, slug, status, description: "Thrown by hand and fired twice.", priceCents: 2800,
    stockQuantity: 3, images: { create: { url: photo, altText: title } } } });
  productId = (await product("Speckled Cobalt Tumbler with a remarkably long name", "APPROVED", productSlug)).id;
  await product(waitingProduct, "PENDING_REVIEW", "vase-" + run);

  await db.user.create({ data: { email: newcomer, fullName: "Selam Newcomer", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
    store: { create: { name: "A new stall " + run.slice(0, 8), slug: "new-stall-" + run, description: "Baskets from Harar.", openedAt: null,
      products: { create: { categoryId: category.id, title: "Coiled basket with a remarkably long name", slug: "basket-" + run, description: "Woven by hand.", priceCents: 4200, stockQuantity: 2 } } } } } } } });

  const shopper = await db.user.create({ data: { email: buyer, fullName: "Hana Buyer", passwordHash } });
  await db.address.create({ data: { userId: shopper.id, label: "Home", line1: "Test Street", city: "Test City", country: "US", isDefault: true } });
  await db.cart.create({ data: { userId: shopper.id, items: { create: { productId, quantity: 2 } } } });
  await db.notification.create({ data: { userId: shopper.id, title: "Your parcel is on the way", message: "Follow it from your orders." } });
  await db.sellerApplication.create({ data: { userId: shopper.id, storeName: "Kiln", storeDescription: "Cups and bowls made by hand.",
    phone: "+000 555 0100", address: "14 Demo Road" } });
  orderId = (await db.order.create({ data: { buyerId: shopper.id, orderNumber: "PAGES-" + run, status: "PAID", subtotalCents: 2800, totalCents: 2800,
    shippingAddress: { label: "Home", line1: "Test Street", city: "Test City", country: "US" },
    items: { create: { productId, storeId: store.id, productTitle: "Speckled Cobalt Tumbler", unitPriceCents: 2800, quantity: 1, totalCents: 2800 } } } })).id;
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN" },
    create: { id: adminId, email: adminId + "@example.invalid", fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
});
test.afterAll(() => db.$disconnect());

async function signIn(page: Page, email: string, otp?: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (otp) {
    await page.getByLabel("Authenticator code").fill(otp);
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await expect(page).toHaveURL(/\/dashboard$/);
}

// Each test here opens many pages, three sizes of each.
test.describe.configure({ timeout: 180000 });

// Every page has one main heading, fits the screen, keeps nobody out, uses no purple and runs without errors.
// 320 pixels is also what a laptop shows when someone makes everything four times as large.
async function look(page: Page, path: string, heading: string | RegExp) {
  const errors: string[] = [];
  const record = (error: Error) => errors.push(String(error));
  page.on("pageerror", record);
  for (const width of [390, 320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    if (width !== 320) await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading }), path + " at " + width).toBeVisible();
    await page.waitForLoadState("networkidle");
    const seen = await page.evaluate(() => {
      const isPurple = (colour: string) => {
        const [red, green, blue, alpha = 1] = (colour.match(/[\d.]+/g) ?? []).map(Number);
        const most = Math.max(red, green, blue);
        const range = most - Math.min(red, green, blue);
        if (!colour.startsWith("rgb") || !alpha || range < 30 || most === green) return false;
        const hue = most === red ? (((green - blue) / range + 6) % 6) * 60 : ((red - green) / range + 4) * 60;
        return hue > 240 && hue < 335;
      };
      const purple = [...document.querySelectorAll("body *")].filter((element) => {
        const { color, backgroundColor, borderTopColor, fill } = getComputedStyle(element);
        return [color, backgroundColor, borderTopColor, fill].some(isPurple);
      });
      return {
        headings: document.querySelectorAll("h1").length,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        purple: purple.map((element) => element.outerHTML.slice(0, 120))
      };
    });
    expect(seen, path + " at " + width).toEqual({ headings: 1, overflow: expect.any(Number), purple: [] });
    expect(seen.overflow, path + " at " + width + " scrolls sideways").toBeLessThanOrEqual(0);
    expect(await findBarriers(page), path + " at " + width).toEqual([]);
  }
  page.off("pageerror", record);
  expect(errors, path).toEqual([]);
}

test("every page a visitor can open follows the design", async ({ page }) => {
  await look(page, "/", "Everything here has a maker.");
  await look(page, "/products", "Everything");
  await look(page, "/products?categorySlug=tableware-" + run, "Tableware");
  await look(page, "/stalls", "Stalls");
  await look(page, "/saved", "Saved");
  await look(page, "/stalls/stall-" + run, stallName);
  await look(page, "/products?q=nothing-like-this", /Results for/);
  await look(page, "/products/" + productSlug, /Speckled Cobalt Tumbler/);
  await look(page, "/products/no-such-product", "That page has packed up and gone");
  await look(page, "/no-such-page", "That page has packed up and gone");
  await look(page, "/login", "Welcome back");
  await look(page, "/register", "Create an account");
  await look(page, "/password-reset", "Reset your password");
  await look(page, "/verify-email", "Confirm your email");
  await look(page, "/account-closed", "Your account is closed");
  await look(page, "/track", "Track an order");
  await look(page, "/cart", "Cart");
  await look(page, "/about", "A market of independent stalls");
  await look(page, "/returns", "Returns and refunds");
  await look(page, "/terms", "Terms");
  await look(page, "/privacy", "Privacy");
});

test("people can read the rules where they agree to them, and from every page", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Selam Careful");
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: "terms (in a new tab)" }).click();
  const terms = await opened;
  await expect(terms.getByRole("heading", { level: 1, name: "Terms" })).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("Selam Careful");

  for (const [name, heading] of [["About", "A market of independent stalls"], ["Returns", "Returns and refunds"], ["Privacy", "Privacy"]]) {
    await terms.getByRole("contentinfo").getByRole("link", { name, exact: true }).click();
    await expect(terms.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(terms.getByRole("navigation", { name: "About the shop" }).getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
  }
});

test("every page a buyer can open follows the design", async ({ page }) => {
  await signIn(page, buyer);
  await look(page, "/cart", "Cart");
  await look(page, "/checkout", "Checkout");
  await look(page, "/dashboard", "Hello, Hana");
  await look(page, "/dashboard/orders", "Your orders");
  await look(page, "/dashboard/orders/" + orderId, /./);
  await look(page, "/dashboard/notifications", "Notifications");
  await look(page, "/dashboard/following", "Stalls you follow");
  await look(page, "/dashboard/profile", "Your details");
  await look(page, "/dashboard/seller/apply", "Open a stall");
  await look(page, "/dashboard/seller/status", "We’re reading your application");
  await look(page, "/dashboard/seller", "You don’t have a stall yet");
  await look(page, "/dashboard/admin", "This page is for the marketplace team");
});

test("every page a seller can open follows the design, and a new price keeps a product on sale", async ({ page }) => {
  await signIn(page, seller);
  await look(page, "/dashboard/seller", "1 order to send");
  await look(page, "/dashboard/seller/orders", "Orders");
  await look(page, "/dashboard/seller/orders/packing-slips", "Packing slip");
  await look(page, "/dashboard/seller/payouts", "Payouts");
  await look(page, "/dashboard/seller/reviews", "Reviews");
  await look(page, "/dashboard/seller/products", "Products");
  await look(page, "/dashboard/seller/products/new", "Add a product");
  await look(page, "/dashboard/seller/products/stock", "Stock");
  await look(page, "/dashboard/seller/products/" + productId, /^Speckled Cobalt Tumbler/);
  await look(page, "/dashboard/seller/settings", "Stall settings");
  await look(page, "/dashboard/seller/discounts", "Discount codes");
  await look(page, "/dashboard/seller/sale-prices", "Sale prices");
  await page.goto("/dashboard/seller/products");
  await page.getByRole("link", { name: /^Edit Speckled Cobalt Tumbler/ }).click();
  await page.getByLabel("Price in US dollars").fill("31.50");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("It’s still in the shop")).toBeVisible();
  expect(await db.product.findUniqueOrThrow({ where: { id: productId }, select: { priceCents: true, status: true } }))
    .toEqual({ priceCents: 3150, status: "APPROVED" });
});

test("every page of a stall that isn't open yet follows the design", async ({ page }) => {
  await signIn(page, newcomer);
  await look(page, "/dashboard/seller", "4 things left before your stall can open");
  await look(page, "/dashboard/seller/orders", "Orders");
  await look(page, "/dashboard/seller/payouts", "Payouts");
  await look(page, "/dashboard/seller/products", "Products");
  await look(page, "/dashboard/seller/delivery", "Delivery");
  await look(page, "/dashboard/seller/sale-prices", "Sale prices");
  await look(page, "/dashboard/seller/settings", "Stall settings");
});

test("every page an administrator can open follows the design, and approving a product puts it on sale", async ({ page, request }) => {
  // Each code works once and another test may have used this one, so take the next.
  const otp = new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate({ timestamp: Date.now() + 30000 });
  await signIn(page, adminId + "@example.invalid", otp);
  await look(page, "/dashboard/admin", /decisions? waiting/);
  await look(page, "/dashboard/admin?show=products", /decisions? waiting/);
  await look(page, "/dashboard/admin/stuck-payments", "Stuck payments");
  await look(page, "/dashboard/admin/problems", "Problems");
  await look(page, "/dashboard/admin/seller-applications", /stall applications?$/);
  await look(page, "/dashboard/admin/products", /products? to review$/);
  await look(page, "/dashboard/admin/payouts", "Payouts");
  await look(page, "/dashboard/admin/reviews", "Reviews");
  await look(page, "/dashboard/admin/reports", "Reports");
  await look(page, "/dashboard/admin/categories", "Categories");
  await look(page, "/dashboard/admin/discounts", "Discount codes");
  await expect(page.getByRole("button", { name: "Make a code" })).toBeVisible();
  await look(page, "/dashboard/admin/fees", "Fees");
  await look(page, "/dashboard/admin/tax", "Tax");
  await look(page, "/dashboard/admin/team", "Team");
  await look(page, "/dashboard/admin/home", "Home page");
  await look(page, "/dashboard/admin/home/preview", "Everything here has a maker.");
  expect((await request.get(api + "/products/vase-" + run)).status()).toBe(404);
  await page.goto("/dashboard/admin/products");
  await page.getByRole("button", { name: "Approve " + waitingProduct }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(waitingProduct + " is in the shop.")).toBeVisible();
  expect((await request.get(api + "/products/vase-" + run)).status()).toBe(200);
});
