import { test, expect, APIRequestContext, BrowserContext, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, web, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const password = randomUUID();
// Pages wait for a web font. Skip it, so a slow connection cannot slow these tests down.
test.use({ launchOptions: { args: ["--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND"] } });
let userId: string;
let email: string;

test.beforeEach(async () => {
  email = "session-" + randomUUID() + "@example.invalid";
  const user = await db.user.create({ data: { email, fullName: "Fixture Visitor", passwordHash: await hash(password, 8) } });
  userId = user.id;
});
test.afterAll(() => db.$disconnect());

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expectSignedIn(page);
}

async function expectSignedIn(page: Page) {
  await expect(page.getByText("Loading your workspace...")).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

async function sessionCookie(context: BrowserContext) {
  return (await context.cookies(api + "/auth/refresh")).find((cookie) => cookie.name === "marketo_refresh_token")?.value;
}

function post(request: APIRequestContext, path: string, data: object, accessToken?: string) {
  const headers = { Origin: web, ...(accessToken ? { Authorization: "Bearer " + accessToken } : {}) };
  return request.post(api + path, { headers, data });
}

async function openSession(request: APIRequestContext) {
  const login = await post(request, "/auth/login", { email, password });
  expect(login.ok()).toBeTruthy();
  return (await login.json()).data as { accessToken: string; refreshToken: string };
}

async function renew(request: APIRequestContext, refreshToken: string) {
  const response = await post(request, "/auth/refresh", { refreshToken });
  return { status: response.status(), refreshToken: (await response.json()).data?.refreshToken as string };
}

// Hold the session row so the API stops halfway through a renewal, for as long as `during` runs.
async function pauseRenewals(during: () => Promise<void>) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "refresh_tokens" WHERE "userId" = ${userId} FOR UPDATE`;
    await during();
  }, { timeout: 20000 });
}

async function waitUntilPaused(requests: number) {
  await expect.poll(async () => {
    const [row] = await db.$queryRaw<{ waiting: number }[]>`SELECT count(*)::int AS "waiting" FROM pg_stat_activity
      WHERE "datname" = current_database() AND "wait_event_type" = 'Lock'`;
    return row.waiting;
  }, { intervals: [50] }).toBe(requests);
}

const activeTokens = () => db.refreshToken.count({ where: { userId, revokedAt: null } });

test("leaving the page during a sign-in renewal keeps the person signed in", async ({ page, context }) => {
  await signIn(page);
  const cookie = await sessionCookie(context);
  await pauseRenewals(async () => {
    await page.reload({ waitUntil: "commit" });
    await waitUntilPaused(1);
    await page.goto("about:blank");
  });
  await expect.poll(() => db.refreshToken.count({ where: { userId, replacedByTokenId: { not: null } } })).toBe(1);
  expect(await sessionCookie(context)).toBe(cookie);

  await page.goto("/dashboard");
  await expectSignedIn(page);
  await page.reload();
  await expectSignedIn(page);
});

test("two tabs that renew at the same moment both stay signed in", async ({ page, context }) => {
  await signIn(page);
  const otherTab = await context.newPage();
  await pauseRenewals(async () => {
    await page.reload({ waitUntil: "commit" });
    await otherTab.goto("/dashboard", { waitUntil: "commit" });
    await waitUntilPaused(2);
  });
  await expectSignedIn(page);
  await expectSignedIn(otherTab);
  expect(await activeTokens()).toBe(1);
  await otherTab.reload();
  await expectSignedIn(otherTab);
});

test("a replaced token ends the whole session once its replacement has been used", async ({ request }) => {
  const { refreshToken: first } = await openSession(request);
  const second = await renew(request, first);
  const third = await renew(request, second.refreshToken);
  expect(third.status).toBe(201);
  expect((await renew(request, first)).status).toBe(401);
  expect(await activeTokens()).toBe(0);
  expect((await renew(request, third.refreshToken)).status).toBe(401);
});

test("a replaced token ends the whole session when it comes back later", async ({ request }) => {
  const { refreshToken: first } = await openSession(request);
  const second = await renew(request, first);
  expect(second.status).toBe(201);
  await db.refreshToken.updateMany({ where: { userId, revokedAt: { not: null } }, data: { revokedAt: new Date(Date.now() - 61_000) } });
  expect((await renew(request, first)).status).toBe(401);
  expect(await activeTokens()).toBe(0);
  expect((await renew(request, second.refreshToken)).status).toBe(401);
});

type Session = Awaited<ReturnType<typeof openSession>>;
const endings: Record<string, (request: APIRequestContext, session: Session) => Promise<() => ReturnType<typeof post>>> = {
  "signing out": async (request, session) => () => post(request, "/auth/logout", { refreshToken: session.refreshToken }),
  "signing out everywhere": async (request, session) => () => post(request, "/auth/logout-all", {}, session.accessToken),
  "resetting the password": async (request) => {
    const { resetToken: token } = (await (await post(request, "/auth/password-reset/request", { email })).json()).data;
    return () => post(request, "/auth/password-reset/confirm", { token, newPassword: "Aa1" + randomUUID() });
  }
};
for (const [name, prepare] of Object.entries(endings)) {
  test(name + " during a sign-in renewal ends the session", async ({ request }) => {
    const session = await openSession(request);
    const end = await prepare(request, session);
    let renewal!: ReturnType<typeof renew>;
    let ending!: ReturnType<typeof post>;
    await pauseRenewals(async () => {
      renewal = renew(request, session.refreshToken);
      await waitUntilPaused(1);
      ending = end();
      await waitUntilPaused(2);
    });
    const renewed = await renewal;
    expect(renewed.status).toBe(201);
    expect((await ending).ok()).toBeTruthy();
    expect(await activeTokens()).toBe(0);
    expect((await renew(request, session.refreshToken)).status).toBe(401);
    expect((await renew(request, renewed.refreshToken)).status).toBe(401);
  });
}
