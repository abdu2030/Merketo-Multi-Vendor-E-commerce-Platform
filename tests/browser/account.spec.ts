import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const people = { renamed: `account-renamed-${run}@example.invalid`, twice: `account-twice-${run}@example.invalid` };
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  for (const [name, email] of Object.entries(people)) {
    ids[name] = (await db.user.create({ data: { email, fullName: "Hana Haile", passwordHash, phone: "+251 911 000 000" } })).id;
  }
});
test.afterAll(() => db.$disconnect());

const field = (page: Page, name: string) => page.getByRole("dialog").locator(`[name="${name}"]`);
const save = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Save" }).click();

/** The same as going to another window and coming back. */
const comeBack = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event("focus")));

async function openDetails(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: "Your details" }).click();
  await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
}

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test("someone changes their name and phone number, and the whole site knows", async ({ page }) => {
  await openDetails(page, people.renamed);
  const open = page.getByRole("button", { name: "Change your name or phone" });
  await open.click();

  await field(page, "fullName").fill("H");
  await field(page, "phone").fill("12");
  await save(page);
  await expect(page.getByText("Enter your full name, in 2 to 80 characters.")).toBeVisible();
  await expect(page.getByText("Enter the whole phone number, with 7 to 15 digits and no letters.")).toBeVisible();
  await expect(field(page, "fullName")).toBeFocused();

  // Only the API knows this rule, and it shows in the same place.
  await field(page, "fullName").fill("Visit prize.example");
  await field(page, "phone").fill("");
  await save(page);
  await expect(page.getByText("Leave out web and email addresses, and put a space after each full stop.")).toBeVisible();
  await expect(field(page, "fullName")).toBeFocused();
  await expectToFit(page);

  await field(page, "fullName").fill("  Hana Tesfaye ");
  await field(page, "fullName").press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Your details are saved.")).toBeVisible();
  await expect(open).toBeFocused();
  await expect(page.getByRole("main").getByText("Hana Tesfaye")).toHaveCount(2);
  await expect(page.getByText("Not added")).toBeVisible();

  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Hana" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("main").getByText("Hana Tesfaye")).toBeVisible();
  const { email, fullName, phone } = await db.user.findUniqueOrThrow({ where: { id: ids.renamed } });
  expect([email, fullName, phone]).toEqual([people.renamed, "Hana Tesfaye", null]);
});

test("what changed in another window shows up, so nothing old is saved over it", async ({ page }) => {
  await openDetails(page, people.twice);
  await expect(page.getByText("+251 911 000 000")).toBeVisible();
  await db.user.update({ where: { id: ids.twice }, data: { phone: "+251 922 000 000" } });
  await comeBack(page);
  await expect(page.getByText("+251 922 000 000")).toBeVisible();
  await page.getByRole("button", { name: "Change your name or phone" }).click();
  await field(page, "fullName").fill("Hana Bekele");
  await save(page);
  await expect(page.getByText("Your details are saved.")).toBeVisible();
  expect((await db.user.findUniqueOrThrow({ where: { id: ids.twice } })).phone).toBe("+251 922 000 000");
});

test("a name that was still being saved isn't kept for someone who signed out", async ({ page }) => {
  await openDetails(page, people.twice);
  let answer = () => {};
  const answering = new Promise<void>((resolve) => { answer = resolve; });
  await page.route("**/api/users/profile", async (route) => {
    if (route.request().method() === "PUT") await answering;
    await route.fallback();
  });
  await page.getByRole("button", { name: "Change your name or phone" }).click();
  await field(page, "fullName").fill("Hana Late");
  await field(page, "phone").fill("");
  await save(page);
  await page.getByRole("button", { name: "Sign out", includeHidden: true }).dispatchEvent("click");
  await expect(page).toHaveURL(/\/login$/);
  const saved = page.waitForResponse((response) => response.url().endsWith("/users/profile") && response.request().method() === "PUT");
  answer();
  await (await saved).finished();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => localStorage.getItem("multivendor.user"))).toBeNull();
});
