// Sale prices: they start and end by the clock, and the old price next to one is what shoppers really paid.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { AdminProductsService } = require("../apps/api/dist/modules/admin-products/admin-products.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { CategoriesService } = require("../apps/api/dist/modules/categories/categories.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ProductsService } = require("../apps/api/dist/modules/products/products.service");
const { SalePricesService } = require("../apps/api/dist/modules/sale-prices/sale-prices.service");
const { SellerProductsService } = require("../apps/api/dist/modules/seller-products/seller-products.service");
const { StallOpeningService } = require("../apps/api/dist/modules/stalls/stall-opening.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const sales = new SalePricesService(prisma);
const shop = new ProductsService(prisma);
const products = new SellerProductsService(prisma, {});
const admin = new AdminProductsService(prisma, new AuditLogsService(prisma, { log() {} }), new StallOpeningService(prisma, {}));

const DAY_MS = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY_MS);
const day = (days) => at(days).toISOString().slice(0, 10);

let category;
let maker;
let neighbour;

before(async () => {
  category = await db.category.create({ data: { name: "Sale fixture", slug: randomUUID() } });
  [maker, neighbour] = [await createSeller(), await createSeller()];
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("a sale starts and ends by the clock, and shoppers see the old price as long as it goes on", async () => {
  const mug = await createProduct();
  const [mine] = (await sales.set(maker, mug.id, { priceCents: 1500, endsOn: day(6) })).filter(({ id }) => id === mug.id);

  assert.deepEqual(mine.sale, { priceCents: 1500, startsOn: day(0), endsOn: day(6), isOn: true });
  assert.deepEqual(await seen(mug), [1500, 2000, day(6)]);
  assert.deepEqual((await list({ sale: true })).map(({ id }) => id), [mug.id]);

  await moveSale(mug, { startsAt: at(1) });
  assert.deepEqual(await seen(mug), [2000, null, null]);
  await moveSale(mug, { startsAt: at(-2), endsAt: at(-1) });
  assert.deepEqual(await seen(mug), [2000, null, null]);
  assert.deepEqual(await list({ sale: true }), []);
});

test("the menu only offers a sale while there is something in it that people can buy", async () => {
  const [{ id: storeId }, mug] = [await storeOf(maker), await createProduct()];
  const hasSale = async () => (await new CategoriesService(prisma).getAll()).find(({ id }) => id === category.id).hasSale;

  assert.equal(await hasSale(), false);
  await sales.set(maker, mug.id, { priceCents: 1500, endsOn: day(6) });
  assert.equal(await hasSale(), true);
  await db.store.update({ where: { id: storeId }, data: { pausedAt: new Date() } });
  assert.equal(await hasSale(), false);
  await db.store.update({ where: { id: storeId }, data: { pausedAt: null } });
  await db.product.update({ where: { id: mug.id }, data: { stockQuantity: 0 } });
  assert.equal(await hasSale(), false);
  await db.product.update({ where: { id: mug.id }, data: { stockQuantity: 1 } });
  assert.equal(await hasSale(), true);
  await sales.end(maker, mug.id);
  assert.equal(await hasSale(), false);
});

test("something new has to be in the shop for 30 days first", async () => {
  const { id } = await createProduct({ inShopSince: null, status: "PENDING_REVIEW" });
  const sell = (startsOn) => sales.set(maker, id, { priceCents: 1500, startsOn, endsOn: day(40) });

  await assert.rejects(sell(day(35)), { status: 409, message: "Only something that is in the shop can have a sale price." });
  await admin.approve(id, maker);
  await assert.rejects(sell(), { status: 400, message: "A sale can last 30 days at most." });
  await assert.rejects(sell(day(29)), { status: 409, message: /^We haven’t seen it in the shop at this price for 30 days yet\. .+ The sale can start on / });
  assert.equal((await findMine(id)).wait.until, day(31));
  assert.deepEqual((await findMine(id)).sale, null);
  await sell(day(31));
  assert.deepEqual(await seen({ id }), [2000, null, null]);
});

test("days out of the shop don't count, so a price that nobody saw can't be the old price", async () => {
  const [mug, bowl, vase] = [await createProduct({ inShopSince: at(-20) }), await createProduct(), await createProduct()];
  const until = async ({ id }) => (await findMine(id)).wait?.until;
  assert.equal(await until(mug), day(11));
  for (const { id } of [mug, bowl]) await products.archive(maker, id);
  await products.update(maker, vase.id, { title: "Another name" });
  // Raised while it was away, so nobody ever paid $90.00.
  await products.update(maker, bowl.id, { priceCents: 9000 });
  for (const { id } of [mug, bowl, vase]) await wasAway(id, 40);
  for (const { id } of [mug, bowl, vase]) await comeBack(id);

  assert.deepEqual([await until(mug), await until(bowl), await until(vase)], [day(11), day(31), undefined]);
  assert.equal((await read(mug.id)).leftShopAt, null);
  // Raised and gone the same day is no better.
  await products.update(maker, vase.id, { priceCents: 9000 });
  await products.archive(maker, vase.id);
  await wasAway(vase.id, 40);
  await comeBack(vase.id);
  assert.equal(await until(vase), day(31));
});

test("a sale that is planned waits for the days that its product was out of the shop", async () => {
  const [moved, gone, running] = [await createProduct({ inShopSince: at(-20) }), await createProduct({ inShopSince: at(-20) }), await createProduct()];
  await sales.set(maker, moved.id, { priceCents: 1500, startsOn: day(11), endsOn: day(20) });
  await sales.set(maker, gone.id, { priceCents: 1500, startsOn: day(11), endsOn: day(12) });
  await sales.set(maker, running.id, { priceCents: 1500, endsOn: day(6) });
  for (const { id } of [moved, gone, running]) await products.archive(maker, id);
  await db.product.updateMany({ where: { id: { in: [moved.id, gone.id] } }, data: { leftShopAt: at(-5) } });
  for (const { id } of [moved, gone, running]) await comeBack(id);

  const planned = (await findMine(moved.id)).sale;
  assert.deepEqual([planned.startsOn, planned.endsOn, planned.isOn], [day(15), day(20), false]);
  assert.equal((await findMine(gone.id)).sale, null);
  assert.deepEqual(await seen(running), [1500, 2000, day(6)]);
});

test("something that came into the shop before we kept this counts from its last change", async () => {
  const { id } = await createProduct({ inShopSince: null });

  await assert.rejects(sales.set(maker, id, { priceCents: 1500, endsOn: day(6) }), { status: 409 });
  assert.equal((await findMine(id)).wait.until, day(31));
});

test("a price that was raised has to stay for 30 days before it can be the old price", async () => {
  const mug = await createProduct();
  const sell = () => sales.set(maker, mug.id, { priceCents: 1500, endsOn: day(6) });

  await products.update(maker, mug.id, { priceCents: 9000 });
  await assert.rejects(sell(), { status: 409, message: /^We haven’t seen it in the shop at this price for 30 days yet\./ });
  assert.equal((await findMine(mug.id)).wait.until, day(31));

  // A typing mistake that is put right again raises nothing. Nobody ever paid less than $19.00.
  await products.update(maker, mug.id, { priceCents: 1900 });
  assert.equal((await findMine(mug.id)).wait, null);
  await sell();
  assert.deepEqual(await seen(mug), [1500, 1900, day(6)]);
});

test("a raise from longer ago doesn't matter any more", async () => {
  const mug = await createProduct();
  await products.update(maker, mug.id, { priceCents: 2500 });
  await db.priceChange.updateMany({ where: { productId: mug.id }, data: { createdAt: at(-30.01) } });

  await sales.set(maker, mug.id, { priceCents: 1500, endsOn: day(6) });
  assert.deepEqual(await seen(mug), [1500, 2500, day(6)]);
});

test("one sale doesn't follow another, also when a sale in between never starts", async () => {
  const mug = await createProduct();
  const sell = (startsOn, last) => sales.set(maker, mug.id, { priceCents: 1500, startsOn, endsOn: last });

  await sell(day(0), day(6));
  await sales.end(maker, mug.id);
  await assert.rejects(sell(day(1), day(6)), { status: 409, message: /^Its last sale ended on / });
  await sell(day(31), day(40));
  // A sale that is planned can move, but not to an earlier day than any other.
  await assert.rejects(sell(day(2), day(6)), { status: 409 });
  await sales.end(maker, mug.id);
  assert.equal(await db.productSale.count({ where: { productId: mug.id } }), 1);
  await assert.rejects(sell(day(1), day(6)), { status: 409 });
  await assert.rejects(sales.end(maker, mug.id), { status: 409, message: "This sale has already ended." });
});

test("a seller can put a sale right while it goes on, but not make it last longer than 30 days", async () => {
  const mug = await createProduct();
  await sales.set(maker, mug.id, { priceCents: 150, endsOn: day(6) });
  await moveSale(mug, { startsAt: at(-3) });

  const { sale } = (await sales.set(maker, mug.id, { priceCents: 1500, startsOn: day(3), endsOn: day(10) })).find(({ id }) => id === mug.id);
  assert.deepEqual(sale, { priceCents: 1500, startsOn: day(-3), endsOn: day(10), isOn: true });
  await assert.rejects(sales.set(maker, mug.id, { priceCents: 1500, endsOn: day(27) }), { status: 400, message: "A sale can last 30 days at most." });
  await sales.set(maker, mug.id, { priceCents: 1500, endsOn: day(26) });
  assert.equal(await db.productSale.count({ where: { productId: mug.id } }), 1);
});

test("a sale needs a lower price and days that make sense", async () => {
  const { id } = await createProduct();
  const refuses = (change, message) => assert.rejects(sales.set(maker, id, { priceCents: 1500, endsOn: day(6), ...change }), { status: 400, message });

  await refuses({ priceCents: 2000 }, "The sale price has to be at least 1% lower than the usual price.");
  await refuses({ priceCents: 1981 }, "The sale price has to be at least 1% lower than the usual price.");
  await refuses({ endsOn: day(-1) }, "Choose a last day that is still to come.");
  await refuses({ startsOn: day(7) }, "The last day can’t be before the first.");
  await refuses({ endsOn: "2027-02-30" }, "Choose the last day.");
  await refuses({ startsOn: day(400), endsOn: day(401) }, "Choose a first day within a year from now.");
  assert.equal(await db.productSale.count({ where: { productId: id } }), 0);
  await sales.set(maker, id, { priceCents: 1980, startsOn: day(-9), endsOn: day(0) });
  assert.deepEqual(await seen({ id }), [1980, 2000, day(0)]);
});

test("the usual price stays during a sale, and everything else can change", async () => {
  const [planned, running] = [await createShoe(), await createShoe()];
  const variants = [{ optionValues: ["Small"], priceCents: 2000 }, { optionValues: ["Large"], priceCents: 2600 }];
  await sales.set(maker, planned.id, { priceCents: 1500, startsOn: day(1), endsOn: day(6) });
  await sales.set(maker, running.id, { priceCents: 1500, endsOn: day(6) });

  for (const { id } of [planned, running]) {
    const save = (sent) => products.update(maker, id, { optionNames: ["Size"], variants: sent });
    for (const sent of [[variants[0], { ...variants[1], priceCents: 9000 }], [variants[1]], [...variants, { optionValues: ["Tiny"], priceCents: 1000 }]]) {
      await assert.rejects(save(sent), { status: 409, message: /^This has a sale price until .+ End the sale before you change its usual price\.$/ });
    }

    // A new choice was typed wrong. Nobody sees an old price for it, so it can be put right.
    assert.equal((await save([...variants, { optionValues: ["Huge"], priceCents: 30000 }])).variants.length, 3);
    await comeBack(id);
    assert.equal((await save([...variants, { optionValues: ["Huge"], priceCents: 3000 }])).variants[2].priceCents, 3000);
    assert.equal((await save([{ ...variants[0], stockQuantity: 7 }, variants[1], { optionValues: ["Huge"], priceCents: 3000 }])).stockQuantity, 9);
    assert.equal(await db.priceChange.count({ where: { productId: id } }), 0);
    await products.archive(maker, id);
    assert.equal((await findMine(id)).isInShop, false);
    await sales.end(maker, id);
  }
});

test("the same amount comes off every choice, and one that is new or was raised has no old price", async () => {
  const shoe = await createShoe();
  const [small, large, wide] = [["Small", 2000], ["Large", 2600], ["Wide", 2700]].map(([size, priceCents]) => ({ optionValues: [size], priceCents }));
  await db.productVariant.createMany({ data: [["Wide", 600, -60], ["Huge", 1000, 0]].map(([size, priceDeltaCents, days], index) =>
    ({ productId: shoe.id, optionValues: [size], sortOrder: 2 + index, priceDeltaCents, stockQuantity: 1, pricedSince: at(days) })) });
  // From $26.00 to $27.00. That is no reason for the others to wait.
  await products.update(maker, shoe.id, { optionNames: ["Size"], variants: [small, large, wide, { optionValues: ["Huge"], priceCents: 3000 }] });
  await sales.set(maker, shoe.id, { priceCents: 1500, endsOn: day(6) });
  const { hasSeveralPrices, oldPriceCents, priceCents, variants } = await shop.getOneBySlug(shoe.slug);

  assert.deepEqual([hasSeveralPrices, priceCents, oldPriceCents], [true, 1500, 2000]);
  assert.deepEqual(variants.map((variant) => [variant.priceCents, variant.oldPriceCents]), [[1500, 2000], [2100, 2600], [2200, null], [2500, null]]);
  assert.equal((await findMine(shoe.id)).highestCents, 3000);
});

test("without its cheapest choice something costs more, so the sale waits", async () => {
  const [dearer, renamed] = [await createShoe(), await createShoe()];
  const large = { optionValues: ["Large"], priceCents: 2600 };
  const sell = (id) => sales.set(maker, id, { priceCents: 800, endsOn: day(6) });

  await products.update(maker, dearer.id, { optionNames: ["Size"], variants: [large] });
  await comeBack(dearer.id);
  await assert.rejects(sell(dearer.id), { status: 409, message: /^We haven’t seen it in the shop at this price/ });

  // Another name for the same choice at the same price changes nothing.
  await products.update(maker, renamed.id, { optionNames: ["Size"], variants: [{ optionValues: ["S"], priceCents: 2000 }, large] });
  await comeBack(renamed.id);
  await sell(renamed.id);
  assert.deepEqual((await shop.getOneBySlug(renamed.slug)).variants.map(({ oldPriceCents }) => oldPriceCents), [2000, 2600]);
});

test("a price that is saved while a sale is set doesn't slip through", async () => {
  for (let round = 0; round < 5; round += 1) {
    const mug = await createProduct();
    const [price, sale] = await Promise.allSettled([products.update(maker, mug.id, { priceCents: 9000 }), sales.set(maker, mug.id, { priceCents: 1500, endsOn: day(6) })]);

    assert.deepEqual([price.status, sale.status].sort(), ["fulfilled", "rejected"]);
    assert.deepEqual(await seen(mug), sale.status === "fulfilled" ? [1500, 2000, day(6)] : [9000, null, null]);
  }
});

test("lists sort and filter by what things cost now", async () => {
  const theirs = await createSeller();
  const [cheap, dear, reduced, middle] = [await createProduct({ priceCents: 1000 }, theirs), await createProduct({ priceCents: 5000 }, theirs), await createProduct({ priceCents: 9000 }, theirs), await createProduct({ priceCents: 3000 }, theirs)];
  await sales.set(theirs, reduced.id, { priceCents: 2000, endsOn: day(6) });
  const { slug: storeSlug } = await storeOf(theirs);
  const names = new Map([[cheap.id, "cheap"], [dear.id, "dear"], [reduced.id, "reduced"], [middle.id, "middle"]]);
  const find = async (query) => (await list({ storeSlug, ...query })).map(({ id }) => names.get(id));

  assert.deepEqual(await find({ sort: "price_asc" }), ["cheap", "reduced", "middle", "dear"]);
  assert.deepEqual(await find({ sort: "price_desc" }), ["dear", "middle", "reduced", "cheap"]);
  assert.deepEqual([await find({ sort: "price_asc", limit: 3 }), await find({ sort: "price_asc", limit: 3, page: 2 }), await find({ sort: "price_asc", limit: 3, page: 3 })], [["cheap", "reduced", "middle"], ["dear"], []]);
  assert.deepEqual(await find({ sort: "price_asc", minPriceCents: 1500, maxPriceCents: 3000 }), ["reduced", "middle"]);
  assert.deepEqual(await find({ sort: "price_asc", minPriceCents: 8000 }), []);
});

test("nobody changes another stall's sale", async () => {
  const mug = await createProduct();
  await sales.set(maker, mug.id, { priceCents: 1500, endsOn: day(6) });

  await assert.rejects(sales.set(neighbour, mug.id, { priceCents: 100, endsOn: day(6) }), { status: 404 });
  await assert.rejects(sales.end(neighbour, mug.id), { status: 404 });
  assert.equal((await sales.getAll(neighbour)).some(({ id }) => id === mug.id), false);
  assert.deepEqual(await seen(mug), [1500, 2000, day(6)]);
});

test("two sales that are set at the same moment become one", async () => {
  const mug = await createProduct();

  await Promise.all([1500, 1600, 1700].map((priceCents) => sales.set(maker, mug.id, { priceCents, endsOn: day(6) })));
  assert.equal(await db.productSale.count({ where: { productId: mug.id } }), 1);
  assert.equal(await db.auditLog.count({ where: { entityId: mug.id, action: "SALE_PRICE_SET" } }), 3);
});

const read = (id) => db.product.findUniqueOrThrow({ where: { id } });
const findMine = async (id) => (await sales.getAll(maker)).find((product) => product.id === id);
const storeOf = (userId) => db.store.findFirstOrThrow({ where: { sellerProfile: { userId } } });
const list = async (query) => (await shop.getAll({ categoryId: category.id, sort: "newest", page: 1, limit: 60, ...query })).items;

/** As if everything until now happened so many days ago. */
async function wasAway(id, days) {
  const past = (date) => new Date(date - days * DAY_MS);
  const { inShopSince, leftShopAt, priceChanges } = await db.product.findUniqueOrThrow({ where: { id }, include: { priceChanges: true } });

  await db.product.update({ where: { id }, data: { inShopSince: past(inShopSince), leftShopAt: past(leftShopAt) } });
  await Promise.all(priceChanges.map((change) => db.priceChange.update({ where: { id: change.id }, data: { createdAt: past(change.createdAt) } })));
}

const moveSale = ({ id }, data) => db.productSale.updateMany({ where: { productId: id }, data });

/** An administrator puts it in the shop again, also when it only waited for a check. */
async function comeBack(id) {
  const { status } = await db.product.update({ where: { id }, data: { status: (await read(id)).status === "APPROVED" ? "APPROVED" : "PENDING_REVIEW" } });

  return status === "APPROVED" ? undefined : admin.approve(id, maker);
}

/** What a shopper sees: the price, the old one and the last day of the sale. */
async function seen({ id }) {
  const [{ oldPriceCents, priceCents, saleEndsOn }] = await shop.getManyById([id]);

  return [priceCents, oldPriceCents, saleEndsOn];
}

async function createSeller() {
  const user = await db.user.create({ data: { email: `${randomUUID()}@example.invalid`, fullName: "Selam Seller", passwordHash: "not-used", role: "SELLER",
    sellerProfile: { create: { status: "APPROVED", store: { create: { name: "Stall", slug: randomUUID(), description: "Fixture", status: "APPROVED" } } } } } });

  return user.id;
}

async function createProduct(data = {}, userId = maker) {
  const { id: storeId } = await storeOf(userId);

  return db.product.create({ data: { storeId, categoryId: category.id, title: "Fixture mug", slug: randomUUID(), description: "Thrown by hand, and fired twice in a small kiln.",
    priceCents: 2000, stockQuantity: 5, status: "APPROVED", inShopSince: at(-60), ...data } });
}

const createShoe = () => createProduct({ optionNames: ["Size"], variants: { create: [["Small", 0], ["Large", 600]].map(([size, priceDeltaCents], sortOrder) =>
  ({ optionValues: [size], sortOrder, priceDeltaCents, stockQuantity: 2, pricedSince: at(-60) })) } });
