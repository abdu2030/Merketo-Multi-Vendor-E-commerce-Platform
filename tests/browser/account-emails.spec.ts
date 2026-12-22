import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { Queue } from "bullmq";
const { api, web, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const emails = new Queue("emails", { connection: { host: "127.0.0.1", port: 16387 }, prefix: "marketobrowser" });
const oldPassword = "OldPassword-" + randomUUID();
const newPassword = "NewPassword-" + randomUUID();

test.afterAll(async () => {
  await emails.close();
  await db.$disconnect();
});

// Gmail is switched off in this suite, so take the links from the emails waiting to be sent.
async function linksSentTo(email: string, kind: "password-reset" | "email-verification") {
  const jobs = (await emails.getJobs()).filter(({ data }) => data.to === email && data.kind === kind);
  return [...new Set(jobs.sort((a, b) => a.timestamp - b.timestamp).map(({ data }) => data.actionUrl as string))];
}

async function askForLink(page: Page, email: string, button: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: button }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeFocused();
}

test("a locked-out buyer resets the password from the emailed link", async ({ page, playwright }) => {
  const email = "reset-" + randomUUID() + "@example.invalid";
  await db.user.create({ data: { email, fullName: "Reset Buyer", passwordHash: await hash(oldPassword, 8) } });
  const otherDevice = await playwright.request.newContext({ extraHTTPHeaders: { Origin: web } });
  const signIn = (password: string) => otherDevice.post(api + "/auth/login", { data: { email, password } });
  expect((await signIn(oldPassword)).status()).toBe(201);
  for (let guess = 0; guess < 5; guess += 1) expect((await signIn("Wrong-password-1")).status()).toBe(401);
  expect((await signIn(oldPassword)).status()).toBe(429);

  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await askForLink(page, email, "Send reset link");
  await expect.poll(() => linksSentTo(email, "password-reset")).toHaveLength(1);
  const [link] = await linksSentTo(email, "password-reset");

  await page.goto(link);
  await page.getByLabel("New password").fill("tooshort");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByText("Use at least 12 characters for your password.")).toBeVisible();
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("heading", { name: "Your password is changed" })).toBeFocused();

  expect((await otherDevice.post(api + "/auth/refresh", { data: {} })).status()).toBe(401);
  await otherDevice.dispose();
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  for (const spent of [link, "/password-reset?token=cut-short"]) {
    await page.goto(spent);
    await page.getByLabel("New password").fill(newPassword);
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.getByText("This link has expired or was already used.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible();
  }
});

test("asking for a reset never reveals whether an account exists", async ({ page }) => {
  const email = "nobody-" + randomUUID() + "@example.invalid";
  await page.goto("/password-reset");
  await askForLink(page, email, "Send reset link");
  expect(await linksSentTo(email, "password-reset")).toHaveLength(0);
});

test("a new buyer confirms their email with the newest link", async ({ page }) => {
  const email = "verify-" + randomUUID() + "@example.invalid";
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Verify Buyer");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect.poll(() => linksSentTo(email, "email-verification")).toHaveLength(1);

  await page.goto("/verify-email");
  await askForLink(page, email, "Send confirmation link");
  await expect.poll(() => linksSentTo(email, "email-verification")).toHaveLength(2);
  const [oldLink, newLink] = await linksSentTo(email, "email-verification");

  await page.goto(oldLink);
  await expect(page.getByText("This link has expired or was already used.")).toBeVisible();

  const confirmUrl = api + "/auth/email-verification/confirm";
  await page.route(confirmUrl, (route) => route.abort());
  await page.goto(newLink);
  await expect(page.getByRole("heading", { name: "We couldn’t confirm your email" })).toBeVisible();
  await page.unroute(confirmUrl);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Your email is confirmed" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to your account" })).toHaveAttribute("href", "/dashboard");
  expect((await db.user.findUniqueOrThrow({ where: { email } })).emailVerifiedAt).not.toBeNull();
});
