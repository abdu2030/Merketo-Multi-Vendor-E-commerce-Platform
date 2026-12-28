// Whole trips. The other tests look closely at one page and put what it needs in the database.
// Here people do it all on the pages, and come back through their emails. docs/journeys.md says what isn't real in it.
import { test, expect, Locator, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { Job, Queue } from "bullmq";
import { TOTP } from "otpauth";
const { MailService } = require("../../apps/api/dist/modules/mail/mail.service");
const { database, web } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const emails = new Queue("emails", { connection: { host: "127.0.0.1", port: 16387 }, prefix: "marketobrowser" });
const run = randomUUID();
const short = run.slice(0, 8);
const password = "Aa1-" + randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const adminEmail = adminId + "@example.invalid";
const seller = `journey-seller-${run}@example.invalid`;
const stall = "Pots " + short;
const jug = "Journey jug " + short;
const category = "Journeys " + short;
const picture = { name: "photo.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") };

test.use({ actionTimeout: 20_000 });
// Each test goes on with what the one before it left.
test.describe.configure({ mode: "serial", timeout: 180_000 });

test.beforeAll(async () => {
  const passwordHash = await hash(password, 8);
  await db.category.create({ data: { name: category, slug: "journeys-" + run, feeRate: { create: { basisPoints: 1200 } } } });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminEmail, fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
});
test.afterAll(async () => {
  await db.feeRate.deleteMany({ where: { category: { name: category } } });
  // Another test makes this person itself, starting as a buyer.
  await db.user.deleteMany({ where: { id: adminId } });
  await emails.close();
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const title = (page: Page, name: string | RegExp) => expect(main(page).getByRole("heading", { level: 1, name })).toBeVisible();

const opened = new Set<string>();
const post = new MailService({ get: (key: string) => ({ FRONTEND_URL: web, GMAIL_USER: "shop@example.invalid", GMAIL_APP_PASSWORD: "nothing is sent" })[key] });

/** Opens the oldest email of this kind that this person hasn't read yet, as it would arrive, and presses its button. */
async function openEmail(page: Page, to: string, kind: string, button: string) {
  let job: Job | undefined;
  await expect.poll(async () => {
    const unread = (await emails.getJobs()).filter(({ data, id }) => data.to === to && data.kind === kind && !opened.has(id!));
    job = unread.sort((a, b) => a.timestamp - b.timestamp)[0];
    return Boolean(job);
  }, { message: `${to} gets ${kind}` }).toBe(true);
  const { data, id } = job!;
  opened.add(id!);
  let letter = "";
  post.transporter = { close: () => {}, sendMail: async ({ html }: { html: string }) => ((letter = html), { messageId: id }) };
  await post.sendQueuedEmail(data);

  await page.goto("about:blank");
  await page.setContent(letter);
  const link = page.getByRole("link", { name: button, exact: true });
  const address = new URL((await link.getAttribute("href"))!);
  await link.click();
  return address.pathname;
}

async function fillSignIn(page: Page, email: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function openAsAdmin(page: Page, path: string) {
  // Every code works once, and another test may have used this one.
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await page.goto("/login");
  await fillSignIn(page, adminEmail);
  await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(path);
}

/** The oldest comes first in the lists of an administrator, so what is new can be behind "Show more". */
async function findInList(page: Page, item: Locator) {
  const more = main(page).getByRole("button", { name: /^Show more/ });
  await expect(async () => {
    if (!(await item.count()) && (await more.count())) await more.click({ timeout: 1000 });
    await expect(item).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  return item;
}

async function register(page: Page, name: string, email: string) {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

test("someone applies, sets up a stall, and it opens once we have checked their first product", async ({ browser, page }) => {
  // They have no account yet, and come back to the application after making one.
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Open a stall" }).first().click();
  await page.getByRole("link", { name: "Create an account" }).click();
  await register(page, "Selam Seller", seller);
  await title(page, "Open a stall");
  await page.getByLabel("Stall name").fill(stall);
  await page.getByLabel("What do you sell?").fill("Jugs and bowls from a small kiln in Addis Ababa.");
  await page.getByLabel("Business phone").fill("+251 91 234 5678");
  await page.getByLabel("Business address").fill("Bole Road 14, Addis Ababa");
  await page.getByRole("button", { name: "Send application" }).click();
  await title(page, "We’re reading your application");

  const admin = await (await browser.newContext()).newPage();
  await openAsAdmin(admin, "/dashboard/admin");
  await (await findInList(admin, main(admin).getByRole("link", { name: "Review " + stall }))).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(main(admin).getByText(stall + " is approved.")).toBeVisible();

  // They signed in before they had a stall, and that has to be enough.
  await openEmail(page, seller, "seller-decision", "Open seller dashboard");
  await title(page, "You have a stall");
  await main(page).getByRole("link", { name: "Go to your stall" }).click();
  await title(page, "4 things left before your stall can open");

  await page.getByRole("link", { name: "Add a photo" }).click();
  await page.getByLabel("Add a photo of your stall").setInputFiles(picture);
  await expect(main(page).getByText("Your stall isn’t open yet. 3 things left.")).toBeVisible();

  await main(page).getByRole("link", { name: "See what’s left" }).click();
  await page.getByRole("link", { name: "Set prices" }).click();
  await page.getByLabel("Days you need to pack an order").fill("1");
  await page.getByLabel("Add a place").selectOption("ET");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const ethiopia = page.getByRole("group", { name: "Ethiopia" });
  await ethiopia.getByLabel("Price in dollars").fill("3");
  await ethiopia.getByLabel("Fewest days").fill("1");
  await ethiopia.getByLabel("Most days").fill("3");
  await page.getByRole("button", { name: "Save delivery" }).click();
  await expect(main(page).getByText("Your stall isn’t open yet. 2 things left.")).toBeVisible();

  await main(page).getByRole("link", { name: "See what’s left" }).click();
  await page.getByRole("link", { name: "Add your account" }).click();
  await page.getByRole("button", { name: "Add your details" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Bank or mobile money service").fill("Telebirr");
  await dialog.getByLabel("Name on the account").fill("Selam Seller");
  await dialog.getByLabel(/^Account number/).fill("+251 91 234 5678");
  await dialog.getByLabel(/^Your .* password/).fill(password);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);

  await page.goto("/dashboard/seller");
  await page.getByRole("link", { name: "Add a product" }).first().click();
  await page.getByLabel("Name").fill(jug);
  await page.getByLabel("Category").selectOption({ label: category });
  await expect(page.getByLabel("Category")).toHaveAccessibleDescription("We keep 12% of the price when it sells.");
  await page.getByRole("button", { name: "Continue" }).click();
  await title(page, jug);
  await page.getByLabel("Description").fill("A tall jug, thrown by hand and fired twice.");
  await page.getByLabel("Price in US dollars").fill("25");
  await page.getByLabel("How many you have").fill("4");
  await page.getByLabel("Add photos").setInputFiles(picture);
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(main(page).getByText("Sent for review.")).toBeVisible();

  await admin.goto("/dashboard/admin");
  await (await findInList(admin, main(admin).getByRole("link", { name: "Review " + jug }))).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(main(admin).getByText(jug + " is approved.")).toBeVisible();
  await admin.context().close();

  await openEmail(page, seller, "stall-open", "See your stall");
  await title(page, stall);
  await expect(main(page).getByRole("link", { name: jug }).first()).toBeVisible();
});
