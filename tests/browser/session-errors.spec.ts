import { test, expect, Page, Route } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, web, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const password = randomUUID();
const email = "renewal-" + randomUUID() + "@example.invalid";
// Pages wait for a web font. Skip it, so a slow connection cannot slow these tests down.
test.use({ launchOptions: { args: ["--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND"] } });

let userId: string;

test.beforeAll(async () => {
  userId = (await db.user.create({ data: { email, fullName: "Renewal Buyer", passwordHash: await hash(password, 8) } })).id;
});
test.afterAll(() => db.$disconnect());

async function signIn(page: Page, currentPassword = password) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(currentPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expectSignedIn(page);
}

async function expectSignedIn(page: Page) {
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
}

type Answer = (route: Route) => Promise<void>;
const answer = (status: number, headers: Record<string, string> = {}): Answer => (route) => route.fulfill({
  status,
  headers: { "Access-Control-Allow-Origin": web, "Access-Control-Allow-Credentials": "true", ...headers },
  json: { success: false, message: "Fixture answer " + status }
});
const failures: Record<string, Answer> = {
  "a failed connection": (route) => route.abort(),
  "too many requests": answer(429),
  "a bad gateway": answer(502),
  "an unavailable service": answer(503)
};

// Give these answers to the next requests, then let the API answer. Returns the time of each request.
async function answerRequests(page: Page, path: string, answers: Answer[]) {
  const times: number[] = [];
  await page.unroute(api + path);
  await page.route(api + path, async (route) => {
    times.push(Date.now());
    const next = answers[times.length - 1];
    await (next ? next(route) : route.continue());
  });
  return times;
}

const answerRenewals = (page: Page, answers: Answer[]) => answerRequests(page, "/auth/refresh", answers);
const answerSignOuts = (page: Page, answers: Answer[]) => answerRequests(page, "/auth/logout", answers);
const always = (failure: Answer) => Array<Answer>(50).fill(failure);
const problem = (page: Page) => page.getByRole("heading", { name: "We couldn’t load your account" });

for (const [name, failure] of Object.entries(failures)) {
  test(name + " during a sign-in renewal does not sign the person out", async ({ page }) => {
    await signIn(page);
    const renewals = await answerRenewals(page, [failure]);
    await page.reload();
    await expectSignedIn(page);
    expect(renewals).toHaveLength(2);
  });
}

test("a longer outage offers another try, and shows no account details meanwhile", async ({ page }) => {
  await signIn(page);
  const renewals = await answerRenewals(page, always(failures["an unavailable service"]));
  await page.reload();
  await expect(problem(page)).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(page.getByText("Renewal Buyer")).toHaveCount(0);

  // It must stop asking by itself.
  const asked = renewals.length;
  expect(asked).toBeLessThanOrEqual(4);
  await page.waitForTimeout(6000);
  expect(renewals).toHaveLength(asked);

  await answerRenewals(page, []);
  await page.getByRole("button", { name: "Try again" }).click();
  await expectSignedIn(page);
});

test("the API decides how long to wait before the next try", async ({ page }) => {
  await signIn(page);
  const busyFor = (seconds: number) => answer(429, { "Retry-After": String(seconds), "Access-Control-Expose-Headers": "Retry-After" });
  const shortWait = await answerRenewals(page, [busyFor(3)]);
  await page.reload();
  await expectSignedIn(page);
  expect(shortWait[1] - shortWait[0]).toBeGreaterThanOrEqual(3000);

  // Nobody should watch a loading page for a minute, so a long wait goes straight to the message.
  const longWait = await answerRenewals(page, always(busyFor(60)));
  await page.reload();
  await expect(problem(page)).toBeVisible();
  expect(longWait).toHaveLength(1);
});

test("a rejected session still goes to the sign-in page", async ({ page }) => {
  await signIn(page);
  await db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(0) } });
  const renewals = await answerRenewals(page, [failures["an unavailable service"]]);
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  expect(renewals).toHaveLength(2);
});

test("signing out still ends the session", async ({ page }) => {
  await signIn(page);
  const signedOut = page.waitForResponse(api + "/auth/logout");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await signedOut).ok()).toBeTruthy();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

test("a late answer to an old renewal does not undo a new sign-in", async ({ page }) => {
  let release!: () => void;
  const signedUp = new Promise<void>((resolve) => { release = resolve; });
  await answerRenewals(page, [async (route) => { await signedUp; await answer(401)(route); }]);
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Renewal Newcomer");
  await page.getByLabel("Email", { exact: true }).fill("new-" + email);
  await page.getByLabel("Password", { exact: true }).fill("Aa1" + password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expectSignedIn(page);
  const lateAnswer = page.waitForResponse(api + "/auth/refresh");
  release();
  await lateAnswer;
  await page.waitForTimeout(500);
  await expectSignedIn(page);
});

test("shop pages offer another try instead of asking a signed-in buyer to sign in", async ({ page }) => {
  const category = await db.category.create({ data: { name: "Renewals", slug: userId } });
  const profile = await db.sellerProfile.create({ data: { userId, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: "Renewal store", slug: userId, description: "Fixture" } });
  await db.product.create({ data: { storeId: store.id, categoryId: category.id, title: "Renewal product", slug: userId,
    description: "Fixture", priceCents: 1250, stockQuantity: 4, status: "APPROVED" } });
  await signIn(page);

  const pages = [
    { path: "/cart", message: "We couldn’t load your cart", loaded: page.getByRole("heading", { name: "Your cart is empty" }) },
    { path: "/checkout", message: "We couldn’t load your checkout", loaded: page.getByRole("heading", { name: "Shipping and payment" }) },
    { path: "/checkout/success?session_id=cs_test_unknown", message: "We couldn’t check your order", loaded: page.getByRole("heading", { name: "Confirming your payment" }) },
    { path: "/products/" + userId, message: "We couldn’t check whether you’re signed in.", loaded: page.getByRole("button", { name: "Add to cart" }) }
  ];
  for (const { path, message, loaded } of pages) {
    await answerRenewals(page, always(failures["an unavailable service"]));
    await page.goto(path);
    await expect(page.getByText(message).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /sign in/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Your account" })).toHaveAttribute("href", "/dashboard");
    await answerRenewals(page, []);
    await page.getByRole("button", { name: "Try again" }).first().click();
    await expect(loaded).toBeVisible();
  }
});

const unfinished = (page: Page) => page.getByRole("heading", { name: "We couldn’t finish signing you out" });
const activeSessions = () => db.refreshToken.count({ where: { userId, revokedAt: null } });

async function expectSignedOut(page: Page) {
  await expect(page).toHaveURL(/\/login$/);
  expect(await activeSessions()).toBe(0);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
}

test.describe("signing out while the API can’t be reached", () => {
  test.beforeEach(async ({ page }) => {
    await db.refreshToken.deleteMany({ where: { userId } });
    await signIn(page);
  });

  for (const [name, failure] of Object.entries(failures)) {
    test(name + " does not stop the sign-out", async ({ page }) => {
      const signOuts = await answerSignOuts(page, [failure]);
      await page.getByRole("button", { name: "Sign out" }).click();
      await expectSignedOut(page);
      expect(signOuts).toHaveLength(2);
    });
  }

  test("a longer outage says so, and a later visit finishes the sign-out", async ({ page }) => {
    const signOuts = await answerSignOuts(page, always(failures["a failed connection"]));
    const renewals = await answerRenewals(page, []);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(unfinished(page)).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText(email)).toHaveCount(0);

    // It must stop asking by itself.
    const asked = signOuts.length;
    expect(asked).toBeLessThanOrEqual(4);
    await page.waitForTimeout(6000);
    expect(signOuts).toHaveLength(asked);

    // Coming back must not sign the person in again, even though the cookie still works.
    await page.goto("/cart");
    await expect(page.getByRole("heading", { name: "We couldn’t load your cart" })).toBeVisible();
    await page.goto("/dashboard");
    await expect(unfinished(page)).toBeVisible();
    expect(renewals).toHaveLength(0);
    expect(await activeSessions()).toBe(1);

    await answerSignOuts(page, []);
    await page.getByRole("button", { name: "Try again" }).click();
    await expectSignedOut(page);
  });

  test("reloading before the API answers still finishes the sign-out", async ({ page }) => {
    const noAnswer: Answer = () => Promise.resolve();
    const signOuts = await answerSignOuts(page, [noAnswer]);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect.poll(() => signOuts.length).toBe(1);
    await expect(page.getByText("Signing you out...")).toBeVisible();
    await page.reload();
    await expectSignedOut(page);
  });

  test("signing in again replaces an unfinished sign-out", async ({ page }) => {
    await answerSignOuts(page, always(failures["a failed connection"]));
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(unfinished(page)).toBeVisible();
    await signIn(page);
    await page.reload();
    await expectSignedIn(page);
  });

  test("a password reset still works, and ends every session", async ({ page, request }) => {
    const reset = await request.post(api + "/auth/password-reset/request", { headers: { Origin: web }, data: { email } });
    await answerSignOuts(page, always(failures["a failed connection"]));
    await page.goto("/password-reset?token=" + (await reset.json()).data.resetToken);
    await page.getByLabel("New password").fill("Aa1" + password);
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.getByRole("heading", { name: "Your password is changed" })).toBeVisible();
    expect(await activeSessions()).toBe(0);
    await page.getByRole("link", { name: "Sign in" }).click();
    await signIn(page, "Aa1" + password);
    await page.reload();
    await expectSignedIn(page);
  });
});
