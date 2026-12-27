import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const short = run.slice(0, 8);
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const adminEmail = adminId + "@example.invalid";
const [jewellery, rings, books] = ["Jewellery", "Rings", "Books"].map((name) => `${name} ${short}`);
let ringsId: string;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  const { id: parentId } = await db.category.create({ data: { name: jewellery, slug: "jewellery-" + run } });
  ringsId = (await db.category.create({ data: { name: rings, slug: "rings-" + run, parentId } })).id;
  await db.category.create({ data: { name: books, slug: "books-" + run } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminEmail, fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
  await db.feeRate.deleteMany();
});
test.afterAll(async () => {
  await db.feeRate.deleteMany();
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const inside = `${jewellery}: ${rings}`;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();

  if (email === adminEmail) {
    await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
    await page.getByRole("button", { name: "Sign in" }).click();
  }

  await expect(page).toHaveURL(/\/dashboard$/);
}

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("an administrator sets the usual fee, and other ones for categories", async ({ page }) => {
  await signIn(page, adminEmail);
  await page.route(api + "/admin/fees", (route) => route.abort());
  await page.goto("/dashboard/admin");
  await page.getByRole("link", { name: "Fees", exact: true }).click();
  await expect(main(page).getByRole("alert")).toBeVisible();
  await page.unroute(api + "/admin/fees");
  await page.getByRole("button", { name: "Try again" }).click();

  const usual = page.getByLabel("Usual fee");
  const add = page.getByLabel("Add a category");
  const save = page.getByRole("button", { name: "Save fees" });
  const fee = (name: string) => page.getByRole("group", { name, exact: true }).getByLabel("Percentage");
  await expect(usual).toHaveValue("10");
  await expect(usual).toHaveAccessibleDescription("When something sells for $100.00, we keep $10.00 and the stall gets $90.00.");
  await expect(page.getByText("Every category has the usual fee.")).toBeVisible();

  for (const wrong of ["", "-1", "51", "a lot", "7.555"]) {
    await usual.fill(wrong);
    await save.click();
    await expect(usual).toBeFocused();
    await expect(usual).toHaveAttribute("aria-invalid", "true");
    await expect(usual).toHaveAccessibleDescription("Enter a percentage from 0 to 50, with at most two decimals, such as 10 or 7.25.");
  }
  await usual.fill("8,5 %");
  await add.selectOption({ label: jewellery });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(fee(jewellery)).toBeFocused();
  // Someone who forgets to press Add doesn't lose the category.
  await add.selectOption({ label: inside });
  await save.click();
  await expect(fee(inside)).toBeFocused();
  await expect(add.getByRole("option", { name: inside })).toHaveCount(0);
  await save.click();
  await expect(fee(jewellery)).toBeFocused();
  await expect(page.getByText("All other categories have the usual fee, except the ones inside these.")).toBeVisible();
  await fee(jewellery).fill("12.25");
  await fee(inside).fill("0");
  await expect(page.getByRole("group", { name: inside }).getByText("we keep $0.00 and the stall gets $100.00.")).toBeVisible();
  await add.selectOption({ label: books });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Remove " + books }).click();
  await expect(add).toBeFocused();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Categories" }).click();
  await expect(page).toHaveURL(/\/admin\/fees$/);
  await expectToFit(page);
  await save.click();
  await expect(page.getByText("Saved. It counts for every order from now on. Orders already placed keep their fee.")).toBeVisible();

  await page.reload();
  await expect(usual).toHaveValue("8.5");
  await expect(fee(jewellery)).toHaveValue("12.25");
  await expect(fee(inside)).toHaveValue("0");
  expect(await db.feeRate.findMany({ orderBy: { basisPoints: "asc" }, select: { basisPoints: true, category: { select: { name: true } } } })).toEqual([
    { basisPoints: 0, category: { name: rings } }, { basisPoints: 850, category: null }, { basisPoints: 1225, category: { name: jewellery } }]);

  // Another administrator changes a fee while this page is open.
  await db.feeRate.update({ where: { categoryId: ringsId }, data: { basisPoints: 500 } });
  await usual.fill("20");
  await save.click();
  await expect(page.getByText("Someone else changed the fees or categories while you were working.")).toBeVisible();
  await page.getByRole("button", { name: "Load them again" }).click();
  await expect(fee(inside)).toHaveValue("5");
  await expect(usual).toHaveValue("8.5");
  await expect(page.getByText("Someone else changed")).toHaveCount(0);
});
