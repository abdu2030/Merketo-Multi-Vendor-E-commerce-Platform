// A seller moves everything in one parcel together, and the buyer hears about it once.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { SellerOrdersService } = require("../apps/api/dist/modules/seller-orders/seller-orders.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
/** Like the real queue, it drops an id that it has already seen. */
const emails = new Map();
const orders = new SellerOrdersService(prisma, { enqueue: async (id, email) => void (emails.has(id) || emails.set(id, email)) });
const DHL = { courier: "dhl", trackingNumber: " JD 1 " };

let categoryId;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Parcels fixture", slug: randomUUID() } })).id;
});
beforeEach(() => emails.clear());
after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("everything in a parcel moves together, and the buyer gets one email", async () => {
  const stall = await createStall();
  const { id, items: [mug, bowl], orderNumber } = await order(stall, [{ productTitle: "Mug", optionLabel: "Colour: Blue", quantity: 2 }, { productTitle: "Bowl" }]);

  const { items } = await orders.updateParcel(stall.userId, id, { itemIds: [mug.id, bowl.id], status: "SHIPPED", ...DHL });

  assert.deepEqual(items.map(({ courier, sellerFulfillmentStatus, trackingNumber }) => [sellerFulfillmentStatus, courier, trackingNumber]), Array(2).fill(["SHIPPED", "DHL", "JD 1"]));
  const saved = await read(id);
  assert.equal(saved.status, "SHIPPED");
  assert.ok(saved.items.every(({ sentAt }) => sentAt instanceof Date));
  const [email, ...others] = sent();
  assert.equal(others.length, 0);
  assert.match(email.trackingPage, /tracking-id=JD1&/);
  assert.deepEqual([email.to, email.linkKey, email.orderNumber, email.storeName, email.status, email.isCorrection], ["bethel@example.invalid", saved.linkKey, orderNumber, "Parcel Pots", "SHIPPED", false]);
  assert.deepEqual([...email.items].sort(), ["1 × Bowl", "2 × Mug (Colour: Blue)"]);
  // The seller sees who it is for, but not the key to the order.
  assert.ok(!JSON.stringify(items).includes(saved.linkKey));
  const log = await db.auditLog.findMany({ where: { entity: "OrderItem", entityId: { in: [mug.id, bowl.id] } } });
  assert.deepEqual(log.map(({ actorUserId, metadata }) => [actorUserId, metadata.status]), Array(2).fill([stall.userId, { from: "PAID", to: "SHIPPED" }]));
});

test("the rest of an order can follow in another parcel", async () => {
  const stall = await createStall();
  const { id, items: [mug, bowl] } = await order(stall, [{ productTitle: "Mug" }, { productTitle: "Bowl" }]);

  await orders.updateParcel(stall.userId, id, { itemIds: [mug.id], status: "SHIPPED", ...DHL });
  assert.deepEqual((await read(id)).items.map(({ sellerFulfillmentStatus, trackingNumber }) => [sellerFulfillmentStatus, trackingNumber]), [["SHIPPED", "JD 1"], ["PAID", null]]);
  await orders.updateParcel(stall.userId, id, { itemIds: [bowl.id], status: "SHIPPED", courier: "Zemen Express", trackingNumber: "Z-9" });

  assert.deepEqual(sent().map(({ courier, isCorrection, items, trackingPage }) => [items, courier, isCorrection, Boolean(trackingPage)]), [[["1 × Mug"], "DHL", false, true], [["1 × Bowl"], "Zemen Express", false, false]]);
});

test("a number that is put right gets its own email, and saving without a change gets none", async () => {
  const stall = await createStall();
  const { id, items } = await order(stall, [{}, {}]);
  const itemIds = items.map((item) => item.id);
  const save = (status, how = {}) => orders.updateParcel(stall.userId, id, { itemIds, status, ...how });

  await save("SHIPPED", DHL);
  await save("SHIPPED", { courier: "DHL", trackingNumber: "JD 1" });
  await save("SHIPPED", { courier: "DHL", trackingNumber: "JD 2" });
  assert.deepEqual(sent().map(({ isCorrection, trackingNumber }) => [trackingNumber, isCorrection]), [["JD 1", false], ["JD 2", true]]);

  await save("DELIVERED", { courier: "DHL", trackingNumber: "JD 2" });
  assert.deepEqual(sent().slice(2).map(({ isCorrection, status }) => [status, isCorrection]), [["DELIVERED", false]]);
  // Once it has arrived, nobody waits for the number.
  await save("DELIVERED", { courier: "DHL", trackingNumber: "JD 3" });
  // And nobody has to hear that it is back at the stall after a mistake.
  await save("PROCESSING", { courier: "DHL", trackingNumber: "JD 3" });
  assert.equal(sent().length, 3);
  assert.ok((await read(id)).items.every(({ courier, deliveredAt, sentAt, trackingNumber }) => !courier && !deliveredAt && !sentAt && !trackingNumber));
});

test("two people who send the same parcel at once make one email", async () => {
  const stall = await createStall();
  const { id, items } = await order(stall, [{}, {}]);
  const itemIds = items.map((item) => item.id);

  await Promise.all([1, 2, 3].map(() => orders.updateParcel(stall.userId, id, { itemIds, status: "SHIPPED", ...DHL })));

  assert.equal(sent().length, 1);
  assert.equal(await db.auditLog.count({ where: { entityId: { in: itemIds } } }), 2);
});

test("when something in the parcel was just cancelled, nothing is sent", async () => {
  const stall = await createStall();
  const { id, items: [mug, bowl] } = await order(stall, [{ productTitle: "Mug" }, { productTitle: "Bowl", optionLabel: "Size: 42" }]);
  await db.orderItem.update({ where: { id: bowl.id }, data: { sellerFulfillmentStatus: "CANCELLED" } });

  await assert.rejects(orders.updateParcel(stall.userId, id, { itemIds: [mug.id, bowl.id], status: "SHIPPED", ...DHL }), { status: 409, message: /“Bowl \(Size: 42\)” was cancelled/ });

  assert.deepEqual((await read(id)).items.map(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus), ["PAID", "CANCELLED"]);
  assert.equal(sent().length, 0);
});

test("a stall only moves its own things, one order at a time", async () => {
  const [stall, other] = [await createStall(), await createStall()];
  const shared = await order(stall, [{ productTitle: "Mine" }, { productTitle: "Theirs", storeId: other.storeId }]);
  const later = await order(stall, [{}]);
  const [mine, theirs] = shared.items;

  for (const [userId, orderId, itemIds] of [
    [stall.userId, shared.id, [mine.id, theirs.id]],
    [stall.userId, shared.id, [mine.id, later.items[0].id]],
    [stall.userId, later.id, [mine.id]],
    [other.userId, shared.id, [mine.id]]
  ]) {
    await assert.rejects(orders.updateParcel(userId, orderId, { itemIds, status: "SHIPPED", ...DHL }), { status: 404 });
  }

  for (const [status, how] of [["SHIPPED", { courier: "DHL", trackingNumber: "  " }], ["SHIPPED", { trackingNumber: "JD 1" }], ["CANCELLED", DHL], ["REFUNDED", DHL]]) {
    await assert.rejects(orders.updateParcel(stall.userId, shared.id, { itemIds: [mine.id], status, ...how }), { status: 400 });
  }

  assert.ok([...(await read(shared.id)).items, ...(await read(later.id)).items].every(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus === "PAID"));
  assert.equal(sent().length, 0);
});

const sent = () => [...emails.values()];
const read = (id) => db.order.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { createdAt: "asc" } } } });

async function createStall() {
  const { id: userId } = await db.user.create({ data: { email: `${randomUUID()}@example.invalid`, fullName: "Selam Seller", passwordHash: "not-used", role: "SELLER" } });
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { userId, status: "APPROVED" } });
  const { id: storeId } = await db.store.create({ data: { sellerProfileId, name: "Parcel Pots", slug: randomUUID(), description: "Fixture stall for tests.", status: "APPROVED" } });
  const { id: productId } = await db.product.create({ data: { storeId, categoryId, title: "Thing", slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 9, status: "APPROVED" } });

  return { productId, storeId, userId };
}

/** Each thing is from this stall, unless it names another one. They keep the order that they are given in. */
const order = ({ productId, storeId }, things) =>
  db.order.create({
    data: {
      orderNumber: `PARCEL ${randomUUID()}`, status: "PAID", linkKey: randomUUID(), contactName: "Bethel Buyer", contactEmail: "bethel@example.invalid",
      subtotalCents: 1000, totalCents: 1000, shippingAddress: { line1: "12 Demo Street", city: "Adama", country: "ET" },
      items: { create: things.map((thing, index) => ({ productId, storeId, productTitle: "Thing", quantity: 1, unitPriceCents: 1000, totalCents: 1000, createdAt: new Date(Date.now() + index), ...thing })) }
    },
    include: { items: { orderBy: { createdAt: "asc" } } }
  });
