// Shoppers can't see a stall before it opens.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { PrismaClient } = require("@prisma/client");

const { AdminProductsService } = require("../apps/api/dist/modules/admin-products/admin-products.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { CartService } = require("../apps/api/dist/modules/cart/cart.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ProductsService } = require("../apps/api/dist/modules/products/products.service");
const { FollowsService } = require("../apps/api/dist/modules/stalls/follows.service");
const { StallsService } = require("../apps/api/dist/modules/stalls/stalls.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const auditLogs = new AuditLogsService(prisma, { log() {} });
const admin = new AdminProductsService(prisma, auditLogs);
const cart = new CartService(prisma, { invalidate: async () => {} });
const shop = new ProductsService(prisma);
const stalls = new StallsService(prisma, shop);
const follows = new FollowsService(prisma, shop);

let categoryId;
let adminId;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Opening fixture", slug: randomUUID() } })).id;
  adminId = (await createUser("ADMIN")).id;
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("shoppers can't come across a stall before it opens", async () => {
  const stall = await createStall({ status: "APPROVED" });
  const buyer = await createUser();
  assert.equal(await isSeen(stall), false);
  await assert.rejects(cart.addItem({ userId: buyer.id }, { productId: stall.productId, quantity: 1 }), { status: 404 });
  await assert.rejects(follows.follow(buyer.id, stall.id), { status: 404 });

  const { openedAt } = await open(stall);

  assert.equal(await isSeen(stall), true);
  assert.deepEqual((await stalls.getOne(stall.slug)).openedAt, openedAt);
  await cart.addItem({ userId: buyer.id }, { productId: stall.productId, quantity: 1 });
  await follows.follow(buyer.id, stall.id);
});

test("what was in a cart already can't be bought while the stall is closed", async () => {
  const stall = await createStall({ status: "APPROVED" });
  const buyer = await createUser();
  await db.cart.create({ data: { userId: buyer.id, items: { create: { productId: stall.productId, quantity: 1 } } } });

  const { items: [item] } = await cart.getCart({ userId: buyer.id });
  assert.deepEqual(item.validation.issues.map(({ code }) => code), ["STORE_UNAVAILABLE"]);
  await assert.rejects(cart.updateItem({ userId: buyer.id }, item.id, { quantity: 2 }), { status: 409 });
});

test("at the launch, a stall that has had something in the shop stays open, and an empty one gets the list", async () => {
  const [archived, sold, empty, waiting] = [await createStall(), await createStall(), await createStall({ status: "DRAFT" }), await createStall()];
  await admin.approve(archived.productId, adminId);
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

const open = ({ id }) => db.store.update({ where: { id }, data: { openedAt: new Date() } });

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

/** A stall that isn't open yet, with one product. */
async function createStall(product) {
  const { id: userId } = await createUser();
  const name = "Kiln " + randomUUID();
  const { id, slug } = await db.store.create({ data: { name, slug: randomUUID(), description: "Pots from a small kiln.", openedAt: null, sellerProfile: { create: { userId, status: "APPROVED" } } } });
  const productId = await createProduct(id, product);
  const { slug: productSlug } = await db.product.findUniqueOrThrow({ where: { id: productId } });

  return { id, productId, productSlug, slug, userId };
}

async function createProduct(storeId, more = {}) {
  const { id } = await db.product.create({
    data: { storeId, categoryId, title: "Mug", slug: randomUUID(), description: "Thrown by hand, and fired twice in a small kiln.", priceCents: 2000, stockQuantity: 5, status: "PENDING_REVIEW", images: { create: { url: "https://photos.example/mug.jpg" } }, ...more }
  });

  return id;
}
