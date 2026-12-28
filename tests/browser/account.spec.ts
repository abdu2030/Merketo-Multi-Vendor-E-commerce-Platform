import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const people = { renamed: `account-renamed-${run}@example.invalid`, mover: `account-mover-${run}@example.invalid`, twice: `account-twice-${run}@example.invalid`, leaver: `account-leaver-${run}@example.invalid`, seller: `account-seller-${run}@example.invalid` };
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
const addresses = (page: Page) => page.getByRole("region").or(page.getByRole("main")).getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Delete/ }) });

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

test("addresses can be added, changed, made the usual one and deleted", async ({ page }) => {
  await openDetails(page, people.mover);
  await expect(page.getByText("You haven’t saved an address yet.")).toBeVisible();

  await page.getByRole("button", { name: "Add an address" }).click();
  await field(page, "country").selectOption("ET");
  await save(page);
  await expect(field(page, "line1")).toBeFocused();
  await expect(field(page, "phone")).toHaveValue("+251 911 000 000");
  await field(page, "line1").fill("12 Demo Street");
  await field(page, "city").fill("Addis Ababa");
  await expectToFit(page);
  await save(page);
  await expect(page.getByText("Home is saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add an address" })).toBeFocused();
  await expect(addresses(page)).toHaveCount(1);
  await expect(addresses(page)).toContainText("Home, your usual address");

  await page.getByRole("button", { name: "Add an address" }).click();
  await field(page, "label").fill("Work");
  await field(page, "country").selectOption("KE");
  await field(page, "line1").fill("7 Office Road");
  await field(page, "line2").fill("Floor 3");
  await field(page, "city").fill("Nairobi");
  await save(page);
  await expect(addresses(page)).toHaveCount(2);
  await expect(addresses(page).last()).toContainText("7 Office Road, Floor 3, Nairobi, Kenya");

  // Someone who presses the next button right after the window has closed keeps their place, also when the answer takes a while.
  await page.route(api + "/users/addresses/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await page.getByRole("button", { name: "Make this the usual one: Work" }).click();
  await expect(page.getByText("Work is your usual address now.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your addresses" })).toBeFocused();
  await page.unroute(api + "/users/addresses/**");
  await expect(addresses(page).first()).toContainText("Work, your usual address");

  await page.getByRole("button", { name: "Change Work" }).click();
  await expect(field(page, "country")).toHaveValue("KE");
  await field(page, "line2").fill("");
  await field(page, "city").fill("Mombasa");
  await save(page);
  await expect(addresses(page).first()).toContainText("7 Office Road, Mombasa, Kenya");
  await expectToFit(page);

  await page.goto("/cart");
  await page.goBack();
  await page.getByRole("button", { name: "Delete Work" }).click();
  await expect(page.getByRole("dialog")).toContainText("Orders you already placed still go there.");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Delete Work" })).toBeFocused();
  await expect(addresses(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Delete Work" }).click();
  await page.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page.getByText("Work is deleted.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your addresses" })).toBeFocused();
  await expect(addresses(page)).toHaveCount(1);
  await expect(addresses(page)).toContainText("Home, your usual address");
});

test("a list that doesn't load can be tried again, and an address that another tab deleted is no problem", async ({ page }) => {
  await db.address.deleteMany({ where: { userId: ids.mover } });
  const { id } = await db.address.create({ data: { userId: ids.mover, label: "Parents", line1: "1 Family Lane", city: "Adama", country: "Ethiopia", isDefault: true } });
  let isBroken = true;
  await page.route("**/api/users/addresses", (route) => (isBroken ? route.fulfill({ status: 500, json: { message: "Internal server error" } }) : route.fallback()));
  await openDetails(page, people.mover);
  await expect(page.getByText("We couldn’t load your addresses. Please try again.")).toBeVisible();
  isBroken = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(addresses(page)).toContainText("Parents, your usual address");

  await db.address.delete({ where: { id } });
  await page.getByRole("button", { name: "Delete Parents" }).click();
  await page.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page.getByText("Parents is deleted.")).toBeVisible();
  await expect(page.getByText("You haven’t saved an address yet.")).toBeVisible();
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

test("an address that changed or went in another window is no problem", async ({ page }) => {
  const { id } = await db.address.create({ data: { userId: ids.twice, label: "Parents", line1: "1 Family Lane", city: "Adama", country: "Ethiopia", isDefault: true } });
  await openDetails(page, people.twice);
  await expect(addresses(page)).toContainText("1 Family Lane");
  await db.address.update({ where: { id }, data: { line1: "2 New Lane" } });
  await comeBack(page);
  await expect(addresses(page)).toContainText("2 New Lane");

  await page.getByRole("button", { name: "Change Parents" }).click();
  await db.address.delete({ where: { id } });
  await save(page);
  await expect(page.getByRole("dialog").getByText("Address was not found.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("You haven’t saved an address yet.")).toBeVisible();
});

test("a phone number that couldn't be used isn't filled in for a new address", async ({ page }) => {
  // Signing up takes any phone number.
  await db.user.update({ where: { id: ids.twice }, data: { phone: "none yet" } });
  await openDetails(page, people.twice);
  await expect(page.getByText("none yet")).toBeVisible();
  await page.getByRole("button", { name: "Add an address" }).click();
  await expect(field(page, "phone")).toHaveValue("");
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

test("someone closes their account, and is signed out everywhere", async ({ browser, page }) => {
  const elsewhere = await browser.newPage();
  await openDetails(elsewhere, people.leaver);
  await openDetails(page, people.leaver);
  const open = page.getByRole("button", { name: "Close your account" });
  const typed = field(page, "password");

  await open.click();
  await expect(page.getByRole("dialog")).toContainText("You can’t undo this");
  await expectToFit(page);
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(open).toBeFocused();

  await open.click();
  await typed.fill("not-my-password");
  await typed.press("Enter");
  await expect(page.getByText("That isn’t your password.")).toBeVisible();
  await typed.fill(password);
  await page.getByRole("button", { name: "Close my account" }).click();
  await expect(page).toHaveURL(/\/account-closed$/);
  await expect(page.getByRole("heading", { name: "Your account is closed" })).toBeVisible();
  // It stays there, and doesn't lead on to the sign-in page.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/account-closed$/);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => /user|signingOut/.test(key)))).toEqual([]);
  expect((await db.user.findUniqueOrThrow({ where: { id: ids.leaver } })).fullName).toBe("Closed account");

  // The other device doesn't know it yet.
  await elsewhere.getByRole("button", { name: "Change your name or phone" }).click();
  await save(elsewhere);
  await expect(elsewhere).toHaveURL(/\/login/);
  await elsewhere.close();
  expect((await db.user.findUniqueOrThrow({ where: { id: ids.leaver } })).fullName).toBe("Closed account");

  await page.getByRole("link", { name: "Go to the shop" }).click();
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(people.leaver);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid email or password.")).toBeVisible();
});

test("someone with a stall reads what has to happen first", async ({ page }) => {
  await db.user.update({ where: { id: ids.seller }, data: { role: "SELLER" } });
  await openDetails(page, people.seller);
  await expect(page.getByText("You have a stall, so its orders and your money have to be settled first.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Close your account" })).toHaveCount(0);
});
