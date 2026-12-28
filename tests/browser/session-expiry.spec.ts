import { test, expect, Page } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { accessSecret, api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const address = (name: string) => `expiry-${name}-${run}@example.invalid`;
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  for (const name of ["shopper", "neighbour", "seller"]) {
    ids[name] = (await db.user.create({ data: { email: address(name), fullName: name, passwordHash, role: name === "seller" ? "SELLER" : "BUYER" } })).id;
  }
  const category = await db.category.create({ data: { name: "Expiry", slug: "expiry-" + run } });
  const profile = await db.sellerProfile.create({ data: { userId: ids.seller, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: "Expiry stall", slug: "expiry-" + run, description: "Fixture stall for tests." } });
  await db.product.create({ data: { storeId: store.id, categoryId: category.id, title: "Patient mug", slug: "patient-mug-" + run, description: "Fixture",
    priceCents: 1250, stockQuantity: 9, status: "APPROVED" } });
});
test.beforeEach(async () => {
  await db.cartItem.deleteMany({ where: { cart: { userId: { in: Object.values(ids) } } } });
});
test.afterAll(() => db.$disconnect());

/** Signs in, and lets a test skip the 15 minutes after which the API stops accepting a token. */
async function signIn(page: Page, name: string) {
  const old = new Set<string>();
  const calls: string[] = [];
  let latest = "";
  await page.route(api + "/**", async (route) => {
    const request = route.request();
    const token = request.headers().authorization?.replace("Bearer ", "");
    calls.push(`${request.method()} ${request.url().slice(api.length)}`);
    await (token && old.has(token) ? route.continue({ headers: { ...request.headers(), authorization: "Bearer " + expired(token) } }) : route.continue());
  });
  page.on("response", async (response) => {
    if (/\/auth\/(login|refresh)$/.test(response.url()) && response.ok() && response.request().method() === "POST") {
      latest = (await response.json()).data.accessToken;
    }
  });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(address(name));
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return {
    count: (call: string) => calls.filter((other) => other === call).length,
    sent: (start: string) => calls.filter((call) => call.startsWith(start)).length,
    async expire() {
      await page.waitForLoadState("networkidle");
      await expect.poll(() => latest !== "" && !old.has(latest)).toBe(true);
      old.add(latest);
      calls.length = 0;
    }
  };
}

/** The same token, issued an hour earlier. */
function expired(token: string) {
  const [header, body] = token.split(".");
  const payload = JSON.parse(Buffer.from(body, "base64url").toString());
  const data = header + "." + Buffer.from(JSON.stringify({ ...payload, iat: payload.iat - 3600, exp: payload.exp - 3600 })).toString("base64url");
  return data + "." + createHmac("sha256", accessSecret).update(data).digest("base64url");
}

const RENEW = "POST /auth/refresh";
const mug = "/products/patient-mug-" + run;
const signInLink = (page: Page) => page.getByRole("banner").getByRole("link", { name: "Sign in" }).first();
const addToCart = (page: Page) => page.getByRole("button", { name: /^Add to cart/ });
const inCart = async (name: string) => (await db.cartItem.findMany({ where: { cart: { userId: ids[name] } } })).reduce((sum, { quantity }) => sum + quantity, 0);

test("a shopper can still add to the cart after a long look around", async ({ page }) => {
  const session = await signIn(page, "shopper");
  await page.goto(mug);
  await expect(addToCart(page)).toBeVisible();

  // Twice, because the new token runs out as well.
  for (const quantity of [1, 2]) {
    await session.expire();
    await addToCart(page).click();
    await expect(page.getByText("It’s in your cart.")).toBeVisible();
    await expect.poll(() => inCart("shopper")).toBe(quantity);
    expect(session.count(RENEW)).toBe(1);
  }
});

test("several requests at once renew the sign-in once", async ({ page }) => {
  const session = await signIn(page, "seller");
  await session.expire();
  await page.getByRole("link", { name: "Your stall" }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => session.sent("GET /seller/")).toBeGreaterThan(3);
  await expect(page.getByText("Loading")).toHaveCount(0);
  await expect(page.getByText(/expired|signed out/)).toHaveCount(0);
  expect(session.count(RENEW)).toBe(1);
});

test("a long form keeps what was typed, and saves it", async ({ page }) => {
  const session = await signIn(page, "seller");
  await page.goto("/dashboard/seller/settings");
  await page.getByLabel("What you sell").fill("Mugs for people who take their time.");
  await page.getByLabel(/^Your story/).fill("Written over twenty slow minutes.");
  await session.expire();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved. Shoppers see your changes right away.")).toBeVisible();
  await expect(page.getByLabel(/^Your story/)).toHaveValue("Written over twenty slow minutes.");
  // Loading the settings again would have replaced anything typed since.
  expect(session.count("GET /seller/store/settings")).toBe(0);
  expect(session.count(RENEW)).toBe(1);
  expect((await db.store.findFirstOrThrow({ where: { slug: "expiry-" + run } })).description).toBe("Mugs for people who take their time.");
});

test("an outage during a renewal keeps the form, and signs nobody out", async ({ page }) => {
  const session = await signIn(page, "seller");
  await page.goto("/dashboard/seller/settings");
  await page.getByLabel(/^Your story/).fill("Typed during an outage.");
  await session.expire();
  await page.route(api + "/auth/refresh", (route) => route.abort());
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("The marketplace isn’t answering. Wait a minute, then try again.")).toBeVisible();
  await expect(page.getByLabel(/^Your story/)).toHaveValue("Typed during an outage.");
  await page.unroute(api + "/auth/refresh");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved. Shoppers see your changes right away.")).toBeVisible();
  await expect(page.getByLabel(/^Your story/)).toHaveValue("Typed during an outage.");
});

test("a sign-in that has really ended asks the person to sign in again", async ({ page }) => {
  const endSessions = () => db.refreshToken.updateMany({ where: { userId: ids.shopper, revokedAt: null }, data: { revokedAt: new Date(0) } });
  const session = await signIn(page, "shopper");
  await page.goto(mug);
  await expect(addToCart(page)).toBeVisible();
  await session.expire();
  await endSessions();
  await addToCart(page).click();
  await expect(page.getByText("You’ve been signed out. Please sign in again.")).toBeVisible();
  await expect(signInLink(page)).toBeVisible();
  expect(session.count(RENEW)).toBe(1);
  expect(await inCart("shopper")).toBe(0);

  const next = await signIn(page, "shopper");
  await next.expire();
  await endSessions();
  await page.getByRole("link", { name: "Orders" }).first().click();
  await expect(page).toHaveURL(/\/login\?to=dashboard\/orders$/);
  await expect(page.getByText("You’ve been signed out. Sign in again to carry on.")).toBeVisible();
  await expect(page.getByText(address("shopper"))).toHaveCount(0);
  // Without its search, this page would show the slips of every order.
  await page.goto("/dashboard/seller/orders/packing-slips?order=one");
  await expect(page).toHaveURL(/\/login$/);
});

test("signing out wins over a renewal that is still under way", async ({ page }) => {
  const session = await signIn(page, "shopper");
  await session.expire();
  const rotated = await db.refreshToken.count({ where: { userId: ids.shopper, replacedByTokenId: { not: null } } });
  let release!: () => void;
  const signedOut = new Promise<void>((resolve) => { release = resolve; });
  // The API agrees to the renewal first, and its answer arrives after the sign-out.
  await page.route(api + "/auth/refresh", async (route) => { const response = await route.fetch(); await signedOut; await route.fulfill({ response }); });
  const renewal = page.waitForRequest(api + "/auth/refresh");
  await page.getByRole("link", { name: "Orders" }).first().click();
  await renewal;
  await expect.poll(() => db.refreshToken.count({ where: { userId: ids.shopper, replacedByTokenId: { not: null } } })).toBeGreaterThan(rotated);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  const answer = page.waitForResponse(api + "/auth/refresh");
  release();
  await answer;
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText(/You’ve been signed out/)).toHaveCount(0);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  expect(await db.refreshToken.count({ where: { userId: ids.shopper, revokedAt: null } })).toBe(0);
});

test("a tab stops as well when another tab couldn’t finish signing out", async ({ context, page }) => {
  const session = await signIn(page, "shopper");
  await page.goto(mug);
  await expect(addToCart(page)).toBeVisible();
  const otherTab = await context.newPage();
  await otherTab.route(api + "/auth/logout", (route) => route.abort());
  await otherTab.goto("/dashboard");
  await otherTab.getByRole("button", { name: "Sign out" }).click();
  await expect(otherTab.getByRole("heading", { name: "We couldn’t finish signing you out" })).toBeVisible();
  await session.expire();
  await addToCart(page).click();
  await expect(signInLink(page)).toBeVisible();
  expect(session.count(RENEW)).toBe(0);
  expect(await inCart("shopper")).toBe(0);
  await expect.poll(() => db.refreshToken.count({ where: { userId: ids.shopper, revokedAt: null } })).toBe(0);
});

test("a request is never sent again for someone else who signed in", async ({ context, page }) => {
  const session = await signIn(page, "shopper");
  await page.goto(mug);
  await expect(addToCart(page)).toBeVisible();
  const otherTab = await context.newPage();
  await otherTab.goto("/dashboard");
  await otherTab.getByRole("button", { name: "Sign out" }).click();
  await expect(otherTab).toHaveURL(/\/login$/);
  await signIn(otherTab, "neighbour");
  await session.expire();
  await addToCart(page).click();
  await expect(page.getByText("Someone else has signed in on this browser")).toBeVisible();
  expect(await inCart("neighbour")).toBe(0);
  expect(await inCart("shopper")).toBe(0);
});
