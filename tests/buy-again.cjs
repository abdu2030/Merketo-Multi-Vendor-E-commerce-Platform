// Buying an order again: only the buyer's own, only what is for sale, and never more than there is.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { hashCartKey } = require("../apps/api/dist/modules/cart/cart-owner");
const { CartService } = require("../apps/api/dist/modules/cart/cart.service");
const { OrdersService } = require("../apps/api/dist/modules/orders/orders.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const forgotten = [];
const cart = new CartService(prisma, { invalidate: async (userId) => void forgotten.push(userId) });
const orders = new OrdersService(prisma);

let categoryId;
let storeId;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Again fixture", slug: randomUUID() } })).id;
  storeId = await createStall();
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("everything comes back in the kind and number it was bought in, at today's price", async () => {
  const [mug, shoe] = [await createProduct({ title: "Mug" }), await createShoe()];
  const buyer = await createBuyer();
  const { id } = await createOrder({ buyerId: buyer.id }, [{ ...mug, quantity: 2 }, { ...shoe, variantId: shoe.blue, optionLabel: "Colour: Blue", quantity: 1 }]);
  await db.product.update({ where: { id: mug.id }, data: { priceCents: 1900 } });

  const { items, missing, totals } = await cart.buyAgain({ userId: buyer.id }, { orderId: id });

  assert.deepEqual(items.map(({ optionLabel, product, quantity }) => [product.title, optionLabel, quantity]).sort(), [["Mug", null, 2], ["Shoe", "Colour: Blue", 1]]);
  assert.deepEqual([missing, totals.subtotalCents], [[], 2 * 1900 + 1000]);
  assert.deepEqual(forgotten.splice(0), [buyer.id]);
});

test("doing it twice changes nothing, and what was in the cart already stays", async () => {
  const [mug, bowl, vase] = [await createProduct({ title: "Mug" }), await createProduct({ title: "Bowl" }), await createProduct({ title: "Vase" })];
  const buyer = await createBuyer();
  const { id } = await createOrder({ buyerId: buyer.id }, [{ ...mug, quantity: 2 }, { ...bowl, quantity: 1 }]);
  await db.cart.create({ data: { userId: buyer.id, items: { create: [{ productId: mug.id, quantity: 1 }, { productId: bowl.id, quantity: 4 }, { productId: vase.id, quantity: 1 }] } } });

  for (const _time of [1, 2]) {
    await cart.buyAgain({ userId: buyer.id }, { orderId: id });
    assert.deepEqual(await inCartOf(buyer), { Mug: 2, Bowl: 4, Vase: 1 });
  }

  await Promise.all([1, 2, 3, 4].map(() => cart.buyAgain({ userId: buyer.id }, { orderId: id })));
  assert.equal(await db.cartItem.count({ where: { cart: { userId: buyer.id } } }), 3);
  assert.deepEqual(await inCartOf(buyer), { Mug: 2, Bowl: 4, Vase: 1 });
});

test("pressing it at the same moment on an empty cart makes one line of each thing", async () => {
  for (let round = 0; round < 5; round += 1) {
    const mug = await createProduct({ title: "Mug" });
    const buyer = await createBuyer();
    const { id } = await createOrder({ buyerId: buyer.id }, [{ ...mug, quantity: 3 }]);
    await db.cart.create({ data: { userId: buyer.id } });

    await Promise.all([1, 2, 3, 4].map(() => cart.buyAgain({ userId: buyer.id }, { orderId: id })));
    assert.deepEqual((await db.cartItem.findMany({ where: { cart: { userId: buyer.id } } })).map(({ quantity }) => quantity), [3]);
  }
});

test("what can't be bought stays out, with the reason", async () => {
  const [shoe, plate] = [await createShoe(), await createProduct({ title: "Plate" })];
  const [archived, few, soldOut] = [await createProduct({ status: "ARCHIVED" }), await createProduct({ stockQuantity: 2 }), await createProduct({ stockQuantity: 0 })];
  const closedStall = await createProduct({ storeId: await createStall("SUSPENDED") });
  const pausedStall = await createProduct({ storeId: await createStall() });
  await db.store.update({ where: { id: pausedStall.storeId }, data: { pausedAt: new Date() } });
  const hidden = await createProduct({ categoryId: (await db.category.create({ data: { name: "Hidden", slug: randomUUID(), isActive: false } })).id });
  const buyer = await createBuyer();
  const bought = [
    { ...archived, quantity: 1 },
    { ...few, quantity: 5 },
    { ...soldOut, quantity: 1 },
    { ...closedStall, quantity: 1 },
    { ...pausedStall, quantity: 1 },
    { ...hidden, quantity: 1 },
    // The seller took this colour away, so another one mustn't take its place.
    { ...shoe, variantId: null, optionLabel: "Colour: Green", quantity: 1 },
    // It had no options when it was bought.
    { ...shoe, variantId: null, optionLabel: null, quantity: 1 },
    // This one had options, and now it doesn't.
    { ...plate, variantId: null, optionLabel: "Size: Large", quantity: 1 }
  ];
  const { id, items } = await createOrder({ buyerId: buyer.id }, bought);

  const answer = await cart.buyAgain({ userId: buyer.id }, { orderId: id });

  assert.deepEqual(answer.items.map(({ product, quantity }) => [product.id, quantity]), [[few.id, 2]]);
  const reasons = new Map(answer.missing.map(({ available, itemId, reason }) => [itemId, [reason, available]]));
  assert.deepEqual(items.map((item) => reasons.get(item.id)), [
    ["GONE", 0], ["FEWER", 2], ["SOLD_OUT", 0], ["GONE", 0], ["PAUSED", 0], ["GONE", 0], ["GONE", 0], ["CHOICE", 0], ["GONE", 0]
  ]);
});

test("the same thing twice in an old order becomes one line, and never more than there is", async () => {
  const mug = await createProduct({ stockQuantity: 4 });
  const buyer = await createBuyer();
  const { id, items } = await createOrder({ buyerId: buyer.id }, [{ ...mug, quantity: 3 }, { ...mug, quantity: 3 }]);

  const { items: lines, missing } = await cart.buyAgain({ userId: buyer.id }, { orderId: id });
  assert.deepEqual([lines.map(({ quantity }) => quantity), missing], [[4], [{ itemId: items[1].id, reason: "FEWER", available: 1 }]]);
});

test("what someone holds in their own unfinished payment is still theirs to buy", async () => {
  const mug = await createProduct({ stockQuantity: 0 });
  const buyer = await createBuyer();
  const { id } = await createOrder({ buyerId: buyer.id }, [{ ...mug, quantity: 1 }]);
  const { id: cartId } = await db.cart.create({ data: { userId: buyer.id } });
  const payment = await db.payment.create({
    data: { buyerId: buyer.id, cartId, provider: "stripe", providerRef: randomUUID(), amountCents: 1000, currency: "USD", holdStatus: "HELD", checkoutSnapshot: { cartId, items: [{ productId: mug.id, variantId: null, quantity: 1 }] } }
  });

  assert.deepEqual((await cart.buyAgain({ userId: buyer.id }, { orderId: id })).missing, []);
  await db.payment.delete({ where: { id: payment.id } });
});

test("nobody gets at someone else's order, and asking for none finds none", async () => {
  const mug = await createProduct();
  const [buyer, other] = [await createBuyer(), await createBuyer()];
  const { id } = await createOrder({ buyerId: buyer.id }, [{ ...mug, quantity: 1 }]);

  for (const [owner, asked] of [
    [{ userId: other.id }, { orderId: id }],
    [{ visitorKey: null }, { orderId: id }],
    [{ userId: other.id }, {}],
    [{ visitorKey: null }, {}],
    [{ visitorKey: null }, { linkKey: "" }],
    [{ visitorKey: null }, { linkKey: id }]
  ]) {
    await assert.rejects(cart.buyAgain(owner, asked), { message: "Order was not found." });
  }
});

test("someone without an account gets a cart and its key, but only when there is something to put in it", async () => {
  const [mug, soldOut] = [await createProduct({ title: "Mug" }), await createProduct({ stockQuantity: 0 })];
  const visitor = { contactName: "Vera", contactEmail: `vera-${randomUUID()}@example.invalid` };
  const [first, second] = [await createOrder(visitor, [{ ...mug, quantity: 1 }]), await createOrder(visitor, [{ ...soldOut, quantity: 1 }])];
  const carts = await db.cart.count();

  const nothing = await cart.buyAgain({ visitorKey: null }, { linkKey: second.linkKey });
  assert.deepEqual([nothing.id, nothing.visitorKey, nothing.missing[0].reason, await db.cart.count()], [null, undefined, "SOLD_OUT", carts]);

  const { id, visitorKey } = await cart.buyAgain({ visitorKey: null }, { linkKey: first.linkKey });
  assert.equal((await db.cart.findUnique({ where: { id } })).visitorKeyHash, hashCartKey(visitorKey));

  const again = await cart.buyAgain({ visitorKey }, { linkKey: first.linkKey });
  assert.deepEqual([again.id, again.visitorKey, again.items.map(({ quantity }) => quantity)], [id, undefined, [1]]);
});

test("the receipt has the name of whoever bought it", async () => {
  const mug = await createProduct();
  const buyer = await createBuyer();
  const { id } = await createOrder({ buyerId: buyer.id }, [{ ...mug, quantity: 1 }]);
  const { linkKey } = await createOrder({ contactName: "Vera Visitor", contactEmail: "vera@example.invalid" }, [{ ...mug, quantity: 1 }]);

  assert.equal((await orders.getBuyerOrder(buyer.id, id)).buyerName, "Bethel Buyer");
  assert.equal((await orders.getVisitorOrder(linkKey)).buyerName, "Vera Visitor");

  // An order keeps the name it was placed under, also when the account changes it later.
  await db.order.update({ where: { id }, data: { contactName: "Bethel Before" } });
  assert.equal((await orders.getBuyerOrder(buyer.id, id)).buyerName, "Bethel Before");
});

const createBuyer = () => db.user.create({ data: { email: `again-${randomUUID()}@example.invalid`, fullName: "Bethel Buyer", passwordHash: "unused" } });

async function createStall(status = "APPROVED") {
  const { id: userId } = await createBuyer();
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { userId, status: "APPROVED" } });

  return (await db.store.create({ data: { sellerProfileId, name: "Again Pots", slug: randomUUID(), description: "Fixture stall for tests.", status } })).id;
}

const createProduct = (changes = {}) =>
  db.product.create({ data: { storeId, categoryId, title: "Thing", slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 9, status: "APPROVED", ...changes } });

async function createShoe() {
  const shoe = await createProduct({ title: "Shoe", optionNames: ["Colour"], variants: { create: [{ optionValues: ["Blue"], stockQuantity: 3 }, { optionValues: ["Red"], stockQuantity: 3, sortOrder: 1 }] } });
  const blue = await db.productVariant.findFirst({ where: { productId: shoe.id, optionValues: { equals: ["Blue"] } } });

  return { ...shoe, blue: blue.id };
}

/** The things keep the order that they are given in. */
async function createOrder(buyer, things) {
  const subtotalCents = things.reduce((total, { quantity }) => total + quantity * 1000, 0);
  const order = await db.order.create({
    data: {
      ...buyer, linkKey: buyer.buyerId ? null : randomUUID(), orderNumber: randomUUID(), status: "DELIVERED", subtotalCents, totalCents: subtotalCents, shippingAddress: { line1: "12 Demo Street" },
      items: {
        create: things.map(({ id, optionLabel, quantity, storeId: from, title, variantId }, index) => ({
          productId: id, storeId: from, productTitle: title, variantId, optionLabel, quantity, unitPriceCents: 1000, totalCents: quantity * 1000, createdAt: new Date(Date.now() + index)
        }))
      }
    },
    include: { items: { orderBy: { createdAt: "asc" } } }
  });

  return order;
}

async function inCartOf({ id: userId }) {
  const items = await db.cartItem.findMany({ where: { cart: { userId } }, include: { product: true } });

  return Object.fromEntries(items.map(({ product, quantity }) => [product.title, quantity]));
}
