// A seller's products: drafts can wait half finished, nobody sees what hasn't been checked, and new stock never undoes a sale.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { AdminProductsService } = require("../apps/api/dist/modules/admin-products/admin-products.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { takeStock } = require("../apps/api/dist/modules/products/product-stock");
const { SellerProductsService } = require("../apps/api/dist/modules/seller-products/seller-products.service");
const { SellerStockService } = require("../apps/api/dist/modules/seller-products/seller-stock.service");
const { SellerUploadsService } = require("../apps/api/dist/modules/seller-uploads/seller-uploads.service");
const { StallOpeningService } = require("../apps/api/dist/modules/stalls/stall-opening.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const deleted = [];
const cloudinary = {
  uploadImage: async (_file, folder) => ({ publicId: `shop/${folder}/${randomUUID()}`, url: `https://photos.example/${randomUUID()}.jpg` }),
  deleteImage: async (publicId) => void deleted.push(publicId)
};
const products = new SellerProductsService(prisma, cloudinary);
const stock = new SellerStockService(prisma);
const opening = new StallOpeningService(prisma, { enqueue: async () => true });
const uploads = new SellerUploadsService(cloudinary, prisma, opening, { log() {} });
const admin = new AdminProductsService(prisma, new AuditLogsService(prisma, { log() {} }), opening);
const description = "Thrown by hand, and fired twice in a small kiln.";

let categoryId;
let otherCategoryId;
let maker;
let neighbour;

before(async () => {
  [categoryId, otherCategoryId] = (await Promise.all([0, 1].map(() => db.category.create({ data: { name: "Products fixture", slug: randomUUID() } })))).map(({ id }) => id);
  [maker, neighbour] = [await createSeller(), await createSeller()];
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("a draft starts with a name and a category, and asking twice gives the same one", async () => {
  const title = "Mug " + randomUUID();
  const draft = await products.startDraft(maker, { categoryId, title });

  assert.deepEqual([draft.status, draft.title, draft.description, draft.priceCents, draft.stockQuantity], ["DRAFT", title, "", 0, 0]);
  assert.equal((await products.startDraft(maker, { categoryId, title })).id, draft.id);
  assert.notEqual((await products.startDraft(neighbour, { categoryId, title })).id, draft.id);

  await products.update(maker, draft.id, { description: "Half a sen" });
  assert.notEqual((await products.startDraft(maker, { categoryId, title })).id, draft.id);
});

test("a draft can be unfinished, but it can't go to an administrator like that", async () => {
  const { id } = await products.startDraft(maker, { categoryId, title: "Jug " + randomUUID() });
  const send = () => products.update(maker, id, { status: "PENDING_REVIEW" });

  await assert.rejects(send(), { status: 400, message: "Add at least one photo. Write at least 20 characters about it. Enter a price above zero." });
  await uploads.uploadProductImage(maker, id, { file: "photo" });
  await products.update(maker, id, { description, priceCents: 1900 });
  await assert.rejects(products.update(maker, id, { status: "PENDING_REVIEW", title: "Ju" }), { status: 400, message: "Give it a name of at least 3 characters." });
  assert.equal((await read(id)).status, "DRAFT");
  assert.equal((await send()).status, "PENDING_REVIEW");
  // It can't become unfinished again while someone looks at it.
  await assert.rejects(products.update(maker, id, { description: "" }), { status: 400 });
  await assert.rejects(products.update(maker, id, { priceCents: 0 }), { status: 400 });
});

test("a draft's web address follows its last name, until people may have the address", async () => {
  const key = randomUUID();
  const { id, slug } = await products.startDraft(maker, { categoryId, title: "First " + key });
  await uploads.uploadProductImage(maker, id, { file: "photo" });

  const sent = await products.update(maker, id, { description, priceCents: 1900, status: "PENDING_REVIEW", title: "Second " + key });
  assert.deepEqual([slug, sent.slug], ["first-" + key, "second-" + key]);

  await admin.approve(id, maker);
  await products.update(maker, id, { status: "DRAFT", title: "Third " + key });
  assert.equal((await products.update(maker, id, { status: "PENDING_REVIEW" })).slug, "second-" + key);
});

test("saving a draft leaves no record behind each time, but sending it does", async () => {
  const { id } = await createProduct({ status: "DRAFT" });
  const count = () => db.auditLog.count({ where: { entityId: id, action: "SELLER_PRODUCT_UPDATED" } });

  await products.update(maker, id, { description: description + " More." });
  assert.equal(await count(), 0);
  await products.update(maker, id, { status: "PENDING_REVIEW" });
  assert.equal(await count(), 1);
});

test("new words or photos take a product off sale until they are checked, whoever asks", async () => {
  const words = [{ title: "Something else" }, { description: description + " Ask me on another site." }, { categoryId: otherCategoryId }, { tags: ["free"] }, { slug: "x-" + randomUUID() },
    { optionNames: ["Colour"], variants: [{ optionValues: ["Blue"], priceCents: 2000 }] }];

  for (const change of words) {
    const { id } = await createProduct();
    assert.equal((await products.update(maker, id, change)).status, "PENDING_REVIEW", Object.keys(change)[0]);
  }

  const { id } = await createProduct();
  await uploads.uploadProductImage(maker, id, { file: "photo" });
  assert.equal((await read(id)).status, "PENDING_REVIEW");
});

test("a new price, new stock, fewer words and another order of photos keep a product on sale", async () => {
  const { id, images } = await createProduct({ tags: ["mug", "gift"], photos: 3 });

  const saved = await products.update(maker, id, { priceCents: 2500, stockQuantity: 9, tags: ["mug"], photoOrder: [images[2].id], removedPhotoIds: [images[0].id], title: "Fixture mug" });

  assert.deepEqual([saved.status, saved.priceCents, saved.stockQuantity, saved.tags], ["APPROVED", 2500, 9, ["mug"]]);
  assert.deepEqual(saved.images.map((image) => image.id), [images[2].id, images[1].id]);
});

test("a product from before today's rules can still get a new price", async () => {
  const { id } = await createProduct({ description: "Short.", photos: 0 });

  assert.equal((await products.update(maker, id, { priceCents: 2500, description: "Short." })).status, "APPROVED");
  await assert.rejects(products.update(maker, id, { description: "Shorter" }), { status: 400 });
});

test("photos go in the seller's order, and ones from another device stay", async () => {
  const { id, images: [first, second, third] } = await createProduct({ status: "DRAFT", photos: 3 });
  const { images: [foreign] } = await createProduct({ status: "DRAFT", photos: 1 });
  const { image: late } = await uploads.uploadProductImage(maker, id, { file: "photo" });

  const saved = await products.update(maker, id, { photoOrder: [third.id, first.id, foreign.id], removedPhotoIds: [second.id, foreign.id] });

  assert.deepEqual(saved.images.map((image) => [image.id, image.sortOrder]), [[third.id, 0], [first.id, 1], [late.id, 2]]);
  assert.equal(late.altText, null);
  assert.ok(await db.productImage.findUnique({ where: { id: foreign.id } }));
});

test("a removed photo leaves Cloudinary too, but only if it's the stall's own", async () => {
  const { id, images: [unused, borrowed] } = await createProduct({ status: "DRAFT", photos: 2 });
  await db.productImage.update({ where: { id: borrowed.id }, data: { publicId: "shop/stores/another/products/another/photo" } });
  deleted.length = 0;

  await products.update(maker, id, { removedPhotoIds: [unused.id, borrowed.id] });

  assert.deepEqual(deleted, [unused.publicId]);
  assert.deepEqual((await read(id)).images, []);
});

test("a photo that shoppers may have seen stays at Cloudinary, because orders and payments show it", async () => {
  const [onSale, wasOnSale, bought] = [await createProduct({ photos: 2 }), await createProduct({ status: "PENDING_REVIEW", photos: 2 }), await createProduct({ status: "DRAFT", photos: 2 })];
  await admin.approve(wasOnSale.id, maker);
  await order(bought.id, bought.images[0].url);
  deleted.length = 0;

  // Replacing a photo sends the new one first, and that already takes the product off sale.
  await uploads.uploadProductImage(maker, wasOnSale.id, { file: "photo" });
  assert.equal((await read(wasOnSale.id)).status, "PENDING_REVIEW");
  for (const { id, images } of [onSale, wasOnSale, bought]) await products.update(maker, id, { removedPhotoIds: [images[0].id] });

  assert.deepEqual(deleted, []);
  await assert.rejects(products.update(maker, onSale.id, { removedPhotoIds: [onSale.images[1].id] }), { status: 400, message: "Add at least one photo." });
});

test("a product can have 12 photos", async () => {
  const { id } = await createProduct({ status: "DRAFT", photos: 10 });

  const results = await Promise.allSettled([1, 2, 3, 4].map(() => uploads.uploadProductImage(maker, id, { file: "photo" })));

  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 2);
  assert.deepEqual((await read(id)).images.map(({ sortOrder }) => sortOrder).sort((a, b) => a - b), [...Array(12).keys()]);
});

test("a draft can be deleted for good, but not something on sale or something that was bought", async () => {
  const draft = await createProduct({ status: "DRAFT", photos: 1 });
  const onSale = await createProduct();
  const bought = await createProduct({ status: "ARCHIVED" });
  await order(bought.id, null);
  await db.cart.create({ data: { visitorKeyHash: randomUUID(), items: { create: { productId: draft.id, quantity: 1 } } } });
  deleted.length = 0;

  await assert.rejects(products.deleteDraft(neighbour, draft.id), { status: 404 });
  await assert.rejects(products.deleteDraft(maker, onSale.id), { status: 409 });
  await assert.rejects(products.deleteDraft(maker, bought.id), { status: 409 });
  assert.deepEqual(await products.deleteDraft(maker, draft.id), { id: draft.id });
  assert.equal(await db.product.findUnique({ where: { id: draft.id } }), null);
  assert.deepEqual(deleted.splice(0), draft.images.map(({ publicId }) => publicId));
});

test("something can't be deleted while a shopper is paying for it", async () => {
  const product = await createProduct({ status: "ARCHIVED" });
  const payment = await db.payment.create({ data: { providerRef: randomUUID(), amountCents: 2000, holdStatus: "HELD",
    checkoutSnapshot: { items: [{ productId: "another", quantity: 1 }, { productId: product.id, quantity: 1 }] } } });

  await assert.rejects(products.deleteDraft(maker, product.id), { status: 409, message: /paying for this right now/ });
  await db.payment.update({ where: { id: payment.id }, data: { holdStatus: "RELEASED" } });
  await products.deleteDraft(maker, product.id);
});

test("a page that was opened before the product went on sale can't take it off again", async () => {
  const { id } = await createProduct({ status: "DRAFT" });
  await products.update(maker, id, { status: "PENDING_REVIEW", statusSeen: "DRAFT" });
  await admin.approve(id, maker);
  const { images, title } = await read(id);

  await assert.rejects(products.update(maker, id, { statusSeen: "DRAFT", title: "Half a na" }), { status: 409 });
  await assert.rejects(uploads.uploadProductImage(maker, id, { file: "photo", statusSeen: "DRAFT" }), { status: 409 });
  const now = await read(id);
  assert.deepEqual([now.status, now.title, now.images.length], ["APPROVED", title, images.length]);
  assert.equal((await uploads.uploadProductImage(maker, id, { file: "photo", statusSeen: "APPROVED" })).status, "PENDING_REVIEW");
});

test("a new product goes straight to an administrator only with real words and a price", async () => {
  const create = (change) => products.create(maker, { categoryId, title: "Bowl " + randomUUID(), description, priceCents: 1900, stockQuantity: 1, status: "PENDING_REVIEW", ...change });

  await assert.rejects(create({ title: "   " }), { status: 400 });
  await assert.rejects(create({ description: " ".repeat(30) }), { status: 400 });
  await assert.rejects(create({ optionNames: ["Size"], variants: [{ optionValues: ["42"], priceCents: 0, stockQuantity: 1 }] }), { status: 400 });
  assert.equal((await create({})).status, "PENDING_REVIEW");
});

test("the seller reads why a product was turned down, but not the notes from before that was possible", async () => {
  const { id } = await createProduct({ status: "PENDING_REVIEW" });
  const { id: older } = await createProduct({ status: "REJECTED" });
  await db.auditLog.create({ data: { action: "PRODUCT_REJECTED", entity: "Product", entityId: older, metadata: { reason: "Rude note" } } });

  await admin.reject(id, maker, "  The photo is too dark.  ");

  assert.equal((await products.getOne(maker, id)).turnedDownBecause, "The photo is too dark.");
  assert.equal((await products.getOne(maker, older)).turnedDownBecause, null);
  await products.update(maker, id, { status: "PENDING_REVIEW" });
  assert.equal((await products.getOne(maker, id)).turnedDownBecause, null);
});

test("an administrator only approves what they have seen", async () => {
  const { id } = await createProduct({ status: "PENDING_REVIEW" });
  const look = async () => (await admin.getOne(id)).updatedAt.toISOString();

  const words = await look();
  await products.update(maker, id, { description: description + " Changed while they looked." });
  await assert.rejects(admin.approve(id, maker, words), { status: 409 });
  const photos = await look();
  await uploads.uploadProductImage(maker, id, { file: "photo" });
  await assert.rejects(admin.approve(id, maker, photos), { status: 409 });
  assert.equal((await read(id)).status, "PENDING_REVIEW");
  assert.equal((await admin.approve(id, maker, await look())).status, "APPROVED");
});

test("new stock for many things is saved together, with a record of each change", async () => {
  const cup = await createProduct({ stockQuantity: 4 });
  const shoe = await createShoe([3, 0]);
  const [small, large] = shoe.variants;

  const saved = await stock.change(maker, [
    { productId: cup.id, seen: 4, stockQuantity: 10 }, { productId: shoe.id, variantId: large.id, seen: 0, stockQuantity: 6 }, { productId: shoe.id, variantId: small.id, seen: 3, stockQuantity: 1 }]);

  assert.deepEqual(saved.map(({ id, stockQuantity }) => [id, stockQuantity]).sort(), [[cup.id, 10], [shoe.id, 7]].sort());
  assert.deepEqual((await read(shoe.id)).variants.map(({ stockQuantity }) => stockQuantity), [1, 6]);
  assert.deepEqual((await db.inventoryLog.findMany({ where: { productId: shoe.id }, orderBy: { change: "asc" } })).map(({ change, variantId }) => [variantId, change]),
    [[small.id, -2], [large.id, 6]]);
  assert.equal((await read(cup.id)).status, "APPROVED");
});

test("a number that was typed before a sale is refused, and nothing else is saved either", async () => {
  const [cup, bowl] = [await createProduct({ stockQuantity: 5 }), await createProduct({ stockQuantity: 5 })];
  const changes = [{ productId: bowl.id, seen: 5, stockQuantity: 8 }, { productId: cup.id, seen: 5, stockQuantity: 15 }];
  await db.$transaction((tx) => takeStock(tx, [{ productId: cup.id, quantity: 2 }]));

  await assert.rejects(stock.change(maker, changes), { status: 409 });
  assert.deepEqual([(await read(cup.id)).stockQuantity, (await read(bowl.id)).stockQuantity], [3, 5]);

  // The same change sent twice, after a bad connection, is fine.
  changes[1].seen = 3;
  await stock.change(maker, changes);
  await stock.change(maker, changes);
  assert.deepEqual([(await read(cup.id)).stockQuantity, (await read(bowl.id)).stockQuantity], [15, 8]);
});

test("the product page refuses such a number as well", async () => {
  const cup = await createProduct({ stockQuantity: 5 });
  const shoe = await createShoe([3, 2]);
  const choices = shoe.variants.map(({ optionValues }, index) => ({ optionValues, priceCents: 2000, stockQuantity: 9, stockSeen: [3, 2][index] }));
  await db.$transaction((tx) => takeStock(tx, [{ productId: cup.id, quantity: 1 }, { productId: shoe.id, variantId: shoe.variants[1].id, quantity: 1 }]));

  await assert.rejects(products.update(maker, cup.id, { stockQuantity: 6, stockSeen: 5 }), { status: 409 });
  await assert.rejects(products.update(maker, shoe.id, { optionNames: ["Size"], variants: choices }), { status: 409 });
  assert.equal((await products.update(maker, cup.id, { stockQuantity: 6, stockSeen: 4 })).stockQuantity, 6);
});

test("new or fewer options don't bring back what was sold while the seller was typing", async () => {
  const [shoe, twice] = [await createShoe([3, 5]), await createShoe([3, 5])];
  await db.$transaction((tx) => takeStock(tx, [shoe, twice].map(({ id, variants }) => ({ productId: id, variantId: variants[0].id, quantity: 1 }))));
  const both = twice.variants.map(({ optionValues, stockQuantity }) => ({ optionValues: [...optionValues, "Blue"], priceCents: 2000, stockQuantity }));

  await assert.rejects(products.update(maker, shoe.id, { optionNames: [], variants: [], priceCents: 2000, stockQuantity: 8, stockSeen: 8 }), { status: 409 });
  await assert.rejects(products.update(maker, twice.id, { optionNames: ["Size", "Colour"], variants: both, stockSeen: 8 }), { status: 409 });
  assert.deepEqual([(await read(shoe.id)).stockQuantity, (await read(twice.id)).stockQuantity], [7, 7]);
  assert.equal((await products.update(maker, twice.id, { optionNames: ["Size", "Colour"], variants: both, stockSeen: 7 })).stockQuantity, 8);
});

test("new stock never stands in the way of an order, whatever comes first in it", async () => {
  const [low, high] = (await Promise.all([1, 2].map(() => createProduct({ stockQuantity: 50 })))).map(({ id }) => id).sort();
  const restock = (seen) => stock.change(maker, [high, low].map((productId) => ({ productId, seen, stockQuantity: 100 })));
  const record = (tx, productId) => tx.inventoryLog.create({ data: { productId, change: -1, reason: "ORDER_CREATED" } });
  const during = async (first, second, seen) => {
    let saving;
    const sale = db.$transaction(async (tx) => {
      await first(tx);
      saving = restock(seen);
      // By now it's done, or it waits for the sale.
      await Promise.race([saving.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 400))]);
      await second(tx);
    }, { timeout: 20000 });
    return (await Promise.allSettled([sale, Promise.resolve(sale).catch(() => {}).then(() => saving)])).map(({ reason, status }) => reason?.status ?? status);
  };

  // An order that writes down what was sold, last product first.
  assert.deepEqual(await during((tx) => record(tx, high), (tx) => record(tx, low), 50), ["fulfilled", "fulfilled"]);
  // A checkout that takes stock, first product first. The seller has to look again.
  const take = (productId) => (tx) => takeStock(tx, [{ productId, quantity: 1 }]);
  assert.deepEqual(await during(take(low), take(high), 100), ["fulfilled", 409]);
  assert.deepEqual([(await read(low)).stockQuantity, (await read(high)).stockQuantity], [99, 99]);
});

test("sales and new stock at the same moment both count", async () => {
  const cups = await Promise.all([1, 2, 3].map(() => createProduct({ stockQuantity: 50 })));
  const sell = () => db.$transaction((tx) => takeStock(tx, cups.map(({ id }) => ({ productId: id, quantity: 1 }))), { timeout: 20000, maxWait: 20000 });
  const restock = () => stock.change(maker, cups.map(({ id }) => ({ productId: id, seen: 50, stockQuantity: 100 })).reverse());

  const [restocked, ...sales] = await Promise.allSettled([restock(), sell(), sell(), sell(), sell()]);

  assert.ok(sales.every(({ status }) => status === "fulfilled"), "a sale waited forever");
  const start = restocked.status === "fulfilled" ? 100 : 50;
  assert.deepEqual(await Promise.all(cups.map(async ({ id }) => (await read(id)).stockQuantity)), [start - 4, start - 4, start - 4]);
});

test("nobody changes another stall's stock, or the wrong part of a product", async () => {
  const cup = await createProduct({ stockQuantity: 5 });
  const shoe = await createShoe([3, 2]);
  const change = (one, who = maker) => stock.change(who, [{ seen: 5, stockQuantity: 9, ...one }]);

  await assert.rejects(change({ productId: cup.id }, neighbour), { status: 404 });
  await assert.rejects(change({ productId: shoe.id }), { status: 409 });
  await assert.rejects(change({ productId: cup.id, variantId: shoe.variants[0].id }), { status: 409 });
  await assert.rejects(stock.change(maker, [1, 2].map((stockQuantity) => ({ productId: cup.id, seen: 5, stockQuantity }))), { status: 400 });
  assert.equal((await read(cup.id)).stockQuantity, 5);
  assert.equal((await stock.getAll(neighbour)).some(({ id }) => id === cup.id), false);
  assert.ok((await stock.getAll(maker)).some(({ id }) => id === cup.id));
});

const read = (id) => db.product.findUniqueOrThrow({ where: { id }, include: { images: true, variants: { orderBy: { sortOrder: "asc" } } } });

async function createSeller() {
  const user = await db.user.create({ data: { email: `${randomUUID()}@example.invalid`, fullName: "Selam Seller", passwordHash: "not-used", role: "SELLER",
    sellerProfile: { create: { status: "APPROVED", store: { create: { name: "Stall", slug: randomUUID(), description: "Fixture", status: "APPROVED" } } } } } });

  return user.id;
}

async function createProduct({ photos = 1, ...data } = {}) {
  const store = await db.store.findFirstOrThrow({ where: { sellerProfile: { userId: maker } } });
  const id = "c" + randomUUID().replaceAll("-", "").slice(0, 24);
  const images = Array.from({ length: photos }, (_, sortOrder) => ({ publicId: `shop/stores/${store.id}/products/${id}/${randomUUID()}`, sortOrder, url: `https://photos.example/${randomUUID()}.jpg` }));

  return db.product.create({
    data: { id, storeId: store.id, categoryId, title: "Fixture mug", slug: randomUUID(), description, priceCents: 2000, stockQuantity: 5, status: "APPROVED", images: { create: images }, ...data },
    include: { images: { orderBy: { sortOrder: "asc" } }, variants: { orderBy: { sortOrder: "asc" } } }
  });
}

const createShoe = ([small, large]) => createProduct({ stockQuantity: small + large, optionNames: ["Size"],
  variants: { create: [{ optionValues: ["42"], sortOrder: 0, stockQuantity: small }, { optionValues: ["43"], sortOrder: 1, stockQuantity: large }] } });

async function order(productId, productImage) {
  const { storeId } = await db.product.findUniqueOrThrow({ where: { id: productId } });

  return db.order.create({ data: { orderNumber: randomUUID(), status: "PAID", subtotalCents: 1, totalCents: 1, shippingAddress: {}, contactName: "Abel", contactEmail: "abel@example.invalid", linkKey: randomUUID(),
    items: { create: { productId, storeId, productTitle: "Fixture mug", productImage, unitPriceCents: 1, quantity: 1, totalCents: 1 } } } });
}
