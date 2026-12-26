// A new stall opens by itself with the last of the four things it needs, and shoppers can't see it before that.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { setTimeout: wait } = require("node:timers/promises");
const { PrismaClient } = require("@prisma/client");

const { AdminProductsService } = require("../apps/api/dist/modules/admin-products/admin-products.service");
const { AdminSellerApplicationsService } = require("../apps/api/dist/modules/admin-seller-applications/admin-seller-applications.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { CartService } = require("../apps/api/dist/modules/cart/cart.service");
const { SellerDeliveryService } = require("../apps/api/dist/modules/delivery/seller-delivery.service");
const { PayoutAccountsService } = require("../apps/api/dist/modules/payouts/payout-accounts.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ProductsService } = require("../apps/api/dist/modules/products/products.service");
const { SalePricesService } = require("../apps/api/dist/modules/sale-prices/sale-prices.service");
const { SellerDashboardService } = require("../apps/api/dist/modules/seller-dashboard/seller-dashboard.service");
const { SellerProductsService } = require("../apps/api/dist/modules/seller-products/seller-products.service");
const { SellerUploadsService } = require("../apps/api/dist/modules/seller-uploads/seller-uploads.service");
const { FollowsService } = require("../apps/api/dist/modules/stalls/follows.service");
const { StallOpeningService } = require("../apps/api/dist/modules/stalls/stall-opening.service");
const { StallsService } = require("../apps/api/dist/modules/stalls/stalls.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const auditLogs = new AuditLogsService(prisma, { log() {} });
const emailQueue = { enqueue: async (id, job) => void emails.push({ id, ...job }) };
const opening = new StallOpeningService(prisma, emailQueue);
const applications = new AdminSellerApplicationsService(prisma, emailQueue, { log() {} });
const cloudinary = { uploadImage: async () => ({ publicId: randomUUID(), url: "https://photos.example/stall.jpg" }) };
const uploads = new SellerUploadsService(cloudinary, prisma, opening, { log() {} });
const delivery = new SellerDeliveryService(prisma, opening);
const accounts = new PayoutAccountsService(prisma, { confirmPassword: async () => {} }, auditLogs, emailQueue, opening);
const admin = new AdminProductsService(prisma, auditLogs, opening);
const mine = new SellerProductsService(prisma, cloudinary);
const dashboard = new SellerDashboardService(prisma);
const sales = new SalePricesService(prisma);
const cart = new CartService(prisma, { invalidate: async () => {} });
const shop = new ProductsService(prisma);
const stalls = new StallsService(prisma, shop);
const follows = new FollowsService(prisma, shop);

let categoryId;
let adminId;
let emails;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Opening fixture", slug: randomUUID() } })).id;
  adminId = (await createUser("ADMIN")).id;
});

beforeEach(() => {
  emails = [];
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

const steps = {
  hasPhoto: ({ userId }) => uploads.uploadStoreBanner(userId, { file: "photo" }),
  hasDelivery: ({ userId }) => delivery.replace(userId, { dispatchDays: 1, rates: [{ place: "ET", priceCents: 300, freeFromCents: null, minDays: 1, maxDays: 3 }] }),
  hasAccount: ({ userId }) => accounts.change(userId, { bank: "Telebirr", holder: "Selam Seller", number: "0912345678", password: "right" }),
  product: ({ productId }) => admin.approve(productId, adminId)
};
const names = Object.keys(steps);

test("whatever comes last, the stall opens with it, and shoppers can't see it before", async () => {
  for (const last of names) {
    const stall = await createStall();
    const buyer = await createUser();
    emails = [];

    for (const name of [...names.filter((name) => name !== last), last]) {
      assert.equal(await isSeen(stall), false);
      await assert.rejects(cart.addItem({ userId: buyer.id }, { productId: stall.productId, quantity: 1 }), { status: 404 });
      await assert.rejects(follows.follow(buyer.id, stall.id), { status: 404 });
      await steps[name](stall);
    }

    assert.equal(await isSeen(stall), true, last);
    await cart.addItem({ userId: buyer.id }, { productId: stall.productId, quantity: 1 });
    const { openedAt } = await read(stall);
    assert.ok(Date.now() - openedAt < 10_000);
    assert.deepEqual((await stalls.getOne(stall.slug)).openedAt, openedAt);
    assert.equal(await db.auditLog.count({ where: { entityId: stall.id, action: "STORE_OPENED" } }), 1);
    assert.deepEqual(emails.filter(({ kind }) => kind === "stall-open").map(({ storeName, storeSlug, to }) => [storeName, storeSlug, to]), [[stall.name, stall.slug, stall.email]]);

    // Whatever changes later, it doesn't open twice.
    await steps[last === "product" ? "hasDelivery" : last](stall);
    assert.deepEqual((await read(stall)).openedAt, openedAt);
    assert.equal(emails.filter(({ kind }) => kind === "stall-open").length, 1);
  }
});

test("the last two things can happen at the same moment", async () => {
  for (const pair of [["hasDelivery", "hasAccount"], ["hasPhoto", "product"], ["product", "hasDelivery"], ["hasAccount", "product"]]) {
    for (let time = 0; time < 5; time += 1) {
      const stall = await createStall();
      for (const name of names.filter((name) => !pair.includes(name))) await steps[name](stall);

      await Promise.all(pair.map((name) => steps[name](stall)));

      assert.equal(await isSeen(stall), true, pair.join());
      assert.equal(emails.filter(({ to, kind }) => to === stall.email && kind === "stall-open").length, 1);
      assert.notEqual((await db.product.findUniqueOrThrow({ where: { id: stall.productId } })).inShopSince, null);
    }
  }
});

test("a product that we approve while the stall opens is in the shop too, and the stall opens once", async () => {
  const stall = await createStall();
  const second = await createProduct(stall.id);
  for (const name of ["hasPhoto", "hasDelivery", "product"]) await steps[name](stall);

  // Both get as far as they can before the first one goes on.
  const { both } = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "products" WHERE "id" = ${second} FOR UPDATE`;
    const account = steps.hasAccount(stall);
    await wait(300);
    const both = Promise.all([account, admin.approve(second, adminId)]);
    await wait(300);

    return { both };
  });
  await both;

  assert.equal(await db.auditLog.count({ where: { entityId: stall.id, action: "STORE_OPENED" } }), 1);
  assert.equal(emails.filter(({ kind }) => kind === "stall-open").length, 1);
  assert.equal(await db.product.count({ where: { storeId: stall.id, status: "APPROVED", inShopSince: { not: null } } }), 2);
});

test("a stall doesn't open with a product that the seller is taking back", async () => {
  const stall = await createStall();
  for (const name of ["hasPhoto", "hasDelivery", "product"]) await steps[name](stall);

  const { account } = await db.$transaction(async (tx) => {
    await tx.product.update({ where: { id: stall.productId }, data: { status: "DRAFT" } });
    const account = steps.hasAccount(stall);
    await wait(300);

    return { account };
  });
  await account;

  assert.equal((await read(stall)).openedAt, null);
});

test("the seller sees what is left, with the product that is closest to the shop", async () => {
  const stall = await createStall({ status: "DRAFT", title: "First jug" });
  const setup = async () => (await dashboard.getDashboard(stall.userId)).setup;
  const nothing = { hasPhoto: false, hasDelivery: false, hasAccount: false, product: null };
  assert.deepEqual(await setup(), { ...nothing, product: { id: stall.productId, title: "First jug", status: "DRAFT" } });

  await db.product.update({ where: { id: stall.productId }, data: { status: "ARCHIVED" } });
  assert.deepEqual(await setup(), nothing);

  const waiting = await createProduct(stall.id, { title: "Second jug" });
  await createProduct(stall.id, { status: "REJECTED", title: "Third jug" });
  await steps.hasPhoto(stall);
  await steps.hasDelivery(stall);
  assert.deepEqual(await setup(), { hasPhoto: true, hasDelivery: true, hasAccount: false, product: { id: waiting, title: "Second jug", status: "PENDING_REVIEW" } });

  // Someone who takes all the prices away again sends everything for free, so that isn't done.
  await delivery.replace(stall.userId, { dispatchDays: 1, rates: [] });
  assert.equal((await setup()).hasDelivery, false);

  await steps.hasDelivery(stall);
  await steps.hasAccount(stall);
  assert.equal(await isSeen(stall), false);
  await admin.approve(waiting, adminId);
  assert.equal(await setup(), null);
});

test("the days that a price counts begin when the stall opens, not when we approve the product", async () => {
  const stall = await createStall();
  const mug = () => db.product.findUniqueOrThrow({ where: { id: stall.productId } });
  await steps.product(stall);
  assert.deepEqual([(await mug()).status, (await mug()).inShopSince], ["APPROVED", null]);

  // Nobody could buy it at this price, so there is no old price to show yet.
  await assert.rejects(sales.set(stall.userId, stall.productId, { priceCents: 1000, startsOn: day(40), endsOn: day(45) }), { status: 409, message: "Only something that is in the shop can have a sale price." });
  assert.deepEqual(await sales.getAll(stall.userId), []);
  // It went back for another look and was approved again.
  await mine.update(stall.userId, stall.productId, { title: "Mug with a handle", priceCents: 3000 });
  await steps.product(stall);

  for (const name of ["hasPhoto", "hasDelivery", "hasAccount"]) await steps[name](stall);
  const { openedAt } = await read(stall);
  const { inShopSince, leftShopAt } = await mug();
  assert.ok(Math.abs(inShopSince - openedAt) < 5000);
  assert.equal(leftShopAt, null);
  const [{ isInShop, wait }] = await sales.getAll(stall.userId);
  assert.deepEqual([isInShop, wait.until >= day(30)], [true, true]);
  await assert.rejects(sales.set(stall.userId, stall.productId, { priceCents: 1000, startsOn: day(20), endsOn: day(25) }), { status: 409 });
});

test("what was in a cart already can't be bought while the stall is closed", async () => {
  const stall = await createStall();
  const buyer = await createUser();
  await steps.product(stall);
  await db.cart.create({ data: { userId: buyer.id, items: { create: { productId: stall.productId, quantity: 1 } } } });

  const { items: [item] } = await cart.getCart({ userId: buyer.id });
  assert.deepEqual(item.validation.issues.map(({ code }) => code), ["STORE_UNAVAILABLE"]);
  await assert.rejects(cart.updateItem({ userId: buyer.id }, item.id, { quantity: 2 }), { status: 409 });
});

test("at the launch, a stall that has had something in the shop stays open, and an empty one gets the list", async () => {
  const [archived, sold, empty, waiting] = [await createStall(), await createStall(), await createStall({ status: "DRAFT" }), await createStall()];
  await steps.product(archived);
  await db.product.update({ where: { id: archived.productId }, data: { status: "ARCHIVED" } });
  await db.product.update({ where: { id: sold.productId }, data: { status: "ARCHIVED" } });
  await db.order.create({ data: { orderNumber: "OPENING-" + randomUUID(), subtotalCents: 2000, totalCents: 2000, shippingAddress: {}, contactName: "Vera", contactEmail: "vera@example.invalid", linkKey: randomUUID(),
    items: { create: { productId: sold.productId, storeId: sold.id, productTitle: "Mug", quantity: 1, unitPriceCents: 2000, totalCents: 2000 } } } });
  const [, ...updates] = readFileSync("apps/api/prisma/migrations/20261230000100_stall_opening/migration.sql", "utf8").split(";").filter((part) => part.trim());
  let opened;

  // Other tests share this database, so nothing of this stays.
  await assert.rejects(db.$transaction(async (tx) => {
    for (const update of updates) await tx.$executeRawUnsafe(update);
    opened = await Promise.all([archived, sold, empty, waiting].map(async ({ id }) => {
      const { createdAt, openedAt } = await tx.store.findUniqueOrThrow({ where: { id } });
      return openedAt && openedAt.getTime() === createdAt.getTime();
    }));
    throw new Error("Undo");
  }), { message: "Undo" });

  assert.deepEqual(opened, [true, true, null, null]);
});

test("an open stall stays open without anything in it", async () => {
  const stall = await createStall();
  for (const name of names) await steps[name](stall);
  const { openedAt } = await read(stall);

  await mine.archive(stall.userId, stall.productId);
  await delivery.replace(stall.userId, { dispatchDays: 1, rates: [] });

  assert.deepEqual((await read(stall)).openedAt, openedAt);
  assert.equal((await stalls.getOne(stall.slug)).id, stall.id);
  assert.equal((await dashboard.getDashboard(stall.userId)).setup, null);
});

test("a suspended stall stays hidden, and hears nothing until we let it back in", async () => {
  const stall = await createStall();
  for (const name of names.slice(0, 3)) await steps[name](stall);
  await db.store.update({ where: { id: stall.id }, data: { status: "SUSPENDED" } });
  emails = [];

  await steps.product(stall);

  assert.equal(await isSeen(stall), false);
  assert.deepEqual(emails, []);
  await db.store.update({ where: { id: stall.id }, data: { status: "APPROVED" } });
  assert.equal(await isSeen(stall), true);
});

const day = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const read = ({ id }) => db.store.findUniqueOrThrow({ where: { id } });

/** Everywhere that a shopper could come across it. It is either on all of them or on none. */
async function isSeen({ id, slug, productSlug }) {
  const found = await Promise.all([
    stalls.getOne(slug).then(Boolean, () => false),
    shop.getOneBySlug(productSlug).then(Boolean, () => false),
    shop.getAll({ storeSlug: slug }).then(({ items }) => items.length > 0),
    shop.getAll({ categorySlug: undefined, storeId: id }).then(({ items }) => items.length > 0),
    shop.getStalls([id], 0).then(({ length }) => length > 0)
  ]);
  assert.equal(new Set(found).size, 1, found.join());

  return found[0];
}

function createUser(role = "BUYER") {
  return db.user.create({ data: { email: "opening-" + randomUUID() + "@example.invalid", fullName: "Selam Seller", passwordHash: "unused", role } });
}

/** Starts the way every stall does: someone applies, and an administrator accepts it. */
async function createStall(product) {
  const { email, id: userId } = await createUser();
  const name = "Kiln " + randomUUID();
  const application = await db.sellerApplication.create({ data: { userId, storeName: name, storeDescription: "Pots from a small kiln.", phone: "0912345678", address: "Hawassa" } });
  await applications.approve(application.id, adminId);
  const { id, slug } = await db.store.findFirstOrThrow({ where: { sellerProfile: { userId } } });
  const productId = await createProduct(id, product);
  const { slug: productSlug } = await db.product.findUniqueOrThrow({ where: { id: productId } });

  return { id, email, name, productId, productSlug, slug, userId };
}

async function createProduct(storeId, more = {}) {
  const { id } = await db.product.create({
    data: { storeId, categoryId, title: "Mug", slug: randomUUID(), description: "Thrown by hand, and fired twice in a small kiln.", priceCents: 2000, stockQuantity: 5, status: "PENDING_REVIEW", images: { create: { url: "https://photos.example/mug.jpg" } }, ...more }
  });

  return id;
}
