import { test, expect, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
const { api, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = randomUUID();
const adminId = process.env.MARKETO_E2E_ADMIN_ID!;
const adminEmail = adminId + "@example.invalid";
const [pots, rugs] = [`Pots ${run.slice(0, 8)}`, `=Rugs ${run.slice(0, 8)}`];
/** Letters only, or it would be taken for a phone number. */
const wanted = "zz" + run.replace(/[^a-f]/g, "").padEnd(6, "x");
const hours = [new Date("2031-06-10T10:00:00Z"), new Date("2031-06-11T10:00:00Z")];

// Late in the evening in London, it is already tomorrow in Addis Ababa.
test.use({ timezoneId: "Africa/Addis_Ababa" });
// The administrator signs in once, because a code works only once.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  // From an earlier try at these tests.
  const inThoseDays = { placedAt: { gte: new Date("2031-06-01"), lt: new Date("2031-07-10") } };
  await db.payment.deleteMany({ where: { order: inThoseDays } });
  await db.order.deleteMany({ where: inThoseDays });
  const passwordHash = await hash(password, 8);
  const { id: categoryId } = await db.category.create({ data: { name: "Reports " + run.slice(0, 8), slug: "reports-" + run } });
  const createProduct = async (name: string, status: "APPROVED" | "SUSPENDED") => {
    const { sellerProfile } = await db.user.create({ data: { email: `${randomUUID()}@example.invalid`, fullName: "Fana Seller", passwordHash, role: "SELLER", sellerProfile: { create: { status: "APPROVED",
      store: { create: { name, slug: randomUUID(), description: "Fixture stall for tests.", status, openedAt: new Date(), products: { create: { title: "Thing", slug: randomUUID(), description: "Fixture", priceCents: 2000, stockQuantity: 9, categoryId } } } } } } },
      include: { sellerProfile: { include: { store: { include: { products: true } } } } } });

    return sellerProfile!.store!.products[0];
  };
  const things = [await createProduct(pots, "APPROVED"), await createProduct(rugs, "SUSPENDED")];
  for (const [index, placedAt, cents] of [[0, "2031-06-10T10:00:00Z", 125000], [0, "2031-06-10T22:30:00Z", 4000], [1, "2031-06-11T10:00:00Z", 6000]] as const) {
    const { id: productId, storeId } = things[index];
    await db.order.create({ data: { orderNumber: `REP-${index}-${randomUUID()}`, linkKey: randomUUID(), contactName: "Bethel Buyer", contactEmail: "bethel@example.invalid", status: "PAID", placedAt, subtotalCents: cents, totalCents: cents, shippingAddress: { country: "ET" },
      items: { create: { productId, storeId, productTitle: "Thing", quantity: 1, unitPriceCents: cents, totalCents: cents, paidCents: cents, soldCents: cents, feeCents: cents / 10 } },
      payment: { create: { providerRef: randomUUID(), amountCents: cents, status: "PAID" } } } });
  }
  await db.emptySearch.createMany({ data: [{ hour: hours[0], words: "ሻማ", count: 4 }, { hour: hours[1], words: "ሻማ", count: 1 }, { hour: hours[0], words: "door bell", count: 1 }], skipDuplicates: true });
  await db.user.upsert({ where: { id: adminId }, update: { passwordHash, role: "ADMIN", adminTotpLastStep: null },
    create: { id: adminId, email: adminEmail, fullName: "Fixture Administrator", passwordHash, role: "ADMIN" } });
});
test.afterAll(async () => {
  await db.emptySearch.deleteMany({ where: { OR: [{ hour: { in: hours } }, { words: { contains: wanted } }] } });
  await db.user.update({ where: { id: adminId }, data: { adminTotpLastStep: null } });
  await db.$disconnect();
});

const main = (page: Page) => page.getByRole("main");
const figure = (page: Page, label: string) => main(page).getByRole("term").filter({ hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(adminEmail);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Authenticator code").fill(new TOTP({ secret: process.env.MARKETO_E2E_ADMIN_KEY! }).generate());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function expectToFit(page: Page) {
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("an administrator sees how some days went, and saves them as files", async ({ page }) => {
  await signIn(page);
  await page.route(api + "/admin/reports?**", (route) => route.abort());
  await page.goto("/dashboard/admin");
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await expect(main(page).getByRole("alert")).toBeVisible();
  await page.unroute(api + "/admin/reports?**");
  await page.getByRole("button", { name: "Try again" }).click();

  // The last thirty days, today included, and the chart goes by day.
  const days = page.getByRole("navigation", { name: "Which days" });
  const dayOf = (moment: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Addis_Ababa" }).format(moment);
  await expect(main(page).getByRole("heading", { name: `${dayOf(Date.now() - 29 * 86_400_000)} to ${dayOf(Date.now())}` })).toBeVisible();
  await expect(days.getByRole("link", { name: "Last 30 days" })).toHaveAttribute("aria-current", "page");
  await days.getByRole("link", { name: "Last month" }).click();
  await expect(days.getByRole("link", { name: "Last month" })).toHaveAttribute("aria-current", "page");
  await expect(days.getByRole("link", { name: "Last 30 days" })).not.toHaveAttribute("aria-current");
  await expect(main(page).getByRole("heading", { name: /^1 \w+ \d{4} to (28|29|30|31) \w+ \d{4}$/ })).toBeVisible();

  await days.getByRole("link", { name: "Other days" }).click();
  const [first, last, show] = [page.getByLabel("First day"), page.getByLabel("Last day"), page.getByRole("button", { name: "Show these days" })];
  await last.fill("2031-06-11");
  await first.fill("2030-01-01");
  await show.click();
  await expect(main(page).getByRole("alert")).toContainText("Choose a year at most.");
  await first.fill("2031-06-10");
  await show.click();

  await expect(main(page).getByRole("heading", { name: "10 June 2031 to 11 June 2031" })).toBeVisible();
  await expect(main(page).getByRole("status")).toHaveText("The report of 10 June 2031 to 11 June 2031 is here.");
  await expect(show).toBeFocused();
  await expect(figure(page, "Sales")).toHaveText("$1,350.00");
  await expect(figure(page, "Orders")).toHaveText("3");
  await expect(figure(page, "An order on average")).toHaveText("$450.00");
  await expect(figure(page, "Our fees")).toHaveText("$135.00");
  await page.getByText("See the figures").click();
  await expect(main(page).getByRole("row", { name: "10 Jun $1,250.00" })).toBeVisible();
  await expect(main(page).getByRole("row", { name: "11 Jun $100.00" })).toBeVisible();
  const stalls = main(page).getByRole("region", { name: "Best stalls" }).getByRole("listitem");
  await expect(stalls).toHaveText([new RegExp(`${pots}2 orders\\$1,290.00$`), new RegExp(`${rugs}1 order\\$60.00$`)]);
  // Nobody can open a stall that is suspended.
  await expect(stalls.getByRole("link")).toHaveText([pots]);
  await expect(main(page).getByRole("region", { name: "Searches without results" }).getByRole("listitem")).toHaveText(["ሻማLast on 11 June5 times", "door bellLast on 10 JuneOnce"]);
  await expectToFit(page);

  const save = async (label: string) => {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download " + label }).click()]);
    await expect(main(page).getByRole("status").last()).toContainText(download.suggestedFilename());

    return { name: download.suggestedFilename(), rows: (await readFile(await download.path(), "utf8")).split("\r\n") };
  };
  const orders = await save("Orders");
  expect([orders.name, orders.rows.length]).toEqual(["orders-2031-06-10-to-2031-06-11.csv", 5]);
  expect(orders.rows[0]).toMatch(/^\uFEFFOrder,Day,Status,/);
  expect(orders.rows[2]).toMatch(/^REP-0-[^,]+,2031-06-11,Paid,ET,/);
  expect((await save("Stalls")).rows[2]).toContain(`'${rugs},/stalls/`);
  expect((await save("Sales by day")).rows.slice(1, 3)).toEqual(["2031-06-10,0,1,1250.00", "2031-06-11,0,2,100.00"]);
  expect((await save("Searches without results")).rows[1]).toBe("ሻማ,5,2031-06-11");

  await page.route(api + "/admin/reports/files/**", (route) => route.abort());
  await page.getByRole("button", { name: "Download Orders" }).click();
  await expect(main(page).getByRole("alert")).toBeVisible();

  await first.fill("2031-07-01");
  await last.fill("2031-07-01");
  await show.click();
  await expect(main(page).getByRole("heading", { name: "1 July 2031", exact: true })).toBeVisible();
  await expect(main(page).getByText("Nothing was sold in these days.")).toBeVisible();
  await expect(main(page).getByText("No stall sold anything in these days.")).toBeVisible();
  await page.goBack();
  await expect(figure(page, "Sales")).toHaveText("$1,350.00");
  await expect(last).toHaveValue("2031-06-11");
  await page.goto("/dashboard/admin/reports?from=2031-02-30&to=2031-03-01");
  await expect(main(page).getByRole("alert")).toContainText("Choose the first day. Try again");
});

test("a search that finds nothing is counted once, and only from the shop's search page", async ({ page }) => {
  const counted = () => db.emptySearch.findMany({ where: { words: { contains: wanted } } }).then((rows) => rows.map(({ count, words }) => [words, count]));
  await page.goto("/");
  const box = page.getByRole("combobox", { name: "Search products" });
  await box.fill(wanted);
  await page.waitForResponse((response) => response.url().includes("/search/suggestions"));
  expect(await counted()).toEqual([]);
  await box.press("Enter");
  await expect(page.getByRole("heading", { name: `Nothing matches “${wanted}”` })).toBeVisible();
  expect(await counted()).toEqual([[wanted, 1]]);
  await page.goto(`/products?q=${wanted}&inStock=true`);
  await expect(page.getByRole("heading", { name: `Nothing matches “${wanted}”` })).toBeVisible();
  expect(await counted()).toEqual([[wanted, 1]]);
  // Without going through the search box. The title of the page needs the list as well, and that doesn't count apart.
  await page.goto(`/products?q=${wanted}`);
  await expect(page.getByRole("heading", { name: `Nothing matches “${wanted}”` })).toBeVisible();
  expect(await counted()).toEqual([[wanted, 2]]);
});
