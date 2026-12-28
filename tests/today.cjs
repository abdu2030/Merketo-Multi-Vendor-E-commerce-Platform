// What a seller sees first: which orders have to leave, what was sold on their own days, and what is almost sold out.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { PayoutsService } = require("../apps/api/dist/modules/payouts/payouts.service");
const { SellerDashboardService } = require("../apps/api/dist/modules/seller-dashboard/seller-dashboard.service");
const { SellerTodayService } = require("../apps/api/dist/modules/seller-dashboard/seller-today.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const today = new SellerTodayService(prisma, new PayoutsService(prisma));
const dashboard = new SellerDashboardService(prisma);
const NOW = new Date("2026-12-25T21:30:00Z");

let categoryId;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Today fixture", slug: randomUUID() } })).id;
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("the order that has to leave first is on top, with only what this stall still has to send", async () => {
  const [other, stall] = [await createStall(), await createStall()];
  // Another stall has to send its part sooner.
  const { id: orderId } = await order(stall, { orderNumber: "later", sendBy: null, placedAt: "2026-12-20T10:00:00Z", things: [{ sellerFulfillmentStatus: "PROCESSING" }, {}] });
  for (const [{ storeId }, day] of [[other, "2026-12-21"], [stall, "2026-12-29"]]) {
    await db.orderDelivery.create({ data: { orderId, storeId, priceCents: 0, sendBy: new Date(day), arrivesFrom: new Date(day), arrivesTo: new Date(day) } });
  }
  await order(stall, {
    orderNumber: "first", sendBy: "2026-12-24", placedAt: "2026-12-22T10:00:00Z", things: [
      { productTitle: "Mug", optionLabel: "Colour: Blue", productImage: "https://photos.example/mug.jpg", quantity: 2, sellerFulfillmentStatus: "PROCESSING" },
      { productTitle: "Bowl", sellerFulfillmentStatus: "PROCESSING" },
      { productTitle: "Sent vase", sellerFulfillmentStatus: "SHIPPED" },
      { productTitle: "Cancelled jug", sellerFulfillmentStatus: "CANCELLED" },
      { ...other, productTitle: "Rug from next door" }
    ]
  });
  // From before the stall promised a day, and without an address.
  await order(stall, { orderNumber: "old", sendBy: null, placedAt: "2026-12-26T10:00:00Z", shippingAddress: {} });
  await order(stall, { orderNumber: "done", sendBy: "2026-12-01", things: [{ sellerFulfillmentStatus: "DELIVERED" }] });
  await order(other, { orderNumber: "theirs", sendBy: "2026-12-01" });

  const { count, orders } = (await see(stall)).toSend;

  assert.equal(count, 3);
  assert.deepEqual(orders.map(({ city, isBeingPacked, orderNumber, sendBy }) => [orderNumber.split(" ")[0], sendBy, city, isBeingPacked]), [
    ["first", "2026-12-24", "Adama", true],
    ["old", null, null, false],
    ["later", "2026-12-29", "Adama", false]
  ]);
  assert.deepEqual(orders[0].items.map(({ id: _id, ...item }) => item), [
    { productTitle: "Mug", optionLabel: "Colour: Blue", productImage: "https://photos.example/mug.jpg", quantity: 2 },
    { productTitle: "Bowl", optionLabel: null, productImage: null, quantity: 1 }
  ]);
  // Where someone lives, their name and their email address aren't needed here.
  assert.deepEqual(Object.keys(orders[0]).sort(), ["city", "id", "isBeingPacked", "items", "orderNumber", "placedAt", "sendBy"]);
});

test("a stall with very many orders gets the most urgent ones, and hears how many there are", async () => {
  const stall = await createStall();
  await Promise.all(Array.from({ length: 53 }, (_, index) => order(stall, { orderNumber: String(index), sendBy: `2027-01-${String(1 + (index % 28)).padStart(2, "0")}` })));

  const { count, orders } = (await see(stall)).toSend;

  assert.deepEqual([count, orders.length, orders[0].sendBy, orders.at(-1).sendBy], [53, 50, "2027-01-01", "2027-01-25"]);
  assert.deepEqual((await dashboard.getDashboard(stall.userId)).waiting, { messages: 0, orders: 53, returns: 0 });
});

test("sales are added up for the seller's own days", async () => {
  const stall = await createStall();
  // In Addis Ababa it is half past midnight on the 26th already, and in Los Angeles it is still the 25th.
  await order(stall, { placedAt: "2026-12-25T21:15:00Z", things: [{ totalCents: 1000 }] });
  await order(stall, { placedAt: "2026-12-25T20:45:00Z", things: [{ totalCents: 200 }, { totalCents: 30 }] });
  await order(stall, { placedAt: "2026-12-12T21:15:00Z", things: [{ totalCents: 4 }] });
  await order(stall, { placedAt: "2026-12-12T07:30:00Z", things: [{ totalCents: 5 }] });

  const inAddis = (await see(stall, "Africa/Addis_Ababa")).sales;
  assert.deepEqual([inAddis.cents, inAddis.orders, inAddis.days.length], [1234, 3, 14]);
  assert.deepEqual([inAddis.days[0], inAddis.days[12], inAddis.days[13]], [{ day: "2026-12-13", cents: 4 }, { day: "2026-12-25", cents: 230 }, { day: "2026-12-26", cents: 1000 }]);

  const inLosAngeles = (await see(stall, "America/Los_Angeles")).sales;
  assert.deepEqual([inLosAngeles.cents, inLosAngeles.orders], [1234, 3]);
  assert.deepEqual([inLosAngeles.days[0], inLosAngeles.days[13]], [{ day: "2026-12-12", cents: 4 }, { day: "2026-12-25", cents: 1230 }]);

  // Without a time zone, or with one that this server doesn't know, the days are those of London.
  for (const timeZone of [undefined, "Mars/Olympus_Mons"]) {
    assert.deepEqual((await see(stall, timeZone)).sales.days.at(-1), { day: "2026-12-25", cents: 1230 });
  }
});

test("sales leave out delivery, tax, what went back and what other stalls sold", async () => {
  const [stall, other] = [await createStall(), await createStall()];
  // Two things of $50 with 10% off and 15% tax. Half of the first one went back.
  const { id: orderId, items } = await order(stall, {
    things: [{ totalCents: 5000, paidCents: 5175, soldCents: 4500 }, { totalCents: 5000, paidCents: 5175, soldCents: 4500 }, { ...other, totalCents: 9900, paidCents: 11385, soldCents: 9900 }],
    discountCents: 1000, discountCode: "TEN", discountStoreId: stall.storeId, taxBasisPoints: 1500, deliveryCents: 700
  });
  await db.refund.create({ data: { orderId, storeId: stall.storeId, decidedBy: "SELLER", amountCents: 2588, lines: { create: { orderItemId: items[0].id, amountCents: 2588 } } } });
  await order(stall, { things: [{ totalCents: 300, sellerFulfillmentStatus: "CANCELLED" }] });

  const { cents, currency, orders } = (await see(stall)).sales;
  assert.deepEqual([cents, orders, currency], [2250 + 4500, 1, "USD"]);
  assert.equal((await see(other)).sales.cents, 9900);
});

test("a sold-out size doesn't hide behind the others, and the lowest is on top", async () => {
  const stall = await createStall();
  const variants = (...left) => ({ optionNames: ["Colour", "Size"], stockQuantity: left.reduce((sum, count) => sum + count, 0), variants: { create: left.map((stockQuantity, index) => ({ optionValues: ["Blue", String(41 + index)], sortOrder: index, stockQuantity })) } });
  await product(stall, { title: "Two left", stockQuantity: 2, images: { create: [{ url: "https://photos.example/second.jpg", sortOrder: 1 }, { url: "https://photos.example/first.jpg", sortOrder: 0 }] } });
  await product(stall, { title: "Shoe", ...variants(30, 5, 0, 1, 6) });
  await product(stall, { title: "Plenty", stockQuantity: 6 });
  await product(stall, { title: "Plenty of each", ...variants(6, 7) });
  await product(stall, { title: "Draft", stockQuantity: 0, status: "DRAFT" });
  await product(stall, { title: "Put away", stockQuantity: 0, status: "ARCHIVED" });
  await product(await createStall(), { title: "Someone else's", stockQuantity: 0 });

  const { count, onSale, products } = (await see(stall)).runningLow;

  assert.deepEqual([count, onSale], [2, 4]);
  assert.deepEqual(products.map(({ id: _id, ...one }) => one), [
    { title: "Shoe", image: null, stockQuantity: 42, options: [{ name: "Blue, 43", stockQuantity: 0 }, { name: "Blue, 44", stockQuantity: 1 }, { name: "Blue, 42", stockQuantity: 5 }] },
    { title: "Two left", image: "https://photos.example/first.jpg", stockQuantity: 2, options: [] }
  ]);
});

test("the rating is the one that shoppers see", async () => {
  const stall = await createStall();
  assert.deepEqual((await see(stall)).rating, { average: 0, reviews: 0 });

  const { id: productId } = await product(stall);
  await Promise.all([[5, "APPROVED"], [4, "APPROVED"], [4, "APPROVED"], [1, "REJECTED"]].map(async ([rating, status]) => {
    const { id: buyerId } = await createUser();
    await db.review.create({ data: { productId, buyerId, rating, comment: "Fixture", status } });
  }));

  assert.deepEqual((await see(stall)).rating, { average: 4.33, reviews: 3 });
});

test("the menu counts orders, and the returns that wait for the seller", async () => {
  const [stall, other] = [await createStall(), await createStall()];
  const { id: orderId } = await order(stall, { things: [{}, {}, other] });
  await order(stall, { things: [{ sellerFulfillmentStatus: "SHIPPED" }] });
  await db.orderReturn.createMany({ data: ["ASKED", "ACCEPTED", "SENT", "REFUNDED", "REFUSED", "WITHDRAWN"].map((status) => ({ orderId, storeId: stall.storeId, reason: "FAULTY", status })) });

  assert.deepEqual((await dashboard.getDashboard(stall.userId)).waiting, { messages: 0, orders: 1, returns: 2 });
  assert.deepEqual((await dashboard.getDashboard(other.userId)).waiting, { messages: 0, orders: 1, returns: 0 });
});

test("a stall that isn't open yet, or was closed, has no such page", async () => {
  for (const stall of [await createStall({ status: "PENDING" }), await createStall({ status: "SUSPENDED" })]) {
    await assert.rejects(see(stall), { status: 403 });
  }

  await assert.rejects(today.getToday((await createUser()).id), { status: 403 });
});

const see = ({ userId }, timeZone) => today.getToday(userId, timeZone, NOW);
const createUser = () => db.user.create({ data: { email: `${randomUUID()}@example.invalid`, fullName: "Selam Seller", passwordHash: "not-used" } });

async function createStall({ status = "APPROVED" } = {}) {
  const { id: userId } = await createUser();
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { userId, status: "APPROVED" } });
  const { id: storeId } = await db.store.create({ data: { sellerProfileId, name: "Today Pots", slug: randomUUID(), description: "Fixture stall for tests.", status } });

  return { storeId, userId };
}

const product = ({ storeId }, changes = {}) =>
  db.product.create({ data: { storeId, categoryId, title: "Thing", slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 9, status: "APPROVED", ...changes } });

/** Each thing is from this stall, unless it names another one. They keep the order that they are given in. */
async function order(stall, { deliveryCents = 0, orderNumber = "any", sendBy = "2026-12-28", things = [{}], ...changes } = {}) {
  const { id: productId } = await product(stall, { stockQuantity: 99 });
  const totalCents = things.reduce((total, thing) => total + (thing.totalCents ?? 1000), deliveryCents);

  return db.order.create({
    data: {
      orderNumber: `${orderNumber} ${randomUUID()}`, status: "PAID", linkKey: randomUUID(), contactName: "Bethel Buyer", contactEmail: "bethel@example.invalid", placedAt: "2026-12-24T10:00:00Z",
      subtotalCents: totalCents - deliveryCents, totalCents, shippingAddress: { line1: "12 Demo Street", city: "Adama" },
      ...changes,
      items: {
        create: things.map(({ storeId = stall.storeId, totalCents: cents = 1000, userId: _userId, ...thing }, index) => ({
          productId, storeId, productTitle: "Thing", quantity: 1, unitPriceCents: cents, totalCents: cents, createdAt: new Date(NOW.getTime() + index), ...thing
        }))
      },
      ...(sendBy ? { deliveries: { create: { storeId: stall.storeId, priceCents: deliveryCents, sendBy: new Date(sendBy), arrivesFrom: new Date(sendBy), arrivesTo: new Date(sendBy) } } } : {})
    },
    include: { items: { orderBy: { createdAt: "asc" } } }
  });
}
