// Sale prices: they start and end by the clock, and the old price next to one is what shoppers really paid.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { AdminProductsService } = require("../apps/api/dist/modules/admin-products/admin-products.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ProductsService } = require("../apps/api/dist/modules/products/products.service");
const { SalePricesService } = require("../apps/api/dist/modules/sale-prices/sale-prices.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const sales = new SalePricesService(prisma);
const shop = new ProductsService(prisma);
const admin = new AdminProductsService(prisma, new AuditLogsService(prisma, { log() {} }));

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

  await moveSale(mug, { startsAt: at(1) });
  assert.deepEqual(await seen(mug), [2000, null, null]);
  await moveSale(mug, { startsAt: at(-2), endsAt: at(-1) });
  assert.deepEqual(await seen(mug), [2000, null, null]);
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

test("something that came into the shop before we kept this counts from its last change", async () => {
  const { id } = await createProduct({ inShopSince: null });

  await assert.rejects(sales.set(maker, id, { priceCents: 1500, endsOn: day(6) }), { status: 409 });
  assert.equal((await findMine(id)).wait.until, day(31));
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
const moveSale = ({ id }, data) => db.productSale.updateMany({ where: { productId: id }, data });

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
