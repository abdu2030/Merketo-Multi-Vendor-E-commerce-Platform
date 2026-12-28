// What breaks in the shop gets to its administrators, and so does the number of visits, without anything about the visitor.
import { test, expect, BrowserContext, Page, Request } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { api, database, web } = require("./fixture.cjs");
const { findBarriers } = require("./axe.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminId + "@example.invalid", fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
  await db.problem.deleteMany();
  await db.visit.deleteMany();
});
test.afterAll(async () => {
  await db.problem.deleteMany();
  await db.visit.deleteMany();
  // Another test makes this person itself, starting as a buyer.
  await db.user.delete({ where: { id: adminId } });
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const kept = () => db.problem.findMany({ orderBy: { place: "asc" }, select: { count: true, kind: true, message: true, place: true } });

async function signIn(page: Page) {
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminId + "@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("a page that breaks shows up for the administrators, who say when it is solved", async ({ browser, page }) => {
  const visitor = await browser.newPage();
  // The API answers something that the page doesn't expect.
  await visitor.route(api + "/visitor-orders/**", (route) => route.fulfill({ headers: { "access-control-allow-origin": web, "access-control-allow-credentials": "true" }, json: { success: true, data: { items: 7 } } }));
  await visitor.goto("/orders/the-secret-link-of-bethel");
  await expect(visitor.getByRole("heading", { name: "We couldn’t load this page" })).toBeVisible();
  // A button that breaks leaves the page as it is. What an extension of the browser does wrong isn't ours.
  await visitor.goto("/login");
  await expect(visitor.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await visitor.evaluate(() => {
    for (const [file, message] of [["/_next/static/form.js", "The form is gone, says bethel@example.invalid"], ["chrome-extension://abc/helper.js", "Not ours"]]) {
      const filename = new URL(file, location.origin).href;
      for (let times = 0; times < 2; times++) window.dispatchEvent(new ErrorEvent("error", { error: new TypeError(message), filename }));
    }
  });

  await expect.poll(async () => (await kept()).length).toBe(2);
  const [form, order] = await kept();
  expect(form).toMatchObject({ kind: "PAGE", place: "/login", count: 1, message: expect.stringMatching(/^TypeError: The form is gone, says \[…\]/) });
  expect(order).toMatchObject({ kind: "PAGE", place: "/orders/[key]", message: expect.stringMatching(/^TypeError: .+ \(in \S+\.js:\d+:\d+\)$/) });
  expect(JSON.stringify([form, order])).not.toMatch(/bethel/i);
  await visitor.close();

  await signIn(page);
  await page.goto("/dashboard/admin");
  await expect(main(page)).toContainText("2 things went wrong in the shop.");
  await main(page).getByRole("link", { name: "See what it was" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Problems" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Marketplace" }).getByRole("link", { name: /^Problems/ })).toContainText("2");
  const rows = main(page).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("A page didn’t work");
  await expect(rows.first()).toContainText(/Once, on \d+ \w+/);
  expect(await findBarriers(page)).toEqual([]);
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await main(page).getByRole("button", { name: "It’s solved (/orders/[key])" }).click();
  await expect(main(page)).toContainText("Gone. If it happens again, it comes back here.");
  await expect(rows).toHaveCount(1);
  // Another administrator was faster.
  await db.problem.deleteMany();
  await main(page).getByRole("button", { name: "It’s solved (/login)" }).click();
  await expect(main(page)).toContainText("Someone has already said that this is solved.");
  await expect(page.getByRole("heading", { name: "Nothing is wrong" })).toBeVisible();
});

test("an address that nobody can type isn't a mistake of the shop", async ({ request }) => {
  for (const address of ["/products/%00", "/stalls/a%00b"]) expect((await request.get(address)).status(), address).toBe(404);
  for (const address of ["/products?page=99999999999999999999", "/products?maxPrice=1e99", "/products?q=a%00b"]) expect((await request.get(address)).status(), address).toBe(200);
  // Problems are written down every two seconds.
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(await kept()).toEqual([]);
});

test("a visit is counted once, with the site it came from and nothing about the visitor", async ({ browser, page }) => {
  const contexts: BrowserContext[] = [];
  /** A browser that doesn't say that a program is using it. `sent` is what it told about its visits. */
  async function openBrowser(change = () => {}) {
    const context = await browser.newContext({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" });
    await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }));
    await context.addInitScript(change);
    contexts.push(context);
    const sent: Request[] = [];
    const tab = await context.newPage();
    tab.on("request", (one) => one.url() === api + "/visits" && one.method() === "POST" && sent.push(one));
    return { sent, tab };
  }
  /** Until the page knows who is signed in, which is when it counts. */
  const open = async (tab: Page, address: string, referer?: string) => {
    const known = tab.waitForResponse((answer) => answer.url() === api + "/auth/refresh");
    await tab.goto(address, { referer });
    await known;
    await expect(tab.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
  };

  const { sent, tab } = await openBrowser();
  await open(tab, "/", "https://www.google.com/");
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].postDataJSON()).toEqual({ from: "www.google.com" });
  expect(Object.keys(await sent[0].allHeaders())).not.toContain("cookie");
  // Looking around, a reload and a new tab from our own page are the same visit.
  await tab.getByRole("banner").getByRole("link", { name: "Sign in" }).click();
  await expect(tab).toHaveURL(/\/login$/);
  await tab.reload();
  await expect(tab.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await open(tab, "/stalls", web + "/");
  // So is the way back from the payment page.
  await tab.goto("/checkout/success", { referer: "https://checkout.stripe.com/" });
  await expect(main(tab)).toBeVisible();
  expect(sent).toHaveLength(1);

  const typed = await openBrowser();
  await open(typed.tab, "/stalls");
  await expect.poll(() => typed.sent.length).toBe(1);

  const quiet = await openBrowser(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }));
  await open(quiet.tab, "/");
  await expect(quiet.tab.getByRole("main")).toBeVisible();
  expect(quiet.sent).toHaveLength(0);

  await expect.poll(async () => (await db.visit.findMany({ orderBy: { source: "asc" }, select: { source: true, count: true } }))).toEqual([{ source: "", count: 1 }, { source: "google.com", count: 1 }]);
  await Promise.all(contexts.map((context) => context.close()));

  await signIn(page);
  await page.goto("/dashboard/admin/reports");
  const visits = page.getByRole("region", { name: "Visits" });
  await expect(visits).toContainText(/^Visits20 in the 30 days before/);
  await expect(visits.getByRole("listitem")).toHaveText([/^Straight to us.*1 visit$/, /^google\.com1 visit$/]);
  expect(await findBarriers(page)).toEqual([]);
});
