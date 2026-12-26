// Carts and orders point at a product's options, so saving a product must never swap or lose them.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ProductsService } = require("../apps/api/dist/modules/products/products.service");
const { SellerProductsService } = require("../apps/api/dist/modules/seller-products/seller-products.service");
const { StockAlertsService } = require("../apps/api/dist/modules/stock-alerts/stock-alerts.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const sellerProducts = new SellerProductsService(prisma);
const shop = new ProductsService(prisma);

let sellerId;
let categoryId;

before(async () => {
  const key = randomUUID();
  const seller = await db.user.create({ data: { email: "options-" + key + "@example.invalid", fullName: "Maker", passwordHash: "unused", role: "SELLER",
    sellerProfile: { create: { status: "APPROVED", store: { create: { name: "Store", slug: key, description: "Fixture", status: "APPROVED" } } } } } });
  sellerId = seller.id;
  categoryId = (await db.category.create({ data: { name: "Options fixture", slug: key } })).id;
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("a product takes its lowest price and its total stock from its options", async () => {
  const product = await createShoe();

  assert.equal(product.priceCents, 4000);
  assert.equal(product.stockQuantity, 5);
  assert.deepEqual(product.variants.map(({ optionValues, priceCents, stockQuantity }) => [...optionValues, priceCents, stockQuantity]),
    [["Blue", "42", 4500, 2], ["Blue", "43", 4500, 0], ["Red", "42", 4000, 3]]);
  assert.deepEqual((await stockLog(product)).map(({ variantId, change }) => [variantId, change]),
    [[product.variants[0].id, 2], [product.variants[2].id, 3]]);
});

test("shoppers see each option with its own price and stock", async () => {
  const { id, slug } = await createShoe();
  await db.product.update({ where: { id }, data: { status: "APPROVED" } });

  const seen = await shop.getOneBySlug(slug);
  assert.equal(seen.hasSeveralPrices, true);
  assert.deepEqual(seen.optionNames, ["Colour", "Size"]);
  assert.deepEqual(seen.variants[0], { id: seen.variants[0].id, imageId: null, optionValues: ["Blue", "42"], oldPriceCents: null, priceCents: 4500, stockQuantity: 2 });
  const listed = (await shop.getAll({ storeSlug: seen.store.slug })).items.find((item) => item.id === id);
  assert.equal(listed.hasSeveralPrices, true);
  assert.equal(listed.variants, undefined);
});

test("an option keeps its identity when its price, order or capital letters change", async () => {
  const product = await createShoe();
  const [blue42, , red42] = product.variants;

  const saved = await sellerProducts.update(sellerId, product.id, { optionNames: ["Color", "Size"],
    variants: [choice(["red", "42"], 3900, 3), choice(["Blue", "42"], 5000, 1), choice(["Green", "42"], 5000, 4)] });

  assert.deepEqual(saved.variants.slice(0, 2).map(({ id }) => id), [red42.id, blue42.id]);
  assert.deepEqual(saved.variants.map(({ optionValues, priceCents }) => [optionValues[0], priceCents]), [["red", 3900], ["Blue", 5000], ["Green", 5000]]);
  assert.equal(saved.priceCents, 3900);
  assert.equal(saved.stockQuantity, 8);
});

test("saving without a stock number keeps what is left, even if some were sold meanwhile", async () => {
  const product = await createShoe();
  await db.productVariant.update({ where: { id: product.variants[0].id }, data: { stockQuantity: 1, sku: "B42" } });

  const saved = await sellerProducts.update(sellerId, product.id, { optionNames: product.optionNames,
    variants: product.variants.map(({ optionValues, priceCents }) => ({ optionValues, priceCents })) });

  assert.deepEqual(saved.variants.map(({ stockQuantity }) => stockQuantity), [1, 0, 3]);
  assert.equal(saved.variants[0].sku, "B42");
  assert.equal(saved.stockQuantity, 4);
});

test("the price and stock of a product with options can't be changed on their own", async () => {
  const product = await createShoe();

  await assert.rejects(sellerProducts.update(sellerId, product.id, { stockQuantity: 50 }), { status: 400 });
  await assert.rejects(sellerProducts.update(sellerId, product.id, { priceCents: 100 }), { status: 400 });
  assert.equal((await sellerProducts.update(sellerId, product.id, { title: "New name" })).stockQuantity, 5);
});

test("an option can have its own photo, but only one of the product's", async () => {
  const [product, other] = [await createShoe(), await createShoe()];
  const addPhoto = ({ id }) => db.productImage.create({ data: { productId: id, url: "https://example.invalid/shoe.webp" } });
  const [photo, foreign] = [await addPhoto(product), await addPhoto(other)];
  const save = (imageId) => sellerProducts.update(sellerId, product.id, { optionNames: product.optionNames,
    variants: product.variants.map(({ optionValues, priceCents }) => ({ optionValues, priceCents, imageId })) });

  assert.deepEqual((await save(photo.id)).variants.map(({ imageId }) => imageId), [photo.id, photo.id, photo.id]);
  assert.equal((await save(undefined)).variants[0].imageId, photo.id);
  await assert.rejects(save(foreign.id), { status: 400 });
  assert.equal((await save(null)).variants[0].imageId, null);
});

test("a seller can take the options away again", async () => {
  const product = await createShoe();

  const saved = await sellerProducts.update(sellerId, product.id, { optionNames: [], variants: [], priceCents: 3000, stockQuantity: 7 });

  assert.deepEqual([saved.optionNames, saved.variants, saved.priceCents, saved.stockQuantity], [[], [], 3000, 7]);
});

test("people are emailed once when what they wanted is back, however often they asked", async () => {
  const email = "waiting-" + randomUUID() + "@example.invalid";
  const sent = [];
  const alerts = new StockAlertsService(prisma, { enqueue: async (id, job) => (job.to === email ? sent.push(job) > 0 : false) }, { isConfigured: () => true });
  const waiting = () => db.stockAlert.count({ where: { email } });
  const shoe = await createShoe();
  const plain = await sellerProducts.create(sellerId, { categoryId, title: "Cup " + randomUUID(), description: "A fixture cup without options.", priceCents: 900, stockQuantity: 0 });
  await db.product.updateMany({ where: { id: { in: [shoe.id, plain.id] } }, data: { status: "APPROVED" } });
  const [blue42, blue43] = shoe.variants;

  await alerts.ask({ email, productId: shoe.id, variantId: blue43.id });
  await alerts.ask({ email, productId: shoe.id, variantId: blue43.id });
  await alerts.ask({ email, productId: plain.id });
  await alerts.ask({ email, productId: plain.id });
  await assert.rejects(alerts.ask({ email, productId: shoe.id, variantId: blue42.id }), /back in stock already/);
  await assert.rejects(alerts.ask({ email, productId: plain.id, variantId: blue43.id }), /not found/);
  assert.equal(await waiting(), 2);

  // The shoe has other sizes in stock, but not the one that was asked for.
  await alerts.sendDue();
  assert.deepEqual(sent, []);

  await sellerProducts.update(sellerId, shoe.id, { optionNames: ["Colour", "Size"], variants: [choice(["Blue", "42"], 4500, 0), choice(["Blue", "43"], 4500, 1)] });
  await alerts.sendDue();
  await alerts.sendDue();
  assert.deepEqual(sent.map(({ productTitle, productSlug }) => [productTitle, productSlug]), [[shoe.title + " (Colour: Blue, Size: 43)", shoe.slug]]);

  // Nothing is sent for something that shoppers can't open.
  await db.product.update({ where: { id: plain.id }, data: { stockQuantity: 4, status: "ARCHIVED" } });
  await alerts.sendDue();
  assert.equal(await waiting(), 1);
  await db.product.update({ where: { id: plain.id }, data: { status: "APPROVED" } });
  await alerts.sendDue();
  assert.deepEqual([sent.length, await waiting()], [2, 0]);
});

function choice(optionValues, priceCents, stockQuantity) {
  return { optionValues, priceCents, stockQuantity };
}

function createShoe() {
  return sellerProducts.create(sellerId, { categoryId, title: "Shoe " + randomUUID(), description: "A fixture shoe with options.", priceCents: 1, stockQuantity: 99,
    optionNames: ["Colour", "Size"], variants: [choice(["Blue", "42"], 4500, 2), choice(["Blue", "43"], 4500, 0), choice(["Red", "42"], 4000, 3)] });
}

const stockLog = (product) => db.inventoryLog.findMany({ where: { productId: product.id }, orderBy: { change: "asc" } });
