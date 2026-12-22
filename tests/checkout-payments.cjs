// A buyer who has paid must end up with an order or a refund. These tests run the compiled checkout
// code against a real PostgreSQL database. Only Stripe's servers are simulated.
const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const Stripe = require("stripe");

const { CartService } = require("../apps/api/dist/modules/cart/cart.service");
const { CheckoutService } = require("../apps/api/dist/modules/checkout/checkout.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { database, webhookSecret } = require("./browser/fixture.cjs");

const values = {
  DATABASE_URL: database,
  STRIPE_SECRET_KEY: "sk_test_fixture",
  STRIPE_WEBHOOK_SECRET: webhookSecret,
  FRONTEND_URL: "http://127.0.0.1:15130"
};
const config = { get: (key) => values[key] };
const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService(config);
const signer = new Stripe("sk_test_fixture");
const noCache = {
  getSummary: async () => null, setSummary: async () => {}, getCount: async () => null,
  setCount: async () => {}, invalidate: async () => {}
};

let stripe;
let emails;
let checkout;
let cart;
let category;

before(async () => {
  category = await db.category.create({ data: { name: "Checkout fixture", slug: randomUUID() } });
});

beforeEach(() => {
  stripe = createStripe();
  emails = [];
  const quietLog = { log: () => {} };
  checkout = new CheckoutService(prisma, noCache, { enqueue: async (id, job) => emails.push({ id, ...job }) }, config, quietLog);
  checkout.stripe = stripe;
  cart = new CartService(prisma, noCache);
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("the order matches what was paid for when the cart changes during payment", async () => {
  const shoe = await createProduct({ priceCents: 11800, stock: 5 });
  const planter = await createProduct({ priceCents: 4800, stock: 5 });
  const vase = await createProduct({ priceCents: 6400, stock: 5 });
  const buyer = await createBuyer([[shoe, 1], [planter, 2]]);
  const session = await startCheckout(buyer);
  assert.equal(session.amountCents, 21400);

  await setCartQuantity(buyer, planter, 3);
  await cart.addItem(buyer.id, { productId: vase.id, quantity: 1 });
  await payAndNotify(session);

  const [order] = await ordersOf(buyer);
  assert.equal(order.totalCents, 21400);
  assert.deepEqual(quantities(order.items), { [shoe.id]: 1, [planter.id]: 2 });
  assert.equal((await paymentOf(session)).status, "PAID");
  assert.equal(await stockOf(shoe), 4);
  assert.equal(await stockOf(planter), 3);
  // Whatever was added on top of the paid items is still waiting in the cart.
  const left = await db.cartItem.findMany({ where: { cart: { userId: buyer.id } } });
  assert.deepEqual(quantities(left), { [planter.id]: 1, [vase.id]: 1 });
});

test("the order still arrives when the cart is emptied during payment", async () => {
  const product = await createProduct({ stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  const session = await startCheckout(buyer);

  await cart.clearCart(buyer.id);
  await payAndNotify(session);

  assert.equal((await ordersOf(buyer)).length, 1);
});

test("the buyer gets the price and address they agreed to", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  const session = await startCheckout(buyer);

  await db.product.update({ where: { id: product.id }, data: { priceCents: 9900 } });
  await db.address.update({ where: { id: buyer.addressId }, data: { line1: "Changed Street" } });
  await payAndNotify(session);

  const [order] = await ordersOf(buyer);
  assert.equal(order.totalCents, 2000);
  assert.equal(order.items[0].unitPriceCents, 2000);
  assert.equal(order.shippingAddress.line1, "Test Street");
});

test("the last item is held for the first buyer, so a second buyer cannot pay for it", async () => {
  const product = await createProduct({ stock: 1 });
  const first = await createBuyer([[product, 1]]);
  const second = await createBuyer([[product, 1]]);
  const session = await startCheckout(first);

  await assert.rejects(startCheckout(second), { status: 409 });
  await payAndNotify(session);

  assert.equal((await ordersOf(first)).length, 1);
  assert.equal(await stockOf(product), 0);
});

test("only one of two simultaneous checkouts gets the last item", async () => {
  const product = await createProduct({ stock: 1 });
  const buyers = await Promise.all([createBuyer([[product, 1]]), createBuyer([[product, 1]])]);

  const results = await Promise.allSettled(buyers.map((buyer) => startCheckout(buyer)));

  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(await stockOf(product), 0);
  // The loser's payment page is closed too, so nobody can pay on it.
  assert.equal([...stripe.sessions.values()].filter((session) => session.status === "open").length, 1);
});

test("two different payment messages at the same moment create one order", async () => {
  const product = await createProduct({ stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  const session = await startCheckout(buyer);
  stripe.pay(session.sessionId);

  await Promise.allSettled([
    notify("checkout.session.completed", session.sessionId),
    notify("checkout.session.async_payment_succeeded", session.sessionId)
  ]);

  assert.equal((await ordersOf(buyer)).length, 1);
  assert.equal(await stockOf(product), 4);
});

test("an abandoned checkout gives its stock back once", async () => {
  const product = await createProduct({ stock: 3 });
  const buyer = await createBuyer([[product, 2]]);
  const session = await startCheckout(buyer);
  assert.equal(await stockOf(product), 1);

  stripe.sessions.get(session.sessionId).status = "expired";
  await notify("checkout.session.expired", session.sessionId);
  await notify("checkout.session.expired", session.sessionId);

  assert.equal(await stockOf(product), 3);
  assert.equal((await paymentOf(session)).status, "EXPIRED");
});

test("a buyer's own held items stay available to them, and a new checkout replaces the old one", async () => {
  const product = await createProduct({ stock: 1 });
  const buyer = await createBuyer([[product, 1]]);
  const first = await startCheckout(buyer);

  const summary = await cart.getCartSummary(buyer.id);
  assert.equal(summary.totals.hasStockIssues, false);
  await setCartQuantity(buyer, product, 1);

  const second = await startCheckout(buyer);
  assert.equal(stripe.sessions.get(first.sessionId).status, "expired");
  assert.equal(stripe.sessions.get(second.sessionId).status, "open");
  assert.equal(await stockOf(product), 0);
});

test("a buyer whose earlier payment went through is not charged again", async () => {
  const product = await createProduct({ stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  const first = await startCheckout(buyer);
  stripe.pay(first.sessionId);

  await assert.rejects(startCheckout(buyer), { status: 409 });

  assert.equal((await ordersOf(buyer)).length, 1);
  assert.equal(stripe.sessions.size, 1);
});

test("an order that can no longer be made is refunded once and the buyer is told", async () => {
  const product = await createProduct({ priceCents: 3300, stock: 2 });
  const buyer = await createBuyer([[product, 1]]);
  const session = await startCheckout(buyer);
  await db.store.update({ where: { id: product.storeId }, data: { status: "SUSPENDED" } });

  await payAndNotify(session);
  await notify("checkout.session.async_payment_succeeded", session.sessionId);

  assert.equal((await ordersOf(buyer)).length, 0);
  assert.equal(stripe.refunded.length, 1);
  assert.equal((await paymentOf(session)).status, "REFUNDED");
  assert.equal(await stockOf(product), 2);
  assert.equal(emails.filter((email) => email.to === buyer.email).length, 1);
  assert.equal(await db.notification.count({ where: { userId: buyer.id } }), 1);
  assert.equal((await checkout.getCheckoutStatus(buyer.id, session.sessionId)).status, "refunded");
});

test("a refund that Stripe cannot take yet is tried again until it succeeds", async () => {
  const product = await createProduct({ stock: 2 });
  const buyer = await createBuyer([[product, 1]]);
  const session = await startCheckout(buyer);
  await db.store.update({ where: { id: product.storeId }, data: { status: "SUSPENDED" } });
  stripe.refundsDown = true;

  await assert.rejects(payAndNotify(session));
  assert.notEqual((await paymentOf(session)).status, "REFUNDED");
  // Even if the store is approved again, the decision to refund stands.
  await db.store.update({ where: { id: product.storeId }, data: { status: "APPROVED" } });
  stripe.refundsDown = false;
  await checkout.settleOverdueCheckouts();
  await checkout.settleOverdueCheckouts();

  assert.equal(stripe.refunded.length, 1);
  assert.equal((await paymentOf(session)).status, "REFUNDED");
  assert.equal((await ordersOf(buyer)).length, 0);
});

test("a refund already made by hand in Stripe is recorded, not repeated", async () => {
  const product = await createProduct({ stock: 2 });
  const buyer = await createBuyer([[product, 1]]);
  const session = await startCheckout(buyer);
  await db.store.update({ where: { id: product.storeId }, data: { status: "SUSPENDED" } });
  stripe.pay(session.sessionId);
  await stripe.refunds.create({ payment_intent: stripe.sessions.get(session.sessionId).payment_intent });

  await notify("checkout.session.completed", session.sessionId);

  assert.equal(stripe.refunded.length, 1);
  assert.equal((await paymentOf(session)).status, "REFUNDED");
});

test("a payment message interrupted by a restart is processed when Stripe sends it again", async () => {
  const product = await createProduct({ stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  const session = await startCheckout(buyer);
  stripe.pay(session.sessionId);
  const eventId = "evt_" + randomUUID();
  await db.webhookEvent.create({ data: { provider: "stripe", eventId, eventType: "checkout.session.completed", status: "PROCESSING" } });

  // Another process may still be working on it. Saying "received" here would stop Stripe from retrying.
  await assert.rejects(notify("checkout.session.completed", session.sessionId, eventId), { status: 409 });
  await db.$executeRaw`UPDATE "webhook_events" SET "updatedAt" = now() - interval '10 minutes' WHERE "eventId" = ${eventId}`;
  await notify("checkout.session.completed", session.sessionId, eventId);

  assert.equal((await ordersOf(buyer)).length, 1);
  assert.equal((await notify("checkout.session.completed", session.sessionId, eventId)).duplicate, true);
});

test("the sweep settles checkouts that Stripe never told us about", async () => {
  const product = await createProduct({ stock: 9 });
  const [paid, abandoned, waiting, active] = await Promise.all(Array.from({ length: 4 }, () => createBuyer([[product, 1]])));
  const sessions = [];
  for (const buyer of [paid, abandoned, waiting, active]) sessions.push(await startCheckout(buyer));
  stripe.pay(sessions[0].sessionId);
  // A bank transfer that has been sent but has not arrived.
  stripe.sessions.get(sessions[2].sessionId).status = "complete";
  for (const session of sessions.slice(0, 3)) await makeOverdue(session);

  await checkout.settleOverdueCheckouts();

  assert.equal((await ordersOf(paid)).length, 1);
  assert.equal((await paymentOf(sessions[1])).status, "EXPIRED");
  assert.equal(stripe.sessions.get(sessions[1].sessionId).status, "expired");
  assert.equal((await paymentOf(sessions[2])).status, "PENDING");
  assert.equal((await paymentOf(sessions[3])).status, "PENDING");
  assert.equal(stripe.sessions.get(sessions[3].sessionId).status, "open");
  assert.equal(await stockOf(product), 6);
});

test("a bank transfer that failed without a message gives its stock back", async () => {
  const product = await createProduct({ stock: 3 });
  const session = await startCheckout(await createBuyer([[product, 1]]));
  Object.assign(stripe.sessions.get(session.sessionId), { status: "complete", payment_intent: { id: "pi_failed", status: "requires_payment_method" } });
  await makeOverdue(session);

  await checkout.settleOverdueCheckouts();

  assert.equal((await paymentOf(session)).status, "FAILED");
  assert.equal(await stockOf(product), 3);
});

test("one checkout that cannot be settled does not block the others", async () => {
  const product = await createProduct({ stock: 9 });
  const [broken, paid] = [await createBuyer([[product, 1]]), await createBuyer([[product, 1]])];
  const sessions = [await startCheckout(broken), await startCheckout(paid)];
  stripe.unreachable.add(sessions[0].sessionId);
  stripe.pay(sessions[1].sessionId);
  for (const session of sessions) await makeOverdue(session);

  await checkout.settleOverdueCheckouts();

  assert.equal((await paymentOf(sessions[0])).status, "PENDING");
  assert.equal((await ordersOf(paid)).length, 1);
});

test("payments started before this change become an order, or a refund if the cart has changed", async () => {
  const product = await createProduct({ priceCents: 1500, stock: 5 });
  const [same, changed] = [await createBuyer([[product, 1]]), await createBuyer([[product, 1]])];
  const sessions = [await startOldCheckout(same, 1500), await startOldCheckout(changed, 1500)];
  await setCartQuantity(changed, product, 2);

  for (const session of sessions) await payAndNotify(session);

  assert.equal((await ordersOf(same)).length, 1);
  assert.equal((await ordersOf(changed)).length, 0);
  assert.equal((await paymentOf(sessions[1])).status, "REFUNDED");
  assert.equal(stripe.refunded.length, 1);
  assert.equal(await stockOf(product), 4);
});

test("only the buyer can see how their checkout ended", async () => {
  const product = await createProduct({ stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  const stranger = await createBuyer([]);
  const session = await startCheckout(buyer);
  assert.equal((await checkout.getCheckoutStatus(buyer.id, session.sessionId)).status, "processing");

  await payAndNotify(session);

  const [order] = await ordersOf(buyer);
  assert.deepEqual(await checkout.getCheckoutStatus(buyer.id, session.sessionId),
    { status: "ordered", order: { id: order.id, orderNumber: order.orderNumber } });
  await assert.rejects(checkout.getCheckoutStatus(stranger.id, session.sessionId), { status: 404 });
});

function createStripe() {
  const sessions = new Map();
  const refunded = [];
  const fake = {
    sessions, refunded, refundsDown: false, unreachable: new Set(),
    webhooks: signer.webhooks,
    pay(id) {
      const session = sessions.get(id);
      // Stripe refuses payment on a closed page.
      assert.equal(session.status, "open");
      Object.assign(session, { status: "complete", payment_status: "paid", payment_intent: "pi_" + id });
    },
    checkout: {
      sessions: {
        async create(params) {
          const id = "cs_test_" + randomUUID();
          sessions.set(id, { id, status: "open", payment_status: "unpaid", payment_intent: null,
            client_reference_id: params.client_reference_id, metadata: params.metadata, url: "https://stripe.example.test/" + id });
          return { ...sessions.get(id) };
        },
        async retrieve(id) {
          if (fake.unreachable.has(id)) throw new Error("Stripe is unreachable.");
          if (!sessions.has(id)) throw Object.assign(new Error("No such session"), { code: "resource_missing" });
          return { ...sessions.get(id) };
        },
        async expire(id) {
          const session = sessions.get(id);
          if (session.status !== "open") throw Object.assign(new Error("Only open sessions can be expired."), { statusCode: 400 });
          session.status = "expired";
          return { ...session };
        }
      }
    },
    refunds: {
      async create({ payment_intent }) {
        assert.ok(payment_intent);
        if (fake.refundsDown) throw new Error("Stripe is unreachable.");
        if (refunded.includes(payment_intent)) throw Object.assign(new Error("Already refunded"), { code: "charge_already_refunded" });
        refunded.push(payment_intent);
        return { id: "re_" + payment_intent, status: "succeeded" };
      }
    }
  };
  return fake;
}

async function createProduct({ priceCents = 1250, stock }) {
  const key = randomUUID();
  const user = await db.user.create({ data: { email: "maker-" + key + "@example.invalid", fullName: "Maker", passwordHash: "unused", role: "SELLER" } });
  const profile = await db.sellerProfile.create({ data: { userId: user.id, status: "APPROVED" } });
  const store = await db.store.create({ data: { sellerProfileId: profile.id, name: "Store", slug: key, description: "Fixture", status: "APPROVED" } });
  return db.product.create({ data: { storeId: store.id, categoryId: category.id, title: "Item " + key, slug: key,
    description: "Fixture", priceCents, stockQuantity: stock, status: "APPROVED" } });
}

async function createBuyer(lines) {
  const email = "buyer-" + randomUUID() + "@example.invalid";
  const user = await db.user.create({ data: { email, fullName: "Buyer", passwordHash: "unused" } });
  const address = await db.address.create({ data: { userId: user.id, label: "Home", line1: "Test Street", city: "Test City", country: "US" } });
  const { id: cartId } = await db.cart.create({ data: { userId: user.id,
    items: { create: lines.map(([product, quantity]) => ({ productId: product.id, quantity })) } } });
  return { id: user.id, email, addressId: address.id, cartId };
}

const startCheckout = (buyer) => checkout.createCheckoutSession(buyer.id, buyer.addressId);

// Before this change, a payment row held no items and no stock was taken.
async function startOldCheckout(buyer, amountCents) {
  const session = await stripe.checkout.sessions.create({ client_reference_id: buyer.cartId,
    metadata: { cartId: buyer.cartId, userId: buyer.id, addressId: buyer.addressId } });
  await db.payment.create({ data: { buyerId: buyer.id, providerRef: session.id, amountCents, currency: "USD" } });
  return { sessionId: session.id };
}

async function setCartQuantity(buyer, product, quantity) {
  const item = await db.cartItem.findFirstOrThrow({ where: { productId: product.id, cart: { userId: buyer.id } } });
  await cart.updateItem(buyer.id, item.id, { quantity });
}

function notify(type, sessionId, id = "evt_" + randomUUID()) {
  const payload = JSON.stringify({ id, type, data: { object: { id: sessionId } } });
  const signature = signer.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  return checkout.handleStripeWebhook(signature, Buffer.from(payload));
}

function payAndNotify(session) {
  stripe.pay(session.sessionId);
  return notify("checkout.session.completed", session.sessionId);
}

const makeOverdue = (session) =>
  db.$executeRaw`UPDATE "payments" SET "holdExpiresAt" = now() - interval '1 hour' WHERE "providerRef" = ${session.sessionId}`;
const ordersOf = (buyer) => db.order.findMany({ where: { buyerId: buyer.id }, include: { items: true } });
const paymentOf = (session) => db.payment.findUniqueOrThrow({ where: { providerRef: session.sessionId } });
const stockOf = async (product) => (await db.product.findUniqueOrThrow({ where: { id: product.id } })).stockQuantity;
const quantities = (items) => Object.fromEntries(items.map((item) => [item.productId, item.quantity]));
