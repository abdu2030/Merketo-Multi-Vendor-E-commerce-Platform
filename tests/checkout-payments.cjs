// A buyer who has paid must end up with an order or a refund. These tests run the compiled checkout
// code against a real PostgreSQL database. Only Stripe's servers are simulated.
const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const Stripe = require("stripe");

const { CartService } = require("../apps/api/dist/modules/cart/cart.service");
const { VisitorCartCleaner } = require("../apps/api/dist/modules/cart/visitor-cart-cleaner.service");
const { addWorkingDays } = require("../apps/api/dist/modules/delivery/delivery");
const { SellerDeliveryService } = require("../apps/api/dist/modules/delivery/seller-delivery.service");
const { CheckoutService } = require("../apps/api/dist/modules/checkout/checkout.service");
const { AdminDashboardService } = require("../apps/api/dist/modules/admin-dashboard/admin-dashboard.service");
const { AdminOrdersService } = require("../apps/api/dist/modules/admin-orders/admin-orders.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { OrdersService } = require("../apps/api/dist/modules/orders/orders.service");
const { RefundSender } = require("../apps/api/dist/modules/refunds/refund-sender.service");
const { RefundsService } = require("../apps/api/dist/modules/refunds/refunds.service");
const { stuckWithoutOrder } = require("../apps/api/dist/modules/refunds/without-order");
const { StuckPaymentsService } = require("../apps/api/dist/modules/refunds/stuck-payments.service");
const { ReturnsService } = require("../apps/api/dist/modules/returns/returns.service");
const { BuyerReviewsService } = require("../apps/api/dist/modules/reviews/buyer-reviews.service");
const { SellerOrdersService } = require("../apps/api/dist/modules/seller-orders/seller-orders.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { TaxRatesService } = require("../apps/api/dist/modules/tax/tax-rates.service");
const { StallOpeningService } = require("../apps/api/dist/modules/stalls/stall-opening.service");
const { coupons, database, totalOf, webhookSecret } = require("./browser/fixture.cjs");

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
let refundSender;
let refunds;
let stuckPayments;
let admin;
let returns;
let cart;
let category;

before(async () => {
  category = await db.category.create({ data: { name: "Checkout fixture", slug: randomUUID() } });
  admin = await createAdmin();
});

beforeEach(async () => {
  await db.taxRate.deleteMany();
  stripe = createStripe();
  emails = [];
  const quietLog = { log: () => {} };
  const emailQueue = { enqueue: async (id, job) => emails.push({ id, ...job }) };
  checkout = new CheckoutService(prisma, noCache, emailQueue, config, quietLog);
  refundSender = new RefundSender(prisma, config, quietLog);
  refunds = new RefundsService(prisma, new AuditLogsService(prisma, quietLog), emailQueue, refundSender);
  stuckPayments = new StuckPaymentsService(prisma, new AuditLogsService(prisma, quietLog));
  const cloudinary = { uploadImage: async (file, folder) => ({ url: "https://photos.example.test/" + randomUUID() + ".jpg", publicId: folder }) };
  returns = new ReturnsService(prisma, new AuditLogsService(prisma, quietLog), cloudinary, emailQueue);
  checkout.stripe = refundSender.stripe = stripe;
  cart = new CartService(prisma, noCache);
});

after(async () => {
  await db.taxRate.deleteMany();
  await Promise.all([db.$disconnect(), prisma.$disconnect()]);
});

test("the order matches what was paid for when the cart changes during payment", async () => {
  const shoe = await createProduct({ priceCents: 11800, stock: 5 });
  const planter = await createProduct({ priceCents: 4800, stock: 5 });
  const vase = await createProduct({ priceCents: 6400, stock: 5 });
  const buyer = await createBuyer([[shoe, 1], [planter, 2]]);
  const session = await startCheckout(buyer);
  assert.equal(session.amountCents, 21400);

  await setCartQuantity(buyer, planter, 3);
  await cart.addItem({ userId: buyer.id }, { productId: vase.id, quantity: 1 });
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

  await cart.clearCart({ userId: buyer.id });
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
  assert.equal(order.contactName, "Buyer");
  assert.equal(order.totalCents, 2000);
  assert.equal(order.items[0].unitPriceCents, 2000);
  assert.deepEqual([order.shippingAddress.line1, order.shippingAddress.phone], ["Test Street", "+1 555 0100"]);
});

test("nobody can pay for something that has its price in another currency", async () => {
  const product = await createProduct({ stock: 5 });
  await db.product.update({ where: { id: product.id }, data: { currency: "EUR" } });

  await assert.rejects(startCheckout(await createBuyer([[product, 1]])), { status: 409, message: /another currency/ });
  assert.equal(await stockOf(product), 5);
});

test("nobody can start paying a stall that is on a break, but whoever was paying already gets their order", async () => {
  const [mug, bowl] = [await createProduct({ stock: 5 }), await createProduct({ stock: 5 })];
  const [first, second] = [await createBuyer([[mug, 1]]), await createBuyer([[mug, 1], [bowl, 1]])];
  const session = await startCheckout(first);
  const pause = (reopensOn) => db.store.update({ where: { id: mug.storeId }, data: { pausedAt: new Date(), reopensOn } });
  const { name } = await pause(null);

  await assert.rejects(startCheckout(second), { status: 409, message: name + " is taking a break. Take what comes from there out of your cart to buy the rest." });
  assert.deepEqual([await stockOf(mug), await stockOf(bowl)], [4, 5]);
  await payAndNotify(session);
  assert.deepEqual((await ordersOf(first)).map(({ status }) => status), ["PAID"]);

  // Its day has come, and nobody had to do anything.
  await pause(new Date(new Date().toISOString().slice(0, 10)));
  await payAndNotify(await startCheckout(second));
  assert.equal((await ordersOf(second)).length, 1);
});

test("nobody can pay for something in a stall that isn't open yet", async () => {
  const mug = await createProduct({ stock: 5 });
  const buyer = await createBuyer([[mug, 1]]);
  await db.store.update({ where: { id: mug.storeId }, data: { openedAt: null } });

  await assert.rejects(startCheckout(buyer), { status: 409 });
  assert.equal(await stockOf(mug), 5);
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

  const summary = await cart.getCartSummary({ userId: buyer.id });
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
  assert.equal((await checkout.getCheckoutStatus({ userId: buyer.id }, session.sessionId)).status, "refunded");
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

test("when a bank refuses the refund of a payment without an order, an administrator pays the buyer another way", async () => {
  const [session, buyer] = await payForNothing();
  const seen = async () => [(await paymentOf(session)).status, (await checkout.getCheckoutStatus({ userId: buyer.id }, session.sessionId)).status, await isStuck(session)];
  assert.deepEqual(await seen(), ["REFUNDED", "refunded", false]);
  const { id } = await paymentOf(session);
  await assert.rejects(stuckPayments.settle(admin.id, id), { status: 409 });

  await refuseLast(stripe);
  // The buyer doesn't have it after all, however often Stripe says so.
  await notifyAbout("refund.updated", stripe.sent.at(-1));
  assert.deepEqual(await seen(), ["PAID", "refunding", true]);
  const [found] = (await stuckPayments.list()).items.filter((one) => one.id === id);
  assert.deepEqual({ ...found, createdAt: 0 }, { id, amountCents: 3300, currency: "USD", createdAt: 0, buyer: { fullName: "Buyer", email: buyer.email },
    whyNoOrder: (await paymentOf(session)).refundReason, stripeRef: stripe.sent.at(-1).id, isRefused: true });
  // Trying again by ourselves could pay twice, now that a person has it in hand.
  await checkout.settleOverdueCheckouts();
  assert.equal(stripe.sent.length, 1);

  await stuckPayments.settle(admin.id, id);
  await notifyAbout("refund.updated", stripe.sent.at(-1));
  assert.deepEqual(await seen(), ["REFUNDED", "refunded", false]);
  await assert.rejects(stuckPayments.settle(admin.id, id), { status: 409 });
  assert.deepEqual((await db.auditLog.findMany({ where: { entityId: id } })).map(({ action, actorUserId, metadata }) => [action, actorUserId, metadata]),
    [["PAYMENT_REFUND_SETTLED", admin.id, { amountCents: 3300, refusedRef: stripe.sent.at(-1).id }]]);
});

test("a refund without an order that Stripe keeps refusing is shown after an hour, and still sent once", async () => {
  stripe.refundsDown = true;
  const [session] = await payForNothing();
  const { id } = await paymentOf(session);
  assert.equal(await isStuck(session), false);
  await db.payment.update({ where: { id }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } });
  assert.equal(await isStuck(session), true);
  assert.deepEqual((await stuckPayments.list()).items.filter((one) => one.id === id).map(({ isRefused, stripeRef }) => [isRefused, stripeRef]), [[false, session.sessionId]]);

  // While we are asking Stripe, nobody can say that the buyer got it some other way.
  stripe.refundsDown = false;
  await waitAWhile(id);
  const create = stripe.refunds.create;
  stripe.refunds.create = async (...asked) => {
    await assert.rejects(stuckPayments.settle(admin.id, id), { status: 409, message: /still trying/ });
    return create(...asked);
  };
  await checkout.settleOverdueCheckouts();
  assert.deepEqual([(await paymentOf(session)).status, stripe.sent.length, await isStuck(session)], ["REFUNDED", 1, false]);
});

test("once an administrator has paid the buyer another way, we stop asking Stripe", async () => {
  stripe.refundsDown = true;
  const [session] = await payForNothing();
  const { id } = await paymentOf(session);
  await db.payment.update({ where: { id }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } });
  await assert.rejects(stuckPayments.settle(admin.id, id), { status: 409 });
  await waitAWhile(id);
  await stuckPayments.settle(admin.id, id);

  stripe.refundsDown = false;
  await checkout.settleOverdueCheckouts();
  assert.deepEqual([(await paymentOf(session)).status, stripe.sent.length, await isStuck(session)], ["REFUNDED", 0, false]);
});

test("a refund without an order that the bank refuses at once is a person's work, and not tried again", async () => {
  stripe.refundStatus = "failed";
  const [session] = await payForNothing();
  stripe.refundStatus = "succeeded";
  await checkout.settleOverdueCheckouts();
  await notifyAbout("refund.failed", stripe.sent[0]);

  const { id, refundRef, status } = await paymentOf(session);
  assert.deepEqual([status, refundRef, stripe.sent.length, emails.length, await isStuck(session)], ["PAID", stripe.sent[0].id, 1, 0, true]);
  await stuckPayments.settle(admin.id, id);
});

test("news from the bank counts when it comes before our own note, and doesn't undo a later refund", async () => {
  // The bank says no while Stripe's answer is still on its way to us.
  const create = stripe.refunds.create;
  stripe.refunds.create = async (...asked) => {
    const refund = { ...(await create(...asked)) };
    await refuseLast(stripe);
    return refund;
  };
  const [early] = await payForNothing();
  assert.deepEqual([(await paymentOf(early)).status, await isStuck(early)], ["PAID", true]);
  assert.equal(emails.length, 0);
  await stuckPayments.settle(admin.id, (await paymentOf(early)).id);

  // We never heard that Stripe took the first try. The bank refuses it while the second one gets through.
  stripe.refunds.create = create;
  stripe.answerLost = true;
  const [late] = await payForNothing();
  const refused = stripe.sent.at(-1);
  stripe.answerLost = false;
  stripe.refunds.create = async (...asked) => {
    await refuseLast(stripe);
    return create(...asked);
  };
  await checkout.settleOverdueCheckouts();
  assert.deepEqual([(await paymentOf(late)).status, (await paymentOf(late)).refundRef, await isStuck(late)], ["REFUNDED", stripe.sent.at(-1).id, false]);
  await notifyAbout("refund.updated", refused);
  assert.equal((await paymentOf(late)).status, "REFUNDED");

  // Here Stripe still says that the money went back, just before the bank refuses it.
  stripe.answerLost = true;
  stripe.refunds.create = create;
  const [last] = await payForNothing();
  stripe.refunds.create = (...asked) => create(...asked).catch(async (error) => {
    await refuseLast(stripe);
    throw error;
  });
  await checkout.settleOverdueCheckouts();
  assert.deepEqual([(await paymentOf(last)).status, (await paymentOf(last)).refundRef, await isStuck(last)], ["PAID", stripe.sent.at(-1).id, true]);
  await stuckPayments.settle(admin.id, (await paymentOf(last)).id);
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

test("each option in the cart is bought at its own price and from its own stock", async () => {
  const shoe = await createShoe({ Blue: 3, Red: 2 });
  const buyer = await createBuyer([]);
  const [front, red] = await db.productImage.createManyAndReturn({ data: ["front", "red"].map((url, sortOrder) => ({ productId: shoe.id, url, sortOrder })) });
  await db.productVariant.update({ where: { id: shoe.Red }, data: { imageId: red.id } });
  await cart.addItem({ userId: buyer.id }, { productId: shoe.id, variantId: shoe.Blue, quantity: 1 });
  await cart.addItem({ userId: buyer.id }, { productId: shoe.id, variantId: shoe.Red, quantity: 1 });
  const { items, totals } = await cart.addItem({ userId: buyer.id }, { productId: shoe.id, variantId: shoe.Blue, quantity: 1 });
  assert.deepEqual(items.map(({ optionLabel, quantity, pricing, stock }) => [optionLabel, quantity, pricing.unitPriceCents, stock.availableQuantity]),
    [["Colour: Blue", 2, 1000, 3], ["Colour: Red", 1, 1500, 2]]);
  assert.deepEqual(items.map(({ product }) => product.image.url), [front.url, red.url]);
  assert.equal(totals.subtotalCents, 3500);

  const session = await startCheckout(buyer);
  assert.equal(session.amountCents, 3500);
  assert.deepEqual(await stockLeft(shoe), { Blue: 1, Red: 1, total: 2 });
  // The buyer still sees the ones they hold as available, and the others as they are.
  assert.deepEqual((await cart.getCart({ userId: buyer.id })).items.map(({ stock }) => stock.availableQuantity), [3, 2]);
  await payAndNotify(session);

  const [order] = await ordersOf(buyer);
  assert.deepEqual(order.items.map(({ optionLabel, variantId, productImage, totalCents }) => [optionLabel, variantId, productImage, totalCents]).sort(),
    [["Colour: Blue", shoe.Blue, "front", 2000], ["Colour: Red", shoe.Red, "red", 1500]]);
  assert.deepEqual(await stockLeft(shoe), { Blue: 1, Red: 1, total: 2 });
  assert.equal(await db.cartItem.count({ where: { cart: { userId: buyer.id } } }), 0);
});

test("a buyer has to choose an option that exists and is in stock", async () => {
  const shoe = await createShoe({ Blue: 1, Red: 0 });
  const other = await createShoe({ Blue: 1 });
  const buyer = await createBuyer([]);
  const add = (variantId) => cart.addItem({ userId: buyer.id }, { productId: shoe.id, variantId, quantity: 1 });

  await assert.rejects(add(undefined), { status: 400 });
  await assert.rejects(add(other.Blue), { status: 404 });
  await assert.rejects(add(shoe.Red), { status: 409 });
  await add(shoe.Blue);
  await assert.rejects(add(shoe.Blue), { status: 409 });
});

test("adding the same thing twice at once makes one line in the cart", async () => {
  const plain = await createProduct({ stock: 9 });
  const shoe = await createShoe({ Blue: 9 });
  const buyer = await createBuyer([]);

  await Promise.all([1, 2, 3].flatMap(() => [cart.addItem({ userId: buyer.id }, { productId: plain.id, quantity: 1 }),
    cart.addItem({ userId: buyer.id }, { productId: shoe.id, variantId: shoe.Blue, quantity: 1 })]));

  assert.deepEqual((await cart.getCart({ userId: buyer.id })).items.map(({ quantity }) => quantity), [3, 3]);
});

test("only one of two simultaneous checkouts gets the last of an option", async () => {
  const shoe = await createShoe({ Blue: 1, Red: 5 });
  const buyers = await Promise.all([createBuyer([[shoe, 1, shoe.Blue]]), createBuyer([[shoe, 1, shoe.Blue]])]);

  const results = await Promise.allSettled(buyers.map((buyer) => startCheckout(buyer)));

  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
  assert.deepEqual(await stockLeft(shoe), { Blue: 0, Red: 5, total: 5 });
});

test("an abandoned checkout and a cancelled item give their stock back to the right option", async () => {
  const shoe = await createShoe({ Blue: 2, Red: 2 });
  const buyer = await createBuyer([[shoe, 2, shoe.Red]]);
  const abandoned = await startCheckout(buyer);
  assert.deepEqual(await stockLeft(shoe), { Blue: 2, Red: 0, total: 2 });
  await notify("checkout.session.expired", abandoned.sessionId);
  assert.deepEqual(await stockLeft(shoe), { Blue: 2, Red: 2, total: 4 });

  await payAndNotify(await startCheckout(buyer));
  const [{ items: [item] }] = await ordersOf(buyer);
  assert.deepEqual(await stockLeft(shoe), { Blue: 2, Red: 0, total: 2 });
  await giveBack(shoe, item.orderId, { items: [{ itemId: item.id, amountCents: 3000, status: item.sellerFulfillmentStatus }], leftCents: 3000 });
  assert.deepEqual(await stockLeft(shoe), { Blue: 2, Red: 2, total: 4 });
});

test("an option removed during payment is still delivered, and one in a cart has to be chosen again", async () => {
  const shoe = await createShoe({ Blue: 2, Red: 2 });
  const paying = await createBuyer([[shoe, 1, shoe.Red]]);
  const leaving = await createBuyer([[shoe, 1, shoe.Red]]);
  const looking = await createBuyer([[shoe, 1, shoe.Red]]);
  const paid = await startCheckout(paying);
  const abandoned = await startCheckout(leaving);
  // What saving the product without this option does.
  await db.productVariant.delete({ where: { id: shoe.Red } });
  await db.product.update({ where: { id: shoe.id }, data: { stockQuantity: 2 } });

  await payAndNotify(paid);
  await notify("checkout.session.expired", abandoned.sessionId);

  const [order] = await ordersOf(paying);
  assert.deepEqual([order.items[0].optionLabel, order.items[0].variantId], ["Colour: Red", null]);
  assert.equal(await db.cartItem.count({ where: { cart: { userId: paying.id } } }), 0);
  assert.deepEqual(await stockLeft(shoe), { Blue: 2, total: 2 });
  const { items: [line] } = await cart.getCart({ userId: looking.id });
  assert.deepEqual(line.validation.issues.map(({ code }) => code), ["OPTION_UNAVAILABLE"]);
  await assert.rejects(cart.updateItem({ userId: looking.id }, line.id, { quantity: 2 }), { status: 409 });
  await assert.rejects(startCheckout(looking), { status: 409 });
});

test("a checkout started before a product had options gives nothing to them", async () => {
  const product = await createProduct({ stock: 3 });
  const buyer = await createBuyer([[product, 1]]);
  const session = await startCheckout(buyer);
  await db.product.update({ where: { id: product.id }, data: { optionNames: ["Colour"], stockQuantity: 4,
    variants: { create: { optionValues: ["Blue"], stockQuantity: 4 } } } });

  await notify("checkout.session.expired", session.sessionId);

  assert.equal(await stockOf(product), 4);
  await assert.rejects(startCheckout(buyer), { status: 409 });
});

test("only the buyer can see how their checkout ended", async () => {
  const product = await createProduct({ stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  const stranger = await createBuyer([]);
  const session = await startCheckout(buyer);
  assert.equal((await checkout.getCheckoutStatus({ userId: buyer.id }, session.sessionId)).status, "processing");

  await payAndNotify(session);

  const [order] = await ordersOf(buyer);
  assert.deepEqual(await checkout.getCheckoutStatus({ userId: buyer.id }, session.sessionId),
    { status: "ordered", order: { id: order.id, orderNumber: order.orderNumber, linkKey: null } });
  await assert.rejects(checkout.getCheckoutStatus({ userId: stranger.id }, session.sessionId), { status: 404 });
  await assert.rejects(checkout.getCheckoutStatus({ visitorKey: null }, session.sessionId), { status: 404 });
});

test("a visitor's cart opens only with its own key", async () => {
  const [mug, vase] = [await createProduct({ stock: 5 }), await createProduct({ stock: 5 })];
  const visitor = await addAsVisitor([mug, 2]);
  const other = await addAsVisitor([vase, 1]);
  await cart.addItem(visitor, { productId: vase.id, quantity: 1 });

  const { items: [line], ...mine } = await cart.getCartSummary(visitor);
  assert.equal(mine.totals.totalQuantity, 3);
  assert.equal(mine.visitorKey, undefined);
  assert.deepEqual(quantities((await db.cart.findUnique({ where: { id: mine.id }, include: { items: true } })).items), { [mug.id]: 2, [vase.id]: 1 });
  // The key itself is not in the database.
  assert.equal(await db.cart.count({ where: { visitorKeyHash: visitor.visitorKey } }), 0);

  for (const stranger of [other, { visitorKey: null }, { visitorKey: "x".repeat(43) }, { userId: (await createBuyer([])).id }]) {
    assert.ok(!(await cart.getCart(stranger)).items.some(({ product }) => product.id === mug.id));
    await assert.rejects(cart.updateItem(stranger, line.id, { quantity: 1 }), { status: 404 });
    await assert.rejects(cart.removeItem(stranger, line.id), { status: 404 });
  }

  assert.equal((await cart.updateItem(visitor, line.id, { quantity: 1 })).totals.totalQuantity, 2);
  assert.equal((await cart.removeItem(visitor, line.id)).totals.totalQuantity, 1);
  assert.equal((await cart.clearCart(visitor)).totals.totalQuantity, 0);
});

test("a visitor pays with only an email, and the link in it opens the order", async () => {
  const product = await createProduct({ priceCents: 2400, stock: 5 });
  const visitor = await addAsVisitor([product, 2]);
  const stranger = await addAsVisitor([product, 1]);
  const session = await startVisitorCheckout(visitor);
  assert.equal(session.amountCents, 4800);
  assert.equal(await stockOf(product), 3);
  // What this visitor holds is still available to them, and not to anyone else.
  assert.equal((await cart.getCart(visitor)).items[0].stock.availableQuantity, 5);
  assert.equal((await cart.getCart(stranger)).items[0].stock.availableQuantity, 3);
  assert.equal((await checkout.getCheckoutStatus(visitor, session.sessionId)).status, "processing");

  await payAndNotify(session);
  await notify("checkout.session.async_payment_succeeded", session.sessionId);

  const { status, order: { id, linkKey, orderNumber } } = await checkout.getCheckoutStatus(visitor, session.sessionId);
  assert.equal(status, "ordered");
  assert.equal((await cart.getCart(visitor)).items.length, 0);
  for (const other of [stranger, { visitorKey: null }, { userId: (await createBuyer([])).id }]) {
    await assert.rejects(checkout.getCheckoutStatus(other, session.sessionId), { status: 404 });
  }

  const orders = new OrdersService(prisma);
  const order = await orders.getVisitorOrder(linkKey);
  assert.deepEqual([order.id, order.totals.totalCents, order.shippingAddress.line1, order.shippingAddress.phone], [id, 4800, contact.line1, contact.phone]);
  for (const wrong of ["", id, orderNumber, visitor.visitorKey]) await assert.rejects(orders.getVisitorOrder(wrong), { status: 404 });

  // The seller and the administrators see who it is for, but not the key to the order.
  const { sellerProfile: { userId: sellerId } } = await db.store.findUniqueOrThrow({ where: { id: product.storeId }, include: { sellerProfile: true } });
  const sellerOrders = new SellerOrdersService(prisma, { enqueue: async (key, job) => emails.push({ key, ...job }) });
  const { items: [sent] } = await sellerOrders.updateParcel(sellerId, id, { itemIds: [order.items[0].id], status: "SHIPPED", courier: "DHL", trackingNumber: "T-1" });
  const { items: [sold] } = await sellerOrders.getAll(sellerId, {});
  const managed = await new AdminOrdersService(prisma, {}).getOne(id);
  assert.deepEqual([sold.shippingAddress.line1, sold.shippingAddress.phone], [contact.line1, contact.phone]);
  assert.deepEqual([managed.buyer.fullName, managed.buyer.email], [contact.fullName, contact.email]);
  // The stall can write to them on the order, so it doesn't get their email address, wherever that would hide.
  for (const seen of [sent, sold, await sellerOrders.getOne(sellerId, sold.id)]) {
    assert.deepEqual(seen.buyer, { fullName: contact.fullName });
    assert.ok(!JSON.stringify(seen).includes(contact.email));
  }
  for (const seen of [sent, sold, managed]) assert.ok(!JSON.stringify(seen).includes(linkKey));

  const theirs = emails.filter((email) => email.to === contact.email);
  assert.deepEqual(theirs.map((email) => [email.kind, email.linkKey]), [["order-confirmation", linkKey], ["shipping-update", linkKey]]);
});

test("a parcel keeps the date of each step, whether the seller or an administrator moves it", async () => {
  const product = await createProduct({ stock: 3 });
  const visitor = await addAsVisitor([product, 1]);
  const session = await startVisitorCheckout(visitor);
  await payAndNotify(session);
  const { order: { id, linkKey } } = await checkout.getCheckoutStatus(visitor, session.sessionId);
  const { sellerProfile: { userId: sellerId } } = await db.store.findUniqueOrThrow({ where: { id: product.storeId }, include: { sellerProfile: true } });
  const sellerOrders = new SellerOrdersService(prisma, { enqueue: async (key, job) => emails.push({ key, ...job }) });
  const adminOrders = new AdminOrdersService(prisma, { create: async () => {} });
  const orders = new OrdersService(prisma);
  const parcel = async () => (await orders.getVisitorOrder(linkKey)).items[0];
  const move = async (status, how = {}) => { await sellerOrders.updateParcel(sellerId, id, { itemIds: [(await parcel()).id], status, ...how }); return parcel(); };

  assert.deepEqual([(await parcel()).packingAt, (await parcel()).sentAt, (await parcel()).trackingPage], [null, null, null]);
  const packing = await move("PROCESSING", { courier: "DHL", trackingNumber: "TOO EARLY" });
  assert.ok(packing.packingAt instanceof Date);
  assert.deepEqual([packing.courier, packing.trackingNumber, packing.sentAt], [null, null, null]);
  const sent = await move("SHIPPED", { courier: "dhl", trackingNumber: "JD 1" });
  assert.deepEqual([sent.packingAt, sent.courier, sent.trackingNumber, sent.deliveredAt], [packing.packingAt, "DHL", "JD 1", null]);
  assert.match(sent.trackingPage, /^https:\/\/www\.dhl\.com\/.*tracking-id=JD1&/);
  // Correcting the number keeps the day it was sent.
  assert.deepEqual((await move("SHIPPED", { courier: "Zemen Express", trackingNumber: "JD 2" })).sentAt, sent.sentAt);
  assert.equal((await parcel()).trackingPage, null);
  // Each change gets an email, also when something is changed back. Saving without a change doesn't.
  const told = () => new Set(emails.filter(({ kind }) => kind === "shipping-update").map(({ key }) => key)).size;
  assert.equal(told(), 2);
  await move("SHIPPED", { courier: "DHL", trackingNumber: "JD 1" });
  await move("SHIPPED", { courier: "DHL", trackingNumber: "JD 1" });
  assert.equal(told(), 3);
  await move("SHIPPED", { courier: "Zemen Express", trackingNumber: "JD 2" });

  await adminOrders.updateStatus(id, sellerId, { status: "DELIVERED" });
  const delivered = await parcel();
  assert.ok(delivered.deliveredAt > sent.sentAt);
  assert.deepEqual([delivered.packingAt, delivered.sentAt, delivered.courier], [packing.packingAt, sent.sentAt, "Zemen Express"]);
  await adminOrders.updateStatus(id, sellerId, { status: "PAID" });
  const back = await parcel();
  assert.deepEqual([back.packingAt, back.sentAt, back.deliveredAt, back.courier, back.trackingNumber], [null, null, null, null, null]);

  // It was sent before we kept dates. Adding the courier doesn't make it sent today.
  await db.orderItem.update({ where: { id: back.id }, data: { sellerFulfillmentStatus: "SHIPPED", trackingNumber: "OLD" } });
  const old = await move("SHIPPED", { courier: "DHL", trackingNumber: "OLD" });
  assert.deepEqual([old.courier, old.sentAt], ["DHL", null]);
});

test("a visitor's payment that can't become an order is refunded, and they are told by email", async () => {
  const product = await createProduct({ stock: 2 });
  const visitor = await addAsVisitor([product, 1]);
  const session = await startVisitorCheckout(visitor);
  await db.store.update({ where: { id: product.storeId }, data: { status: "SUSPENDED" } });

  await payAndNotify(session);

  assert.equal((await checkout.getCheckoutStatus(visitor, session.sessionId)).status, "refunded");
  assert.equal(stripe.refunded.length, 1);
  assert.equal(await stockOf(product), 2);
  assert.deepEqual(emails.map(({ forVisitor, kind, to }) => [kind, to, forVisitor]), [["notification", contact.email, true]]);
});

test("a visitor's new checkout replaces their old one, and a paid one is not charged again", async () => {
  const product = await createProduct({ stock: 1 });
  const visitor = await addAsVisitor([product, 1]);
  const first = await startVisitorCheckout(visitor);
  const second = await startVisitorCheckout(visitor);
  assert.equal(stripe.sessions.get(first.sessionId).status, "expired");
  assert.equal(await stockOf(product), 0);

  // The payment went through, but Stripe's message about it hasn't arrived.
  stripe.pay(second.sessionId);
  await assert.rejects(startVisitorCheckout(visitor), { status: 409, message: /We’ve sent you an email/ });
  assert.equal((await checkout.getCheckoutStatus(visitor, second.sessionId)).status, "ordered");
  // And now there is nothing left to pay for.
  await assert.rejects(startVisitorCheckout(visitor), { status: 400 });
  await assert.rejects(startVisitorCheckout({ visitorKey: null }), { status: 400 });
});

test("signing in adds a visitor's cart to the one in the account, once", async () => {
  const mug = await createProduct({ stock: 9 });
  const vase = await createProduct({ stock: 2 });
  const shoe = await createShoe({ Blue: 4, Red: 4 });
  const buyer = await createBuyer([[mug, 1], [vase, 1], [shoe, 1, shoe.Red]]);
  const visitor = await addAsVisitor([mug, 2]);
  await cart.addItem(visitor, { productId: vase.id, quantity: 2 });
  await cart.addItem(visitor, { productId: shoe.id, variantId: shoe.Blue, quantity: 1 });
  await cart.addItem(visitor, { productId: shoe.id, variantId: shoe.Red, quantity: 1 });

  await Promise.all([1, 2, 3].map(() => cart.mergeVisitorCart(buyer.id, visitor.visitorKey)));

  // There are only 2 vases, so 1 and 2 make 2.
  const { items } = await cart.mergeVisitorCart(buyer.id, visitor.visitorKey);
  const label = (item) => [item.product.id, item.optionLabel, item.quantity].join();
  assert.deepEqual(items.map(label).sort(), [[mug.id, null, 3], [vase.id, null, 2], [shoe.id, "Colour: Blue", 1], [shoe.id, "Colour: Red", 2]].map(String).sort());
  assert.equal((await cart.getCart(visitor)).id, null);
  // Without a visitor's cart, signing in changes nothing.
  assert.equal((await cart.mergeVisitorCart(buyer.id, null)).totals.totalQuantity, 8);
});

test("a visitor who signs in while paying gets the order by email, and it leaves the account's cart", async () => {
  const product = await createProduct({ stock: 3 });
  const buyer = await createBuyer([[product, 1]]);
  const visitor = await addAsVisitor([product, 2]);
  const session = await startVisitorCheckout(visitor);

  // The 2 that they are paying for still count as available to them.
  assert.equal((await cart.mergeVisitorCart(buyer.id, visitor.visitorKey)).items[0].quantity, 3);
  await assert.rejects(checkout.getCheckoutStatus(visitor, session.sessionId), { status: 404 });
  await payAndNotify(session);

  // On a shared computer, someone else may have signed in. The order and its address are not theirs to see.
  const order = await visitorOrderFor(session);
  assert.equal((await ordersOf(buyer)).length, 0);
  await assert.rejects(checkout.getCheckoutStatus({ userId: buyer.id }, session.sessionId), { status: 404 });
  assert.deepEqual((await cart.getCart({ userId: buyer.id })).items.map(({ quantity }) => quantity), [1]);
  assert.deepEqual(emails.filter(({ kind }) => kind === "order-confirmation").map(({ linkKey, to }) => [to, linkKey]), [[contact.email, order.linkKey]]);
});

test("a visitor's refund is announced to them, whoever signed in meanwhile", async () => {
  const product = await createProduct({ stock: 2 });
  const buyer = await createBuyer([]);
  const visitor = await addAsVisitor([product, 1]);
  const session = await startVisitorCheckout(visitor);
  await db.store.update({ where: { id: product.storeId }, data: { status: "SUSPENDED" } });
  await cart.mergeVisitorCart(buyer.id, visitor.visitorKey);

  await payAndNotify(session);

  assert.equal(stripe.refunded.length, 1);
  assert.equal(await stockOf(product), 2);
  assert.deepEqual(emails.map(({ kind, to }) => [kind, to]), [["notification", contact.email]]);
  assert.equal(await db.notification.count({ where: { userId: buyer.id } }), 0);
});

test("paying from the account closes the payment page that was opened before signing in", async () => {
  const product = await createProduct({ stock: 2 });
  const buyer = await createBuyer([]);
  const visitor = await addAsVisitor([product, 2]);
  const first = await startVisitorCheckout(visitor);
  await cart.mergeVisitorCart(buyer.id, visitor.visitorKey);

  const second = await startCheckout(buyer);
  assert.equal(stripe.sessions.get(first.sessionId).status, "expired");
  assert.equal(await stockOf(product), 0);

  // This one belongs to the account, and the first can no longer be paid.
  await payAndNotify(second);
  assert.equal((await ordersOf(buyer)).length, 1);

  // When the first one was already paid, the same things are not charged again.
  const again = await addAsVisitor([await createProduct({ stock: 2 }), 1]);
  const paid = await startVisitorCheckout(again);
  await cart.mergeVisitorCart(buyer.id, again.visitorKey);
  stripe.pay(paid.sessionId);
  await assert.rejects(startCheckout(buyer), { status: 409, message: /We’ve sent you an email/ });
  assert.ok((await visitorOrderFor(paid)).linkKey);
  assert.equal((await cart.getCart({ userId: buyer.id })).items.length, 0);
});

test("signing in at the moment a visitor starts to pay never loses track of the payment", async () => {
  for (let round = 0; round < 8; round += 1) {
    const product = await createProduct({ stock: 3 });
    const buyer = await createBuyer([]);
    const visitor = await addAsVisitor([product, 1]);

    const [started] = await Promise.allSettled([startVisitorCheckout(visitor), cart.mergeVisitorCart(buyer.id, visitor.visitorKey)]);
    const accountCart = await cart.getCart({ userId: buyer.id });
    assert.deepEqual(accountCart.items.map(({ quantity }) => quantity), [1]);

    if (started.status === "rejected") {
      // The cart had already moved. Nothing is held, and nobody can pay for it here.
      assert.ok([400, 409].includes(started.reason.status), String(started.reason));
      assert.equal(await stockOf(product), 3);
      continue;
    }

    assert.equal((await db.payment.findUniqueOrThrow({ where: { providerRef: started.value.sessionId } })).cartId, accountCart.id);
    await payAndNotify(started.value);
    assert.equal((await cart.getCart({ userId: buyer.id })).items.length, 0);
    assert.equal(await stockOf(product), 2);
  }
});

test("an order that was paid for before signing in stays out of the account", async () => {
  const product = await createProduct({ stock: 3 });
  const buyer = await createBuyer([]);
  const visitor = await addAsVisitor([product, 1]);
  const session = await startVisitorCheckout(visitor);
  await payAndNotify(session);

  await cart.mergeVisitorCart(buyer.id, visitor.visitorKey);

  assert.equal((await ordersOf(buyer)).length, 0);
  assert.equal((await visitorOrderFor(session)).contactEmail, contact.email);
});

test("signing in at the moment the payment arrives still makes one order and leaves nothing behind", async () => {
  for (let round = 0; round < 8; round += 1) {
    const product = await createProduct({ stock: 3 });
    const buyer = await createBuyer([]);
    const visitor = await addAsVisitor([product, 1]);
    const session = await startVisitorCheckout(visitor);

    await Promise.allSettled([payAndNotify(session), cart.mergeVisitorCart(buyer.id, visitor.visitorKey)]);
    // Stripe sends a message again when we couldn't deal with it.
    await notify("checkout.session.completed", session.sessionId);
    const { items } = await cart.mergeVisitorCart(buyer.id, visitor.visitorKey);

    assert.equal((await visitorOrderFor(session)).contactEmail, contact.email);
    assert.equal(await db.order.count({ where: { contactEmail: contact.email, items: { some: { productId: product.id } } } }), 1);
    assert.equal(items.length, 0);
    assert.equal(await stockOf(product), 2);
  }
});

test("a visitor's cart is kept for 60 days after its last change, and an account's cart for good", async () => {
  const product = await createProduct({ stock: 9 });
  const [forgotten, changed] = [await addAsVisitor([product, 1]), await addAsVisitor([product, 1])];
  const buyer = await createBuyer([[product, 1]]);
  const ids = await Promise.all([forgotten, changed, { userId: buyer.id }].map(async (owner) => (await cart.getCart(owner)).id));
  await db.$executeRaw`UPDATE "carts" SET "updatedAt" = now() - interval '61 days' WHERE "id" = ANY(${ids})`;
  await db.$executeRaw`UPDATE "cart_items" SET "updatedAt" = now() - interval '61 days' WHERE "cartId" IN (${ids[0]}, ${ids[2]})`;

  await new VisitorCartCleaner(prisma).clean();

  assert.deepEqual(await Promise.all(ids.map((id) => db.cart.count({ where: { id } }))), [0, 1, 1]);
  // Whoever comes back later starts a new cart, with a new key.
  assert.equal((await cart.getCart(forgotten)).id, null);
  const { visitorKey } = await cart.addItem(forgotten, { productId: product.id, quantity: 1 });
  assert.match(visitorKey, /^[\w-]{43}$/);
  assert.notEqual(visitorKey, forgotten.visitorKey);
});

test("each stall charges once for delivery, and the order keeps what the buyer agreed to", async () => {
  const mug = await createProduct({ priceCents: 2000, stock: 9 });
  const vase = await createProduct({ priceCents: 4000, stock: 9 });
  const free = await createProduct({ priceCents: 500, stock: 9 });
  await setDelivery(mug, [{ ...toUnitedStates, freeFromCents: 5000 }, { ...toUnitedStates, place: "africa", priceCents: 100 }]);
  await setDelivery(vase, [{ ...toUnitedStates, place: "everywhere-else", priceCents: 850 }]);
  const buyer = await createBuyer([[mug, 2], [vase, 1], [free, 1]]);

  const quote = await cart.getDelivery({ userId: buyer.id }, "United States");
  assert.deepEqual(quote.stalls.map(({ priceCents, storeId }) => [storeId, priceCents]), [[mug.storeId, 600], [vase.storeId, 850], [free.storeId, 0]]);
  assert.deepEqual([quote.country, quote.totalCents], ["United States", 1450]);

  const session = await startCheckout(buyer);
  assert.equal(session.amountCents, 8500 + 1450);
  const { line_items } = stripe.sessions.get(session.sessionId);
  assert.equal(line_items.reduce((total, { price_data, quantity }) => total + price_data.unit_amount * quantity, 0), session.amountCents);
  assert.deepEqual(line_items.slice(3).map(({ price_data: { product_data, unit_amount } }) => [product_data.name, unit_amount]),
    [["Delivery from Store", 600], ["Delivery from Store", 850]]);

  // What a seller changes now is for the next buyer.
  await setDelivery(mug, [{ ...toUnitedStates, priceCents: 9900 }]);
  await payAndNotify(session);

  const [order] = await ordersOf(buyer);
  assert.deepEqual([order.subtotalCents, order.shippingCents, order.totalCents], [8500, 1450, 9950]);
  const deliveries = await db.orderDelivery.findMany({ where: { orderId: order.id }, orderBy: { priceCents: "asc" } });
  const { arrivesFrom, arrivesTo, sendBy } = quote.stalls[0];
  assert.deepEqual(deliveries.map((delivery) => [delivery.storeId, delivery.priceCents]), [[mug.storeId, 600], [vase.storeId, 850]]);
  assert.deepEqual([deliveries[0].sendBy, deliveries[0].arrivesFrom, deliveries[0].arrivesTo].map((day) => day.toISOString().slice(0, 10)), [sendBy, arrivesFrom, arrivesTo]);

  const [toBuyer] = emails.filter(({ kind }) => kind === "order-confirmation");
  assert.deepEqual([toBuyer.deliveryCents, toBuyer.totalCents, toBuyer.days.length], [1450, 9950, 2]);
  assert.deepEqual(emails.filter(({ kind }) => kind === "seller-new-order").map(({ deliveryCents, totalCents }) => [deliveryCents, totalCents]).sort((a, b) => b[1] - a[1]),
    [[850, 4850], [600, 4600], [0, 500]]);
});

test("delivery is free from the amount the seller chose, for a visitor too", async () => {
  const mug = await createProduct({ priceCents: 2500, stock: 9 });
  await setDelivery(mug, [{ ...toUnitedStates, freeFromCents: 5000 }]);

  assert.equal((await startVisitorCheckout(await addAsVisitor([mug, 1]))).amountCents, 3100);
  const visitor = await addAsVisitor([mug, 2]);
  assert.equal((await cart.getDelivery(visitor, "US")).totalCents, 0);
  const session = await startVisitorCheckout(visitor);
  assert.equal(session.amountCents, 5000);
  assert.equal(stripe.sessions.get(session.sessionId).line_items.length, 1);
  await payAndNotify(session);
  assert.equal((await visitorOrderFor(session)).shippingCents, 0);
});

test("nobody can pay for something that a stall doesn't deliver to their country", async () => {
  const mug = await createProduct({ stock: 3 });
  await setDelivery(mug, [{ ...toUnitedStates, place: "ET" }]);
  const buyer = await createBuyer([[mug, 1]]);

  assert.equal((await cart.getDelivery({ userId: buyer.id }, "US")).stalls[0].delivers, false);
  await assert.rejects(startCheckout(buyer), { status: 409, message: /Store doesn’t deliver to United States/ });
  assert.equal(await stockOf(mug), 3);
  assert.equal(stripe.sessions.size, 0);

  // Addresses saved before there was a list of countries can hold anything.
  await db.address.update({ where: { id: buyer.addressId }, data: { country: "Somewhere" } });
  await assert.rejects(startCheckout(buyer), { status: 409 });
  await db.address.update({ where: { id: buyer.addressId }, data: { country: "Ethiopia" } });
  assert.equal((await startCheckout(buyer)).amountCents, 1250 + 600);
});

test("a payment that was open before its stall charged for delivery still becomes an order", async () => {
  const mug = await createProduct({ stock: 3 });
  const buyer = await createBuyer([[mug, 1]]);
  const session = await startCheckout(buyer);
  const { checkoutSnapshot: { deliveries, ...older }, id } = await paymentOf(session);
  assert.deepEqual(deliveries, []);
  await db.payment.update({ where: { id }, data: { checkoutSnapshot: older } });
  await setDelivery(mug, [toUnitedStates]);

  await payAndNotify(session);
  const [order] = await ordersOf(buyer);
  assert.deepEqual([order.shippingCents, order.totalCents], [0, 1250]);
});

test("nobody pays another total, or gets another date, than their page shows", async () => {
  const mug = await createProduct({ priceCents: 2000, stock: 9 });
  await setDelivery(mug, [toUnitedStates]);
  const buyer = await createBuyer([[mug, 1]]);
  const { stalls: [{ arrivesTo }] } = await cart.getDelivery({ userId: buyer.id }, "US");
  const pay = (totalCents, ...arrivals) => checkout.createCheckoutSession(buyer.id, { addressId: buyer.addressId, expected: { totalCents, arrivals } });

  const forgotten = [];
  noCache.invalidate = async (userId) => forgotten.push(userId);
  await assert.rejects(pay(2000, arrivesTo), { status: 409, message: /has just changed/ });
  // Or their page would show the old total again, for as long as the cart is remembered.
  assert.deepEqual(forgotten, [buyer.id]);
  noCache.invalidate = async () => {};
  await assert.rejects(pay(2600, "2020-01-01"), { status: 409 });
  await assert.rejects(pay(2600), { status: 409 });
  assert.equal(stripe.sessions.size, 0);
  assert.equal(await stockOf(mug), 9);
  assert.equal((await pay(2600, arrivesTo)).amountCents, 2600);
});

test("a sale price is what the buyer pays and the stall gets, also when the sale ends during payment", async () => {
  const mug = await createProduct({ priceCents: 2000, stock: 9 });
  const shoe = await createShoe({ Black: 5, Red: 5 });
  await setDelivery(mug, [{ ...toUnitedStates, freeFromCents: 3500 }]);
  const buyer = await createBuyer([[mug, 2], [shoe, 1, shoe.Red]]);
  const put = (product, priceCents, startsAt, endsAt) => db.productSale.create({ data: { productId: product.id, priceCents, startsAt: inHours(startsAt), endsAt: inHours(endsAt) } });
  const pay = (totalCents) => checkout.createCheckoutSession(buyer.id, { addressId: buyer.addressId, expected: { totalCents, arrivals: [arrivesTo] } });
  const inHours = (hours) => new Date(Date.now() + hours * 3_600_000);
  const { stalls: [{ arrivesTo }] } = await cart.getDelivery({ userId: buyer.id }, "US");

  // One that has ended and one that still has to start change nothing. Red costs 5 dollars more than black, and keeps doing so.
  await put(mug, 100, -48, -24);
  await put(shoe, 100, 24, 48);
  assert.equal((await cart.getCartSummary({ userId: buyer.id })).totals.subtotalCents, 5500);
  await db.productSale.deleteMany({ where: { productId: { in: [mug.id, shoe.id] } } });
  const [sale] = [await put(mug, 1700, -1, 24), await put(shoe, 800, -1, 24)];

  const { items, totals } = await cart.getCartSummary({ userId: buyer.id });
  assert.deepEqual(items.map(({ pricing }) => [pricing.unitPriceCents, pricing.oldUnitPriceCents]), [[1700, 2000], [1300, null]]);
  assert.equal(totals.subtotalCents, 4700);
  // The mugs cost less than $35.00 now, so their delivery is not free.
  const code = await createCode({ storeId: mug.storeId });
  await assert.rejects(pay(5500), { status: 409, message: /has just changed/ });
  assert.equal((await cart.getDiscount({ userId: buyer.id }, code, "US")).cents, 340);
  const session = await pay(5300);
  assert.equal(stripe.sessions.get(session.sessionId).amount_total, 5300);

  await db.productSale.update({ where: { id: sale.id }, data: { endsAt: new Date() } });
  await payAndNotify(session);

  const [order] = await ordersOf(buyer);
  assert.deepEqual([order.subtotalCents, order.totalCents], [4700, 5300]);
  assert.deepEqual([mug, shoe].map((product) => orderItem(order, product)).map(({ feeCents, soldCents, unitPriceCents }) => [unitPriceCents, soldCents, feeCents]), [[1700, 3400, 340], [1300, 1300, 130]]);
});

test("each thing is sold with the fee of its category, as it is when the order is placed", async () => {
  const [mug, ring] = [await createProduct({ priceCents: 2000, stock: 9 }), await createProduct({ priceCents: 4000, stock: 9 })];
  const [{ id: jewellery }, { id: rings }] = [await db.category.create({ data: { name: "Jewellery", slug: randomUUID() } }), await db.category.create({ data: { name: "Rings", slug: randomUUID() } })];
  await db.category.update({ where: { id: rings }, data: { parentId: jewellery } });
  await db.product.update({ where: { id: ring.id }, data: { categoryId: rings } });
  const buyer = await createBuyer([[mug, 1], [ring, 1]]);

  try {
    await db.feeRate.createMany({ data: [{ basisPoints: 500 }, { categoryId: jewellery, basisPoints: 1225 }] });
    await payAndNotify(await startCheckout(buyer));
    const [order] = await ordersOf(buyer);
    const { feeCents, id: itemId } = orderItem(order, ring);
    assert.deepEqual([orderItem(order, mug).feeCents, feeCents], [100, 490]);
    assert.deepEqual([await owed(order.id, mug), await owed(order.id, ring)], [[[2000, 0, 100]], [[4000, 0, 490]]]);

    // What is sold already keeps its fee, also when some of the money goes back.
    await db.feeRate.updateMany({ data: { basisPoints: 3000 } });
    await giveBack(ring, order.id, { items: [{ itemId, amountCents: 2000, status: "PAID" }], leftCents: 4000 });
    assert.deepEqual((await owed(order.id, ring)).at(-1), [-2000, 0, -245]);
  } finally {
    await db.feeRate.deleteMany();
  }
});

test("a payment that takes days moves the delivery dates along, and not the price", async () => {
  const mug = await createProduct({ stock: 3 });
  await setDelivery(mug, [toUnitedStates]);
  const buyer = await createBuyer([[mug, 1]]);
  const session = await startCheckout(buyer);
  const { checkoutSnapshot: { deliveries: [agreed] }, id } = await paymentOf(session);
  await db.payment.update({ where: { id }, data: { createdAt: new Date(Date.now() - 14 * 86_400_000) } });

  await payAndNotify(session);
  const [order] = await ordersOf(buyer);
  const delivery = await db.orderDelivery.findFirstOrThrow({ where: { orderId: order.id } });
  assert.equal(delivery.priceCents, 600);
  // Two weeks are ten working days.
  assert.deepEqual([delivery.sendBy, delivery.arrivesFrom, delivery.arrivesTo], [agreed.sendBy, agreed.arrivesFrom, agreed.arrivesTo].map((day) => addWorkingDays(new Date(day), 10)));
});

test("two saves of delivery prices at once leave one whole list", async () => {
  const mug = await createProduct({ stock: 1 });
  const lists = ["ET", "US"].map((place) => ["europe", "africa", place].map((each) => ({ ...toUnitedStates, place: each })));

  await Promise.all(lists.map((rates) => setDelivery(mug, rates)));
  const saved = (await db.deliveryRate.findMany({ where: { storeId: mug.storeId } })).map(({ place }) => place).sort();
  assert.ok(lists.some((rates) => rates.map(({ place }) => place).sort().join() === saved.join()), saved.join());
});

test("a stall's code takes a part off its own things only, and that stall pays for it", async () => {
  const [mug, vase] = [await createProduct({ priceCents: 1999, stock: 9 }), await createProduct({ priceCents: 4000, stock: 9 })];
  await setDelivery(mug, [toUnitedStates]);
  const code = await createCode({ storeId: mug.storeId, amount: 15 });
  const buyer = await createBuyer([[mug, 3], [vase, 1]]);

  // 15% of $59.97 is $8.9955. People can type a code in small letters, and with spaces.
  const { amount, cents, kind, storeName } = await cart.getDiscount({ userId: buyer.id }, " " + code.toLowerCase() + " ", "US");
  assert.deepEqual([amount, cents, kind, storeName], [15, 900, "PERCENT", "Store"]);
  const session = await startCheckout(buyer, code.toLowerCase());
  assert.equal(session.amountCents, 5997 + 4000 + 600 - 900);
  assert.equal(stripe.sessions.get(session.sessionId).amount_total, session.amountCents);

  // Whatever happens to the code now, the buyer has agreed to this price.
  await db.discountCode.delete({ where: { code } });
  await payAndNotify(session);

  const [order] = await ordersOf(buyer);
  assert.deepEqual([order.subtotalCents, order.shippingCents, order.discountCents, order.totalCents], [9997, 600, 900, 9697]);
  assert.deepEqual([order.discountCode, order.discountStoreId], [code, mug.storeId]);
  // Ten percent of what is left of $59.97, and of $40.00.
  assert.deepEqual([mug, vase].map((product) => orderItem(order, product)).map(({ feeCents, soldCents }) => [soldCents, feeCents]), [[5097, 510], [4000, 400]]);

  // The buyer and the stall that pays for it see the discount. The other stall gets its full price and hears nothing about it.
  const discount = { cents: 900, code };
  assert.equal((await new OrdersService(prisma).getBuyerOrder(buyer.id, order.id)).discountCode, code);
  assert.deepEqual([(await sellerOrderOf(mug)).discount, (await sellerOrderOf(vase)).discount], [discount, null]);
  const sent = (kind) => emails.filter((email) => email.kind === kind).map((email) => [email.discount, email.totalCents]).sort((a, b) => b[1] - a[1]);
  assert.deepEqual([sent("order-confirmation"), sent("seller-new-order")], [[[discount, 9697]], [[discount, 5697], [undefined, 4000]]]);
});

test("a code of the marketplace counts for every stall, and none of them pays for it", async () => {
  const [mug, vase] = [await createProduct({ priceCents: 2000, stock: 9 }), await createProduct({ priceCents: 4000, stock: 9 })];
  await setDelivery(mug, [toUnitedStates]);
  await setDelivery(vase, [{ ...toUnitedStates, priceCents: 850 }]);
  const buyer = await createBuyer([[mug, 1], [vase, 1]]);

  assert.equal(await saved(buyer, await createCode(), "US"), 600);
  assert.equal(await saved(buyer, await createCode({ kind: "AMOUNT", amount: 500 }), "US"), 500);
  assert.equal(await saved(buyer, await createCode({ kind: "FREE_DELIVERY", amount: 0, storeId: vase.storeId }), "US"), 850);
  const code = await createCode({ kind: "FREE_DELIVERY", amount: 0 });
  assert.equal(await saved(buyer, code, "US"), 1450);
  // Before anyone has said where it goes, the code is fine and there is nothing to take off yet.
  assert.equal(await saved(buyer, code), 0);
  // And that nothing can be sent there isn't the same as free delivery.
  assert.equal(await saved(buyer, code, "FR"), 0);

  const session = await startCheckout(buyer, code);
  assert.equal(session.amountCents, 6000);
  await payAndNotify(session);
  const [order] = await ordersOf(buyer);
  assert.deepEqual([order.shippingCents, order.discountCents, order.totalCents, order.discountStoreId], [1450, 1450, 6000, null]);
  // The buyer paid nothing for delivery, and the stalls still get it.
  const earned = await db.orderDelivery.findMany({ where: { orderId: order.id }, orderBy: { earnedCents: "asc" } });
  assert.deepEqual(earned.map(({ earnedCents, paidCents }) => [earnedCents, paidCents]), [[600, 0], [850, 0]]);
});

test("a code that can't be used says why, and nobody is asked to pay the full price instead", async () => {
  const [mug, vase] = [await createProduct({ priceCents: 2000, stock: 9 }), await createProduct({ stock: 9 })];
  const buyer = await createBuyer([[mug, 1]]);
  const day = 86_400_000;
  const reasons = [
    ["NOSUCHCODE", /don’t know this code/],
    ["no\0such'code", /don’t know this code/],
    [await createCode({ startsAt: new Date(Date.now() + day) }), /can’t be used yet/],
    [await createCode({ endsAt: new Date(Date.now() - 1000) }), /has ended/],
    [await createCode({ storeId: vase.storeId }), /for things from Store, and your cart has none/],
    [await createCode({ minSpendCents: 2001 }), /works from \$20\.01\. Add \$0\.01 more/],
    [await createCode({ kind: "FREE_DELIVERY", amount: 0 }), /already free/],
    [await createCode({ kind: "AMOUNT", amount: 5000 }), /can’t take payments under \$0\.50/],
    [await createCode({ kind: "AMOUNT", amount: 1951 }), /can’t take payments under \$0\.50/]
  ];

  for (const [code, message] of reasons) {
    await assert.rejects(saved(buyer, code, "US"), { status: 409, message }, code);
    await assert.rejects(startCheckout(buyer, code), { status: 409, message }, code);
  }

  assert.equal(stripe.sessions.size, 0);
  assert.equal(await stockOf(mug), 9);
  assert.equal(await saved(buyer, await createCode({ kind: "AMOUNT", amount: 1950, minSpendCents: 2000, endsAt: new Date(Date.now() + day) }), "US"), 1950);
});

test("only one of the people who pay at the same moment gets the last use of a code", async () => {
  // Different things, so that only the code can bring them together.
  const products = await Promise.all(Array.from({ length: 4 }, () => createProduct({ stock: 5 })));
  const buyers = await Promise.all(products.map((product) => createBuyer([[product, 1]])));
  const code = await createCode({ maxUses: 1 });
  // Everyone has been told that the code is fine before anyone goes on.
  const { create } = stripe.checkout.sessions;
  let arrive;
  let waiting = 0;
  const everyone = new Promise((resolve) => (arrive = resolve));
  stripe.checkout.sessions.create = async (params) => {
    if (++waiting === buyers.length) arrive();
    await everyone;
    return create(params);
  };

  const results = await Promise.allSettled(buyers.map((buyer) => startCheckout(buyer, code)));

  assert.equal(waiting, buyers.length);
  const losers = results.flatMap(({ reason }, index) => (reason ? [{ message: reason.message, product: products[index] }] : []));
  assert.equal(losers.length, buyers.length - 1);
  for (const { message, product } of losers) {
    assert.match(message, /has been used up/);
    assert.equal(await stockOf(product), 5);
  }
  assert.equal([...stripe.sessions.values()].filter(({ status }) => status === "open").length, 1);
});

test("a use comes back when nobody pays, and an agreed price holds when the money comes late", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 9 });
  const [first, second] = [await createBuyer([[product, 1]]), await createBuyer([[product, 1]])];
  const code = await createCode({ maxUses: 1 });
  const session = await startCheckout(first, code);
  await assert.rejects(saved(second, code), { message: /used up/ });
  // Whoever comes back from the payment page still sees their own code.
  assert.equal(await saved(first, code), 200);

  await notify("checkout.session.expired", session.sessionId);
  const next = await startCheckout(second, code);
  await payAndNotify(next);
  await payAndNotify(session);

  assert.deepEqual((await Promise.all([first, second].map(ordersOf))).map(([{ totalCents }]) => totalCents), [1800, 1800]);
  assert.equal(stripe.refunded.length, 0);
});

test("a cancelled order gives the use of its code back", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 9 });
  const buyer = await createBuyer([[product, 1]]);
  const code = await createCode({ maxUses: 1, oncePerBuyer: true });
  await payAndNotify(await startCheckout(buyer, code));
  await db.cartItem.create({ data: { cartId: buyer.cartId, productId: product.id, quantity: 1 } });
  await assert.rejects(saved(buyer, code), { message: /used up/ });

  await db.order.updateMany({ where: { buyerId: buyer.id }, data: { status: "CANCELLED" } });
  assert.equal(await saved(buyer, code, "US"), 200);
});

test("a code for once per person knows them with and without their account", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 99 });
  const buyer = await createBuyer([[product, 1]]);
  const code = await createCode({ oncePerBuyer: true });
  const again = async () => db.cartItem.create({ data: { cartId: buyer.cartId, productId: product.id, quantity: 1 } });

  await payAndNotify(await startCheckout(buyer, code));
  await again();
  await assert.rejects(saved(buyer, code), { message: /already used this code/ });
  await assert.rejects(startCheckout(buyer, code), { message: /already used this code/ });
  await assert.rejects(startVisitorCheckout(await addAsVisitor([product, 1]), { discountCode: code, email: buyer.email }), { message: /already used this code/ });

  const email = "visitor-" + randomUUID() + "@example.invalid";
  await payAndNotify(await startVisitorCheckout(await addAsVisitor([product, 1]), { discountCode: code, email }));
  await assert.rejects(startVisitorCheckout(await addAsVisitor([product, 1]), { discountCode: code, email }), { message: /already used this code/ });
  // Then they make an account.
  await db.user.update({ where: { id: buyer.id }, data: { email } });
  await db.payment.updateMany({ where: { buyerId: buyer.id }, data: { discountCodeId: null } });
  await assert.rejects(saved(buyer, code), { message: /already used this code/ });
});

test("nobody gets a payment page that asks for another amount than we worked out", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 3 });
  const buyer = await createBuyer([[product, 1]]);
  stripe.surprise = 200;

  await assert.rejects(startCheckout(buyer, await createCode()), { status: 503 });

  assert.deepEqual([...stripe.sessions.values()].map(({ status }) => status), ["expired"]);
  assert.equal(await stockOf(product), 3);
  assert.equal(await db.payment.count({ where: { buyerId: buyer.id } }), 0);

  // Stripe can leave its total out. Without a code it takes nothing off, so that is no reason to refuse someone's money.
  stripe.surprise = null;
  await assert.rejects(startCheckout(buyer, await createCode()), { status: 503 });
  assert.equal((await startCheckout(buyer)).amountCents, 2000);
});

test("tax is a line of its own, and the order keeps what the buyer agreed to", async () => {
  const [mug, vase] = [await createProduct({ priceCents: 1999, stock: 9 }), await createProduct({ priceCents: 4000, stock: 9 })];
  await setDelivery(mug, [toUnitedStates]);
  await setTax({ country: "US", basisPoints: 1550, onDelivery: true }, { country: "ET", basisPoints: 1500, onDelivery: false });
  const buyer = await createBuyer([[mug, 3], [vase, 1]]);

  // 15.5% of $105.97 is $16.42535.
  const quote = await cart.getDelivery({ userId: buyer.id }, "United States");
  assert.deepEqual([quote.totalCents, quote.tax], [600, { basisPoints: 1550, cents: 1643 }]);
  assert.deepEqual((await cart.getDelivery({ userId: buyer.id }, "ET")).tax, { basisPoints: 1500, cents: 1500 });
  assert.equal((await cart.getDelivery({ userId: buyer.id }, "FR")).tax, null);

  const session = await startCheckout(buyer);
  assert.equal(session.amountCents, 9997 + 600 + 1643);
  const { amount_total, line_items } = stripe.sessions.get(session.sessionId);
  assert.equal(amount_total, session.amountCents);
  assert.deepEqual([line_items.at(-1).price_data.product_data.name, line_items.at(-1).price_data.unit_amount, line_items.length], ["Tax, 15.5%", 1643, 4]);

  // What an administrator changes now is for the next buyer.
  await setTax({ country: "US", basisPoints: 100, onDelivery: false });
  await payAndNotify(session);
  const [order] = await ordersOf(buyer);
  assert.deepEqual([order.subtotalCents, order.shippingCents, order.taxCents, order.taxBasisPoints, order.totalCents], [9997, 600, 1643, 1550, 12240]);
  assert.equal(stripe.refunded.length, 0);

  assert.equal((await new OrdersService(prisma).getBuyerOrder(buyer.id, order.id)).taxBasisPoints, 1550);
  assert.deepEqual(emails.filter(({ kind }) => kind === "order-confirmation").map(({ taxCents, totalCents }) => [taxCents, totalCents]), [[1643, 12240]]);
  // The marketplace keeps the tax, so it isn't in what a stall earns.
  assert.deepEqual(order.items.map(({ feeCents, soldCents }) => [soldCents, feeCents]).sort(), [[4000, 400], [5997, 600]]);
  assert.deepEqual(emails.filter(({ kind }) => kind === "seller-new-order").map(({ totalCents }) => totalCents).sort(), [4000, 6597]);
});

test("a discount makes the tax lower, by as much as the cart said", async () => {
  const mug = await createProduct({ priceCents: 5000, stock: 99 });
  await setDelivery(mug, [{ ...toUnitedStates, priceCents: 1000 }]);
  const codes = { items: await createCode({ kind: "AMOUNT", amount: 1000 }), delivery: await createCode({ kind: "FREE_DELIVERY", amount: 0 }) };

  for (const [onDelivery, code, taxCents] of [[false, "items", 400], [true, "items", 500], [false, "delivery", 500], [true, "delivery", 500]]) {
    await setTax({ country: "US", basisPoints: 1000, onDelivery });
    const buyer = await createBuyer([[mug, 1]]);
    assert.deepEqual((await cart.getDiscount({ userId: buyer.id }, codes[code], "US")).tax, { basisPoints: 1000, cents: taxCents });
    const session = await startCheckout(buyer, codes[code]);
    assert.equal(session.amountCents, 5000 + taxCents);
    await payAndNotify(session);
    const [order] = await ordersOf(buyer);
    assert.deepEqual([order.discountCents, order.taxCents, order.totalCents], [1000, taxCents, 5000 + taxCents], code + onDelivery);
  }
});

test("nobody pays a tax that their page didn't show, and a visitor pays the same as anyone", async () => {
  const mug = await createProduct({ priceCents: 2000, stock: 9 });
  const buyer = await createBuyer([[mug, 1]]);
  const pay = (totalCents) => checkout.createCheckoutSession(buyer.id, { addressId: buyer.addressId, expected: { totalCents, arrivals: [] } });
  await setTax({ country: "US", basisPoints: 800, onDelivery: false });

  await assert.rejects(pay(2000), { status: 409, message: /has just changed/ });
  assert.equal(stripe.sessions.size, 0);
  assert.equal(await stockOf(mug), 9);
  assert.equal((await pay(2160)).amountCents, 2160);

  const session = await startVisitorCheckout(await addAsVisitor([mug, 1]));
  await payAndNotify(session);
  const { taxBasisPoints, taxCents, totalCents } = await visitorOrderFor(session);
  assert.deepEqual([taxBasisPoints, taxCents, totalCents], [800, 160, 2160]);
  assert.equal((await startVisitorCheckout(await addAsVisitor([mug, 1]), { country: "FR" })).amountCents, 2000);
});

test("a payment that was open before there was a tax still becomes an order", async () => {
  const buyer = await createBuyer([[await createProduct({ priceCents: 2000, stock: 3 }), 1]]);
  const session = await startCheckout(buyer);
  await setTax({ country: "US", basisPoints: 1500, onDelivery: true });

  await payAndNotify(session);
  const [order] = await ordersOf(buyer);
  assert.deepEqual([order.taxCents, order.taxBasisPoints, order.totalCents], [0, null, 2000]);
  assert.equal(stripe.refunded.length, 0);
});

test("of the people who change the tax at the same moment, one gets it and the others are told", async () => {
  const lists = ["DE FR", "ET KE", "US CA", "JP KR", "BR AR"].map((pair) => pair.split(" ").map((country) => ({ country, basisPoints: 1000, onDelivery: true })));
  const { id } = await createAdmin();
  const taxRates = new TaxRatesService(prisma);

  const results = await Promise.allSettled(lists.map((rates) => taxRates.replace(id, { from: [], rates })));
  const [winner, ...others] = lists.filter((_, index) => results[index].status === "fulfilled");
  assert.deepEqual([results.filter(({ reason }) => reason?.status === 409).length, others.length], [4, 0]);
  assert.deepEqual(await db.taxRate.findMany({ orderBy: { country: "asc" } }), winner.sort((a, b) => a.country.localeCompare(b.country)));
});

test("a buyer cancels before it is sent: the money, the stock and the order change together", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  await setDelivery(product, [toUnitedStates]);
  const buyer = await createBuyer([[product, 2]]);
  const session = await startCheckout(buyer);
  await payAndNotify(session);
  const [{ id }] = await ordersOf(buyer);
  const orders = new OrdersService(prisma);
  const theirs = { id, buyerId: buyer.id };
  const [offer] = (await orders.getBuyerOrder(buyer.id, id)).cancellable;
  assert.deepEqual([offer.storeId, offer.amountCents], [product.storeId, 4600]);
  assert.equal(await stockOf(product), 3);

  await assert.rejects(refunds.cancel({ id, buyerId: (await createBuyer([])).id }, offer), { status: 404 });
  await assert.rejects(refunds.cancel(theirs, { ...offer, amountCents: 4000 }), { status: 409 });
  await assert.rejects(refunds.cancel(theirs, { ...offer, storeId: "another" }), { status: 404 });
  assert.equal(stripe.sent.length, 0);

  emails.length = 0;
  await refunds.cancel(theirs, offer);
  const order = await orders.getBuyerOrder(buyer.id, id);
  assert.deepEqual([order.status, order.items[0].sellerFulfillmentStatus, order.payment.status, order.cancellable], ["CANCELLED", "CANCELLED", "REFUNDED", []]);
  assert.deepEqual(order.refunds.map((refund) => [refund.amountCents, refund.decidedBy, refund.status]), [[4600, "BUYER", "SENT"]]);
  assert.equal(await stockOf(product), 5);
  assert.deepEqual(stripe.sent.map(({ amount, payment_intent }) => [amount, payment_intent]), [[4600, "pi_" + session.sessionId]]);
  assert.deepEqual(emails.map(({ amountCents, items, kind, to }) => [kind, to === buyer.email, amountCents, items.length]), [["order-refund", true, 4600, 1], ["seller-order-refund", false, 4600, 1]]);
  assert.equal(await db.auditLog.count({ where: { entityId: id, actorUserId: buyer.id, action: "ORDER_REFUND_BY_BUYER" } }), 1);

  // Nothing was sent, so it doesn't say so.
  await assert.rejects(refunds.cancel(theirs, offer), { status: 409, message: /has just changed/ });
  assert.equal(await stockOf(product), 5);
  assert.equal(stripe.sent.length, 1);
});

test("cancelling at one stall leaves the other alone, and together it is what was paid, to the cent", async () => {
  const pot = await createProduct({ priceCents: 3333, stock: 5 });
  const vase = await createProduct({ priceCents: 1999, stock: 5 });
  await setDelivery(pot, [toUnitedStates]);
  await setTax({ country: "US", basisPoints: 825, onDelivery: true });
  const buyer = await createBuyer([[pot, 1], [vase, 3]]);
  const session = await startCheckout(buyer, await createCode({ amount: 7 }));
  await payAndNotify(session);
  const [{ id, totalCents }] = await ordersOf(buyer);
  const orders = new OrdersService(prisma);
  const offers = (await orders.getBuyerOrder(buyer.id, id)).cancellable;
  assert.equal(offers.reduce((total, { amountCents }) => total + amountCents, 0), totalCents);
  const [first, second] = [pot, vase].map(({ storeId }) => offers.find((offer) => offer.storeId === storeId));
  // The marketplace gave the discount, so both stalls are owed their full price less the fee.
  assert.deepEqual([await owed(id, pot), await owed(id, vase)], [[[3333, 600, 333]], [[5997, 0, 600]]]);

  await refunds.cancel({ id, buyerId: buyer.id }, first);
  const half = await orders.getBuyerOrder(buyer.id, id);
  assert.deepEqual([half.status, half.payment.status, orderItem(half, vase).sellerFulfillmentStatus], ["PAID", "PAID", "PAID"]);
  assert.deepEqual([await stockOf(pot), await stockOf(vase)], [5, 2]);
  // The other stall reads nothing about it, and is still owed the same.
  assert.deepEqual((await sellerOrderOf(vase)).refunds, []);
  assert.deepEqual([await owed(id, pot), await owed(id, vase)], [[[3333, 600, 333], [-3333, -600, -333]], [[5997, 0, 600]]]);

  await refunds.cancel({ id, buyerId: buyer.id }, second);
  assert.equal((await paymentOf(session)).status, "REFUNDED");
  assert.equal(stripe.sent.reduce((total, { amount }) => total + amount, 0), stripe.sessions.get(session.sessionId).amount_total);
});

test("the things in an order stay in the same place when one of them changes", async () => {
  const [pot, vase] = await createTwoAtOneStall();
  const buyer = await createBuyer([[pot, 1], [vase, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const orders = new OrdersService(prisma);
  const sellerOrders = new SellerOrdersService(prisma, {});
  const [{ id, items }] = await ordersOf(buyer);
  const places = async () => {
    const [seller, page, { orders: [listed] }] = [await sellerOrders.getAll(await sellerOf(pot), {}), await orders.getBuyerOrder(buyer.id, id), await orders.listBuyerOrders(buyer.id)];
    return [seller.items, page.items, listed.previewItems].map((list) => list.map((item) => item.id));
  };
  // They were saved in one go, so only their ids say which one was first.
  const inOrder = items.map((item) => item.id).sort();
  assert.deepEqual(await places(), [inOrder, inOrder, inOrder]);

  // A change can put it behind the other one in the table. The database decides when, so this always does.
  const first = await db.orderItem.delete({ where: { id: inOrder[0] } });
  await db.orderItem.create({ data: first });
  assert.deepEqual(await places(), [inOrder, inOrder, inOrder]);
});

test("what was sent can't be cancelled, and the rest doesn't get its delivery back", async () => {
  const pot = await createProduct({ priceCents: 2000, stock: 5 });
  const vase = await db.product.create({ data: { ...pot, id: undefined, slug: randomUUID(), priceCents: 1000 } });
  await setDelivery(pot, [toUnitedStates]);
  const buyer = await createBuyer([[pot, 1], [vase, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [order] = await ordersOf(buyer);
  const theirs = { id: order.id, buyerId: buyer.id };
  await moveItem(pot, orderItem(order, pot), "SHIPPED");

  await assert.rejects(refunds.cancel(theirs, { storeId: pot.storeId, amountCents: 3600 }), { status: 409 });
  await refunds.cancel(theirs, { storeId: pot.storeId, amountCents: 1000 });
  const [after] = await ordersOf(buyer);
  assert.deepEqual([after.status, orderItem(after, pot).sellerFulfillmentStatus, orderItem(after, vase).sellerFulfillmentStatus], ["SHIPPED", "SHIPPED", "CANCELLED"]);
  await assert.rejects(refunds.cancel(theirs, { storeId: pot.storeId, amountCents: 2600 }), { message: /too late/ });

  // Only what they kept can be reviewed.
  const reviews = new BuyerReviewsService(prisma, new AuditLogsService(prisma, { log: () => {} }), {}, { create: async () => {} });
  const review = (product, rating, comment) => reviews.write(theirs, { itemId: orderItem(order, product).id, rating, comment, photoIds: [] });
  await assert.rejects(review(vase, 1, "Never came"), { status: 409 });
  await review(pot, 5, "Lovely");
});

test("when a buyer cancels while the seller sends it, only one of them gets their way", async () => {
  for (let run = 0; run < 8; run++) {
    const product = await createProduct({ priceCents: 2000, stock: 1 });
    const buyer = await createBuyer([[product, 1]]);
    await payAndNotify(await startCheckout(buyer));
    const [order] = await ordersOf(buyer);
    const sentBefore = stripe.sent.length;
    const cancel = () => refunds.cancel({ id: order.id, buyerId: buyer.id }, { storeId: product.storeId, amountCents: 2000 });
    const send = () => moveItem(product, order.items[0], "SHIPPED");
    const results = await Promise.allSettled(run % 2 ? [cancel(), send(), cancel()] : [send(), cancel(), cancel()]);

    assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
    assert.ok(results.every(({ reason }) => !reason || reason.status === 409));
    const [{ items: [item] }] = await ordersOf(buyer);
    const wasCancelled = item.sellerFulfillmentStatus === "CANCELLED";
    assert.deepEqual([stripe.sent.length - sentBefore, await stockOf(product)], wasCancelled ? [1, 1] : [0, 0]);
    assert.ok(wasCancelled || item.sellerFulfillmentStatus === "SHIPPED");
  }
});

test("a seller gives back a part and then the rest, and never more than was paid", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const other = await createProduct({ priceCents: 9000, stock: 5 });
  await setDelivery(product, [toUnitedStates]);
  const buyer = await createBuyer([[product, 1], [other, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [order] = await ordersOf(buyer);
  const itemId = orderItem(order, product).id;
  const part = (amountCents, more) => giveBack(product, order.id, { items: [{ itemId, amountCents, status: "PAID" }], leftCents: 2600, ...more });

  await assert.rejects(part(2001), { status: 409 });
  await assert.rejects(part(500, { deliveryCents: 601 }), { status: 409 });
  await assert.rejects(part(500, { leftCents: 2000 }), { status: 409 });
  await assert.rejects(part(0), { status: 400 });
  await assert.rejects(giveBack(product, order.id, { leftCents: 2600 }), { status: 400 });
  await assert.rejects(giveBack(product, order.id, { items: [{ itemId, amountCents: 900, status: "PAID" }, { itemId, amountCents: 900, status: "PAID" }], leftCents: 2600 }), { status: 400 });
  await assert.rejects(giveBack(product, order.id, { items: [{ itemId: orderItem(order, other).id, amountCents: 100 }], leftCents: 2600 }), { status: 404 });
  await assert.rejects(giveBack(await createProduct({ stock: 1 }), order.id, { leftCents: 0 }), { status: 404 });
  // They can't cancel all of it and keep the money for the delivery.
  await assert.rejects(part(2000, { deliveryCents: 599 }), { status: 400, message: /delivery money/ });
  await assert.rejects(refunds.giveBackAsSeller(buyer.id, order.id, { items: [], deliveryCents: 1, leftCents: 2600, reason: "Please" }), { status: 403 });
  assert.equal(stripe.sent.length, 0);

  // Pressing twice, or deciding at the same moment, gives it once.
  const presses = await Promise.allSettled([part(500), part(500), part(500)]);
  assert.deepEqual(presses.map(({ status }) => status).sort(), ["fulfilled", "rejected", "rejected"]);
  assert.deepEqual(stripe.sent.map(({ amount }) => amount), [500]);
  assert.deepEqual(await owed(order.id, product), [[2000, 600, 200], [-500, 0, -50]]);
  assert.equal(orderItem((await ordersOf(buyer))[0], product).sellerFulfillmentStatus, "PAID");

  // It was sent by now, so it stays with the buyer and doesn't go back on sale.
  await moveItem(product, orderItem(order, product), "SHIPPED");
  const rest = (status) => giveBack(product, order.id, { items: [{ itemId, amountCents: 1500, status }], deliveryCents: 600, leftCents: 2100, reason: "It broke on the way" });
  // Their page still promised that it would be cancelled.
  await assert.rejects(rest("PAID"), { status: 409 });
  await rest("SHIPPED");
  const [after] = await ordersOf(buyer);
  assert.deepEqual([orderItem(after, product).sellerFulfillmentStatus, after.status, await stockOf(product)], ["REFUNDED", "PAID", 4]);
  // Nothing is left, and we don't keep the fee either.
  assert.deepEqual((await owed(order.id, product)).slice(2), [[-1500, -600, -150]]);
  assert.deepEqual(await owed(order.id, other), [[9000, 0, 900]]);
  await assert.rejects(giveBack(product, order.id, { items: [{ itemId, amountCents: 1, status: "REFUNDED" }], leftCents: 0 }), { status: 409 });
});

test("a seller sees what went back at their own stall, and can't put it in the order again", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const other = await createProduct({ priceCents: 9000, stock: 5 });
  const buyer = await createBuyer([[product, 1], [other, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [order] = await ordersOf(buyer);
  const item = orderItem(order, product);
  assert.equal((await sellerOrderOf(product)).left.totalCents, 2000);
  await giveBack(product, order.id, { items: [{ itemId: item.id, amountCents: 2000, status: "PAID" }], leftCents: 2000 });

  const { left, refunds: seen } = await sellerOrderOf(product);
  assert.deepEqual([left.totalCents, seen.map(({ amountCents, reason }) => [amountCents, reason])], [0, [[2000, "We ran out"]]]);
  assert.deepEqual((await sellerOrderOf(other)).refunds, []);
  await assert.rejects(moveItem(product, item, "SHIPPED"), { status: 409 });
  // Cancelling something always gives the money back.
  await assert.rejects(moveItem(other, orderItem(order, other), "CANCELLED"), { status: 400 });
  await moveItem(other, orderItem(order, other), "DELIVERED");
  assert.equal((await ordersOf(buyer))[0].status, "DELIVERED");
});

test("an administrator only moves what is still on in an order", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const other = await createProduct({ priceCents: 9000, stock: 5 });
  const buyer = await createBuyer([[product, 1], [other, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [order] = await ordersOf(buyer);
  const adminOrders = new AdminOrdersService(prisma, { create: async () => {} });
  const cancel = (thing, amountCents) => giveBack(thing, order.id, { items: [{ itemId: orderItem(order, thing).id, amountCents, status: "PAID" }], leftCents: amountCents });
  for (const status of ["CANCELLED", "REFUNDED"]) await assert.rejects(adminOrders.updateStatus(order.id, buyer.id, { status }), { status: 400 });
  await cancel(product, 2000);
  await adminOrders.updateStatus(order.id, buyer.id, { status: "PROCESSING" });
  const [after] = await ordersOf(buyer);
  assert.deepEqual([orderItem(after, product).sellerFulfillmentStatus, orderItem(after, other).sellerFulfillmentStatus], ["CANCELLED", "PROCESSING"]);
  await adminOrders.updateStatus(order.id, buyer.id, { status: "PAID" });
  await cancel(other, 9000);
  await assert.rejects(adminOrders.updateStatus(order.id, buyer.id, { status: "DELIVERED" }), { status: 409 });
});

test("money that Stripe can't take yet stays owed, and is sent once", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [{ id }] = await ordersOf(buyer);
  stripe.refundsDown = true;
  await refundSender.send(await oweRefund(id, product));
  assert.deepEqual((await refundsFor(id)).map(({ attempts, status }) => [status, attempts]), [["OWED", 1]]);

  // Stripe took it, but its answer got lost, and a day later it has forgotten that we asked.
  Object.assign(stripe, { refundsDown: false, answerLost: true });
  await refundSender.sendOwed();
  assert.equal(stripe.sent.length, 0);
  await makeDue(id);
  await refundSender.sendOwed();
  assert.deepEqual([stripe.sent.length, (await refundsFor(id))[0].status], [1, "OWED"]);
  assert.deepEqual([...stripe.byKey.keys()], ["refund-" + (await refundsFor(id))[0].id]);
  stripe.byKey.clear();
  stripe.answerLost = false;
  await makeDue(id);
  await Promise.all([refundSender.sendOwed(), refundSender.sendOwed()]);
  const [sent] = await refundsFor(id);
  assert.deepEqual([sent.status, sent.providerRef, stripe.sent.length], ["SENT", stripe.sent[0].id, 1]);
});

test("a refund that the bank refuses is noticed, and old news doesn't undo the next try", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [{ id }] = await ordersOf(buyer);
  const refundId = await oweRefund(id, product);
  const statusOf = async () => (await refundsFor(id))[0].status;
  const tryAgain = async () => {
    await db.refund.update({ where: { id: refundId }, data: { status: "OWED", attemptedAt: null } });
    await refundSender.send(refundId);
  };
  await refundSender.send(refundId);
  assert.equal(await statusOf(), "SENT");
  const [first] = stripe.sent;
  Object.assign(first, { status: "failed" });
  await notifyAbout("refund.failed", first);
  assert.equal(await statusOf(), "FAILED");

  await tryAgain();
  assert.deepEqual([await statusOf(), stripe.sent.length], ["SENT", 2]);
  // With the first key, Stripe would only repeat its first answer.
  assert.ok(stripe.byKey.has(`refund-${refundId}-after-${first.id}`));
  // Stripe repeats old news under a new id.
  await notifyAbout("refund.updated", first);
  assert.equal(await statusOf(), "SENT");

  // Some banks say no at once.
  await refuseLast(stripe);
  assert.equal(await statusOf(), "FAILED");
  stripe.refundStatus = "failed";
  await tryAgain();
  assert.equal(await statusOf(), "FAILED");
  // When Stripe says that the money already went back, it can mean the refund that the bank refused.
  stripe.refunds.create = async () => { throw Object.assign(new Error("Already refunded"), { code: "charge_already_refunded" }); };
  await tryAgain();
  assert.equal(await statusOf(), "OWED");
});

test("an administrator settles a refund that the bank refused", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [{ id }] = await ordersOf(buyer);
  const admin = await createAdmin();
  const settle = (refundId, how) => refunds.settle(id, refundId, admin.id, how);
  await refunds.giveBack("ADMIN", { orderId: id, storeId: product.storeId, actorUserId: admin.id },
    { items: [{ itemId: (await ordersOf(buyer))[0].items[0].id, amountCents: 2000, status: "PAID" }], deliveryCents: 0, leftCents: 2000, reason: "The stall closed" });
  const [refund] = await refundsFor(id);
  await assert.rejects(settle(refund.id, "AGAIN"), { status: 409 });
  const stuck = async () => (await new AdminDashboardService(prisma).getStats()).stuckRefunds;
  const stuckBefore = await stuck();

  await refuseLast(stripe);
  assert.deepEqual([(await refundsFor(id))[0].status, await stuck()], ["FAILED", stuckBefore + 1]);
  // The buyer is still owed it, so nobody can give it a second time.
  assert.equal((await new AdminOrdersService(prisma, {}).getOne(id)).parts[0].left.totalCents, 0);

  await settle(refund.id, "AGAIN");
  assert.deepEqual([(await refundsFor(id))[0].status, stripe.sent.length], ["SENT", 2]);

  await refuseLast(stripe);
  await settle(refund.id, "ANOTHER_WAY");
  await assert.rejects(settle(refund.id, "AGAIN"), { status: 409 });
  assert.deepEqual([(await refundsFor(id))[0].status, stripe.sent.length], ["SENT", 2]);
});

test("an administrator settles a refund that Stripe keeps saying no to, but never during a try", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [{ id }] = await ordersOf(buyer);
  const admin = await createAdmin();
  const adminOrders = new AdminOrdersService(prisma, {});
  stripe.refundsDown = true;
  emails.length = 0;
  const { send } = refundSender;
  // Everyone hears about it before Stripe is asked, which can take a while.
  refundSender.send = async (refundId) => { assert.deepEqual(emails.map(({ kind }) => kind), ["order-refund", "seller-order-refund"]); await send.call(refundSender, refundId); };
  await refunds.cancel({ id, buyerId: buyer.id }, { storeId: product.storeId, amountCents: 2000 });
  delete refundSender.send;
  assert.equal((await ordersOf(buyer))[0].status, "CANCELLED");

  const [refund] = await refundsFor(id);
  const settle = (how) => refunds.settle(id, refund.id, admin.id, how);
  await makeDue(id);
  // Once is nothing special.
  await assert.rejects(settle("ANOTHER_WAY"), { status: 409 });
  assert.deepEqual((await adminOrders.getOne(id)).stuckRefundIds, []);
  for (let tries = 1; tries < 3; tries++) {
    await makeDue(id);
    await refundSender.sendOwed();
  }
  assert.deepEqual([(await refundsFor(id))[0].attempts, (await adminOrders.getOne(id)).stuckRefundIds], [3, [refund.id]]);
  await assert.rejects(settle("ANOTHER_WAY"), { status: 409, message: /still trying/ });
  await makeDue(id);
  await settle("ANOTHER_WAY");

  // The buyer has it, so it is never sent any more.
  stripe.refundsDown = false;
  await refundSender.sendOwed();
  assert.deepEqual([(await refundsFor(id))[0].status, stripe.sent.length], ["SENT", 0]);
});

test("a visitor cancels with the link from their email", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const visitor = await addAsVisitor([product, 1]);
  const session = await startVisitorCheckout(visitor);
  await payAndNotify(session);
  const { id, linkKey } = await visitorOrderFor(session);
  await assert.rejects(refunds.cancel({ linkKey: id }, { storeId: product.storeId, amountCents: 2000 }), { status: 404 });
  emails.length = 0;
  await refunds.cancel({ linkKey }, { storeId: product.storeId, amountCents: 2000 });

  assert.equal((await new OrdersService(prisma).getVisitorOrder(linkKey)).status, "CANCELLED");
  assert.deepEqual([emails[0].to, emails[0].linkKey], [contact.email, linkKey]);
  assert.ok(!JSON.stringify(emails[1]).includes(linkKey));
});

test("something that cost nothing can be cancelled, and older orders go by their price", async () => {
  const free = await createProduct({ priceCents: 1000, stock: 5 });
  const other = await createProduct({ priceCents: 2000, stock: 5 });
  const buyer = await createBuyer([[free, 1], [other, 1]]);
  await payAndNotify(await startCheckout(buyer, await createCode({ storeId: free.storeId, amount: 100 })));
  const [order] = await ordersOf(buyer);
  const theirs = { id: order.id, buyerId: buyer.id };
  await refunds.cancel(theirs, { storeId: free.storeId, amountCents: 0 });
  assert.deepEqual([orderItem((await ordersOf(buyer))[0], free).sellerFulfillmentStatus, await stockOf(free), stripe.sent.length], ["CANCELLED", 5, 0]);

  // Once it was sent, there is nothing to cancel and nothing to give back.
  const sentTo = await createBuyer([[free, 1]]);
  await payAndNotify(await startCheckout(sentTo));
  const [{ id: sentId, items: [gift] }] = await ordersOf(sentTo);
  await db.orderItem.update({ where: { id: gift.id }, data: { paidCents: 0, sellerFulfillmentStatus: "DELIVERED" } });
  await assert.rejects(giveBack(free, sentId, { items: [{ itemId: gift.id, amountCents: 0, status: "DELIVERED" }], leftCents: 0 }), { status: 400 });
  assert.equal((await ordersOf(sentTo))[0].items[0].sellerFulfillmentStatus, "DELIVERED");

  // From before we kept what was paid for each thing.
  await db.orderItem.updateMany({ where: { orderId: order.id }, data: { paidCents: null, soldCents: null, feeCents: null } });
  await db.balanceLine.deleteMany({ where: { orderId: order.id } });
  await refunds.cancel(theirs, { storeId: other.storeId, amountCents: 2000 });
  // Their seller was never owed anything here, so a refund doesn't make them owe us.
  assert.deepEqual(await owed(order.id, other), []);
  assert.deepEqual([stripe.sent.map(({ amount }) => amount), (await ordersOf(buyer))[0].status], [[2000], "CANCELLED"]);
});

test("what the shop earned is without the money that went back", async () => {
  const earned = async () => (await new AdminDashboardService(prisma).getStats()).revenue.totalPaidCents;
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const buyer = await createBuyer([[product, 1]]);
  const before = await earned();
  await payAndNotify(await startCheckout(buyer));
  assert.equal(await earned(), before + 2000);
  const [order] = await ordersOf(buyer);
  const part = (amountCents, leftCents) => giveBack(product, order.id, { items: [{ itemId: order.items[0].id, amountCents, status: "PAID" }], leftCents });
  await part(300, 2000);
  assert.equal(await earned(), before + 1700);
  await part(1700, 1700);
  assert.equal(await earned(), before);
});

test("a buyer asks to return something with photos, and the stall hears about it once", async () => {
  const cup = await createProduct({ priceCents: 1000, stock: 9 });
  await setDelivery(cup, [toUnitedStates]);
  const buyer = await createBuyer([[cup, 3]]);
  await payAndNotify(await startCheckout(buyer));
  const [{ id, items: [item] }] = await ordersOf(buyer);
  const orders = new OrdersService(prisma);
  const theirs = { id, buyerId: buyer.id };
  const seen = () => orders.getBuyerOrder(buyer.id, id);
  await assert.rejects(returns.addPhoto(theirs, "photo"), { status: 409 });
  assert.deepEqual((await seen()).returnable, []);
  await moveItem(cup, item, "DELIVERED");

  const [offer] = (await seen()).returnable;
  assert.deepEqual([offer.storeId, offer.items[0].amountsCents, offer.deliveryCents], [cup.storeId, [1000, 2000, 3000], 600]);
  const photo = await returns.addPhoto(theirs, "photo");
  const wish = { storeId: cup.storeId, items: [{ itemId: item.id, quantity: 2 }], reason: "FAULTY", note: "The glaze has a crack.", photoIds: [photo.id], amountCents: 2000 };
  await assert.rejects(returns.addPhoto({ ...theirs, buyerId: "another" }, "photo"), { status: 404 });
  await assert.rejects(returns.ask({ ...theirs, buyerId: "another" }, wish), { status: 404 });
  await assert.rejects(returns.ask(theirs, { ...wish, amountCents: 2600 }), { status: 409 });
  await assert.rejects(returns.ask(theirs, { ...wish, storeId: "another" }), { status: 409 });
  await assert.rejects(returns.ask(theirs, { ...wish, items: [{ itemId: item.id, quantity: 4 }] }), { status: 409 });
  await assert.rejects(returns.ask(theirs, { ...wish, photoIds: ["another"] }), { status: 400 });
  assert.equal(await db.orderReturn.count({ where: { orderId: id } }), 0);

  // Pressing twice asks once.
  emails.length = 0;
  const presses = await Promise.allSettled([returns.ask(theirs, wish), returns.ask(theirs, wish)]);
  assert.deepEqual(presses.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
  const order = await seen();
  assert.deepEqual(order.returns.map(({ amountCents, canAskForHelp, items, photos, stallPays, status }) => [status, items[0].quantity, amountCents, stallPays, photos, canAskForHelp]),
    [["ASKED", 2, 2000, true, [photo], false]]);
  assert.deepEqual(order.returnable[0].items[0].amountsCents, [1000]);
  assert.deepEqual(emails.map(({ kind, items, news, note }) => [kind, news, items.length, note]), [["seller-order-return", "ASKED", 1, "The glaze has a crack."]]);
  assert.match(emails[0].items[0], /^2 × /);
  assert.match(emails[0].to, /^maker-/);
  // Asking changes nothing else.
  assert.deepEqual([order.items[0].sellerFulfillmentStatus, await stockOf(cup), stripe.sent.length], ["DELIVERED", 6, 0]);

  // The photo belongs to that return now, and the last piece brings the delivery back with it.
  await assert.rejects(returns.ask(theirs, { ...wish, items: [{ itemId: item.id, quantity: 1 }], amountCents: 1600 }), { status: 400 });
  await returns.ask(theirs, { ...wish, items: [{ itemId: item.id, quantity: 1 }], photoIds: [], amountCents: 1600 });
  assert.deepEqual((await seen()).returnable, []);
});

test("a buyer who presses twice asks for a return once, also without a photo", async () => {
  for (let run = 0; run < 4; run++) {
    const { id, theirs, wish } = await arrive(await createProduct({ priceCents: 2000, stock: 5 }));
    const presses = await Promise.allSettled([returns.ask(theirs, wish), returns.ask(theirs, wish)]);
    assert.deepEqual([presses.map(({ status }) => status).sort(), await db.orderReturn.count({ where: { orderId: id } })], [["fulfilled", "rejected"], 1]);
  }
});

test("a return needs a paid order and its own photos, and has its limits", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const [{ id, theirs, wish }, other] = [await arrive(product), await arrive(product)];
  const photo = await returns.addPhoto(other.theirs, "photo");
  await assert.rejects(returns.ask(theirs, { ...wish, photoIds: [photo.id] }), { status: 400 });
  await db.orderReturnPhoto.createMany({ data: Array.from({ length: 39 }, () => ({ orderId: other.id, url: "https://photos.example.test/a.jpg", publicId: "a" })) });
  await assert.rejects(returns.addPhoto(other.theirs, "photo"), { status: 409, message: /too many photos/ });

  await db.payment.update({ where: { orderId: id }, data: { status: "PENDING" } });
  await assert.rejects(returns.ask(theirs, wish), { status: 409 });
  await db.payment.update({ where: { orderId: id }, data: { status: "PAID" } });

  for (let time = 0; time < 5; time++) {
    await returns.ask(theirs, wish);
    const { id: returnId } = await db.orderReturn.findFirstOrThrow({ where: { orderId: id, status: "ASKED" } });
    await assert.rejects(returns.withdraw(other.theirs, returnId), { status: 404 });
    await returns.withdraw(theirs, returnId);
  }

  await assert.rejects(returns.ask(theirs, wish), { status: 409, message: /too often/ });
  assert.equal(await db.orderReturn.count({ where: { orderId: other.id } }), 0);
});

test("a visitor asks for a return with the link from their email, for 30 days after it arrived", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const visitor = await addAsVisitor([product, 1]);
  const session = await startVisitorCheckout(visitor);
  await payAndNotify(session);
  const { id, linkKey } = await visitorOrderFor(session);
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: id } });
  const wish = { storeId: product.storeId, items: [{ itemId: item.id, quantity: 1 }], reason: "CHANGED_MIND", photoIds: [], amountCents: 2000 };
  await moveItem(product, item, "DELIVERED");
  await db.orderItem.update({ where: { id: item.id }, data: { deliveredAt: new Date(Date.now() - 31 * 86_400_000) } });

  await assert.rejects(returns.ask({ linkKey }, wish), { status: 409 });
  await db.orderItem.update({ where: { id: item.id }, data: { deliveredAt: new Date(Date.now() - 30 * 86_400_000) } });
  await assert.rejects(returns.ask({ linkKey: linkKey + "x" }, wish), { status: 404 });
  await returns.ask({ linkKey }, wish);
  assert.deepEqual((await new OrdersService(prisma).getVisitorOrder(linkKey)).returns.map(({ stallPays, status }) => [status, stallPays]), [["ASKED", false]]);
});

test("a stall says where to send it, the buyer sends it, and each hears about the other", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const { buyer, id, theirs, wish } = await arrive(product);
  const seller = await sellerOf(product);
  const answer = { how: "SEND_BACK", status: "ASKED", text: "Bole Road 14, Addis Ababa" };
  const now = async () => (await new OrdersService(prisma).getBuyerOrder(buyer.id, id)).returns[0];
  await returns.ask(theirs, wish);
  const { id: returnId } = await now();
  const list = () => returns.listForSeller(seller);
  assert.deepEqual((await list()).returns.map(({ answers, orderId, status }) => [status, orderId, answers]), [["ASKED", id, ["SEND_BACK", "GIVE_BACK", "REFUSE"]]]);
  assert.equal((await list()).sendBackTo, null);
  assert.deepEqual((await returns.listForSeller(await sellerOf(await createProduct({ stock: 1 })))).returns, []);

  await assert.rejects(returns.sendBack(theirs, returnId, {}), { status: 409 });
  await assert.rejects(returns.answerAsSeller(await sellerOf(await createProduct({ stock: 1 })), returnId, answer), { status: 404 });
  await assert.rejects(returns.answerAsSeller(buyer.id, returnId, answer), { status: 403 });
  await assert.rejects(returns.answerAsSeller(seller, returnId, { ...answer, status: "SENT" }), { status: 409 });
  emails.length = 0;
  await returns.answerAsSeller(seller, returnId, answer);
  await assert.rejects(returns.answerAsSeller(seller, returnId, answer), { status: 409 });
  assert.deepEqual([(await now()).status, (await now()).answer, (await list()).sendBackTo], ["ACCEPTED", answer.text, answer.text]);

  await assert.rejects(returns.sendBack({ ...theirs, buyerId: seller }, returnId, {}), { status: 404 });
  await returns.sendBack(theirs, returnId, { courier: "dhl", trackingNumber: "JD 1" });
  await returns.sendBack(theirs, returnId, { courier: "DHL", trackingNumber: "JD2" });
  const sent = await now();
  assert.deepEqual([sent.status, sent.courier, sent.trackingNumber, sent.trackingPage.includes("JD2")], ["SENT", "DHL", "JD2", true]);
  await assert.rejects(returns.withdraw(theirs, returnId), { status: 409 });
  // Correcting the number doesn't tell the stall twice.
  assert.deepEqual(emails.map(({ kind, news, parcel, to }) => [kind, news, parcel, to === buyer.email]),
    [["order-return", "ACCEPTED", undefined, true], ["seller-order-return", "SENT", "DHL, tracking number JD 1", false]]);
  assert.deepEqual([await stockOf(product), stripe.sent.length], [4, 0]);
});

test("a buyer who keeps it after all can ask again, but not without end", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const { id, theirs, wish } = await arrive(product);

  for (let time = 0; time < 5; time++) {
    await returns.ask(theirs, wish);
    await returns.withdraw(theirs, (await db.orderReturn.findFirstOrThrow({ where: { orderId: id, status: "ASKED" } })).id);
  }

  await assert.rejects(returns.ask(theirs, wish), { status: 409, message: /too often/ });
  assert.deepEqual((await new OrdersService(prisma).getBuyerOrder(theirs.buyerId, id)).returns, []);
});

test("when a buyer keeps it while the stall answers, only one of them gets their way", async () => {
  for (let run = 0; run < 6; run++) {
    const product = await createProduct({ priceCents: 2000, stock: 5 });
    const { id, theirs, wish } = await arrive(product);
    const seller = await sellerOf(product);
    await returns.ask(theirs, wish);
    const { id: returnId } = await db.orderReturn.findFirstOrThrow({ where: { orderId: id } });
    const steps = [() => returns.withdraw(theirs, returnId), () => returns.answerAsSeller(seller, returnId, { how: "REFUSE", status: "ASKED", text: "It was used" })];
    const results = await Promise.allSettled((run % 2 ? steps.reverse() : steps).map((step) => step()));

    assert.deepEqual(results.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
    assert.equal(results.find(({ reason }) => reason).reason.status, 409);
  }
});

test("money for one thing never makes up for another", async () => {
  // Two cups that come back one by one, and then a bowl and a mug.
  const cup = await createProduct({ priceCents: 1000, stock: 9 });
  await setDelivery(cup, [toUnitedStates]);
  const [bowl, mug] = await createTwoAtOneStall();

  for (const [things, asks] of [[[[cup, 2]], [[cup, 1000], [cup, 1600]]], [[[bowl, 1], [mug, 1]], [[bowl, 2000], [mug, 2600]]]]) {
    const buyer = await createBuyer(things);
    await payAndNotify(await startCheckout(buyer));
    const [order] = await ordersOf(buyer);
    const { id } = order, theirs = { id, buyerId: buyer.id }, storeId = things[0][0].storeId;
    await db.orderItem.updateMany({ where: { orderId: id }, data: { sellerFulfillmentStatus: "DELIVERED", sentAt: new Date(), deliveredAt: new Date() } });
    for (const [product, amountCents] of asks) await returns.ask(theirs, { storeId, items: [{ itemId: orderItem(order, product).id, quantity: 1 }], reason: "FAULTY", photoIds: [], amountCents });
    const seen = async () => (await new OrdersService(prisma).getBuyerOrder(buyer.id, id)).returns;
    const [first, second] = await seen();
    const pay = async (returnId, lines, deliveryCents = 0) => {
      const { items, left } = (await new AdminOrdersService(prisma).getOne(id)).parts.map(({ left }) => ({ left, items: lines.map(([product, amountCents]) => ({ itemId: orderItem(order, product).id, amountCents, status: "DELIVERED" })) }))[0];
      await giveBack(things[0][0], id, { items, deliveryCents, leftCents: left.totalCents, endsReturn: { returnId, restock: false } });
    };
    const missing = async () => (await seen()).map(({ canAskForHelp, missing, refundCents, status }) => [status, refundCents, missing.items[0].amountCents, missing.deliveryCents, canAskForHelp]);

    if (asks[0][0] === asks[1][0]) {
      await pay(second.id, [[cup, 1000]]);
      // What is missing is the delivery, and not the money of the other cup.
      assert.deepEqual(await missing(), [["ASKED", 0, 1000, 0, false], ["REFUNDED", 1000, 0, 600, true]]);
      await returns.askForHelp(theirs, second.id, "They kept the delivery");
      // The stall can still make it right.
      await pay(second.id, [], 600);
      await pay(first.id, [[cup, 1000]]);
      assert.deepEqual((await seen()).map(({ helpAskedAt, refundCents, status }) => [status, refundCents, helpAskedAt]), [["REFUNDED", 1000, null], ["REFUNDED", 1600, null]]);
    } else {
      await pay(first.id, [[bowl, 500], [mug, 2000]], 600);
      assert.deepEqual((await missing()).map((one) => one.slice(0, 3)), [["REFUNDED", 1100, 1500], ["REFUNDED", 0, 0]]);
      assert.deepEqual((await seen()).map(({ canAskForHelp }) => canAskForHelp), [true, false]);
    }
  }
});

test("a buyer who keeps something after all doesn't get the first delivery back", async () => {
  const [bowl, mug] = await createTwoAtOneStall(), cup = await createProduct({ priceCents: 1000, stock: 5 });
  await setDelivery(cup, [toUnitedStates]);
  const buyer = await createBuyer([[bowl, 1], [mug, 1], [cup, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [order] = await ordersOf(buyer);
  const theirs = { id: order.id, buyerId: buyer.id };
  await db.orderItem.updateMany({ where: { orderId: order.id }, data: { sellerFulfillmentStatus: "DELIVERED", sentAt: new Date(), deliveredAt: new Date() } });
  const ask = (product, amountCents) => returns.ask(theirs, { storeId: product.storeId, items: [{ itemId: orderItem(order, product).id, quantity: 1 }], reason: "FAULTY", photoIds: [], amountCents });
  const amounts = async () => (await new OrdersService(prisma).getBuyerOrder(buyer.id, order.id)).returns.filter(({ status }) => status === "ASKED").map(({ amountCents }) => amountCents).sort();
  await ask(bowl, 2000);
  await ask(mug, 2600);
  await ask(cup, 1600);
  assert.deepEqual(await amounts(), [1600, 2000, 2600]);
  await returns.withdraw(theirs, (await db.orderReturn.findFirstOrThrow({ where: { orderId: order.id, deliveryCents: 0 } })).id);
  // The cup is from another stall, so that delivery still comes back.
  assert.deepEqual(await amounts(), [1600, 2000]);
  // They can still change their mind, and then they keep nothing.
  await ask(bowl, 2600);
  assert.deepEqual(await amounts(), [1600, 2000, 2600]);
});

test("the money ends a return, and what came back goes on sale only when the stall says so", async () => {
  const cup = await createProduct({ priceCents: 1000, stock: 9 });
  const buyer = await createBuyer([[cup, 3]]);
  await payAndNotify(await startCheckout(buyer));
  const [{ id, items: [{ id: itemId }] }] = await ordersOf(buyer);
  await moveItem(cup, { id: itemId, orderId: id }, "DELIVERED");
  const theirs = { id, buyerId: buyer.id };
  const seen = () => new OrdersService(prisma).getBuyerOrder(buyer.id, id);
  await returns.ask(theirs, { storeId: cup.storeId, items: [{ itemId, quantity: 2 }], reason: "FAULTY", photoIds: [], amountCents: 2000 });
  const [{ id: returnId }] = (await seen()).returns;
  const pay = (amountCents, leftCents, restock, more) => giveBack(cup, id, { items: [{ itemId, amountCents, status: "DELIVERED" }], leftCents, reason: "Thanks for sending it back", endsReturn: { returnId, restock }, ...more });

  // The buyer still has it, so it can't be on sale.
  await assert.rejects(pay(2000, 3000, true), { status: 409, message: /still has it/ });
  await assert.rejects(giveBack(await createProduct({ stock: 1 }), id, { leftCents: 0, endsReturn: { returnId, restock: false } }), { status: 404 });
  assert.deepEqual([await db.refund.count({ where: { orderId: id } }), (await seen()).returns[0].status, await stockOf(cup)], [0, "ASKED", 6]);

  await returns.answerAsSeller(await sellerOf(cup), returnId, { how: "SEND_BACK", status: "ASKED", text: "Bole Road 14, Addis Ababa" });
  await returns.sendBack(theirs, returnId, {});
  const presses = await Promise.allSettled([pay(2000, 3000, true), pay(2000, 3000, true)]);
  assert.deepEqual(presses.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
  const order = await seen();
  assert.deepEqual([order.returns[0].status, order.returns[0].refundCents, order.returns[0].canAskForHelp], ["REFUNDED", 2000, false]);
  assert.deepEqual([order.refunds.map(({ amountCents }) => amountCents), await stockOf(cup), order.items[0].sellerFulfillmentStatus], [[2000], 8, "DELIVERED"]);
  assert.deepEqual((await db.inventoryLog.findMany({ where: { productId: cup.id, reason: "ORDER_ITEM_RETURNED" } })).map(({ change }) => change), [2]);
  // The third piece is still the buyer's to return.
  assert.deepEqual(order.returnable[0].items[0].amountsCents, [1000]);
  await assert.rejects(pay(1000, 1000, true), { status: 409, message: /just changed/ });
});

test("a stall can give the money back at once, and a return without anything left to pay back ends by itself", async () => {
  const [kept, forgotten] = [await createProduct({ priceCents: 2000, stock: 5 }), await createProduct({ priceCents: 2000, stock: 5 })];

  for (const [product, names] of [[kept, true], [forgotten, false]]) {
    const { id, itemId, theirs, wish } = await arrive(product, "FAULTY");
    await returns.ask(theirs, wish);
    const { id: returnId } = await db.orderReturn.findFirstOrThrow({ where: { orderId: id } });
    await giveBack(product, id, { items: [{ itemId, amountCents: 2000, status: "DELIVERED" }], leftCents: 2000, ...(names && { endsReturn: { returnId, restock: false } }) });
    const { returnable, returns: [one] } = await new OrdersService(prisma).getBuyerOrder(theirs.buyerId, id);
    assert.deepEqual([one.status, one.answer, one.canAskForHelp, returnable, await stockOf(product)], ["REFUNDED", null, false, [], 4]);
    await assert.rejects(returns.withdraw(theirs, returnId), { status: 409 });
  }
});

test("a buyer who keeps it while the stall pays gets one or the other", async () => {
  for (let run = 0; run < 6; run++) {
    const product = await createProduct({ priceCents: 2000, stock: 5 });
    const { id, itemId, theirs, wish } = await arrive(product);
    await returns.ask(theirs, wish);
    const { id: returnId } = await db.orderReturn.findFirstOrThrow({ where: { orderId: id } });
    const steps = [() => returns.withdraw(theirs, returnId), () => giveBack(product, id, { items: [{ itemId, amountCents: 2000, status: "DELIVERED" }], leftCents: 2000, endsReturn: { returnId, missingCents: 2000, restock: false } })];
    const results = await Promise.allSettled((run % 2 ? steps.reverse() : steps).map((step) => step()));

    assert.deepEqual(results.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
    const { status } = await db.orderReturn.findUniqueOrThrow({ where: { id: returnId } });
    assert.equal(await db.refund.count({ where: { orderId: id } }), status === "REFUNDED" ? 1 : 0);
  }
});

test("what a buyer returns stays sent, so it can't go on sale twice", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const { id, itemId, theirs, wish } = await arrive(product);
  const admin = await createBuyer([]);
  const [adminOrders, item] = [new AdminOrdersService(prisma, { create: async () => {} }), { id: itemId, orderId: id }];
  await returns.ask(theirs, wish);
  const { id: returnId } = await db.orderReturn.findFirstOrThrow({ where: { orderId: id } });

  for (const status of ["PAID", "PROCESSING"]) {
    await assert.rejects(moveItem(product, item, status), { status: 409, message: /asked to return/ });
    await assert.rejects(adminOrders.updateStatus(id, admin.id, { status }), { status: 409, message: /asked to return/ });
  }

  await moveItem(product, item, "SHIPPED");
  await moveItem(product, item, "DELIVERED");
  await returns.withdraw(theirs, returnId);
  await moveItem(product, item, "PROCESSING");
  assert.equal(await stockOf(product), 4);
});

test("when a stall says no, the buyer can ask the marketplace, which has the last word", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  await setDelivery(product, [toUnitedStates]);
  const { buyer, id, itemId, theirs, wish } = await arrive(product, "FAULTY");
  const [seller, admin] = [await sellerOf(product), await createBuyer([])];
  const adminOrders = new AdminOrdersService(prisma);
  const seen = async () => (await adminOrders.getOne(id)).returns[0];
  const waiting = async () => [(await new AdminDashboardService(prisma).getStats()).waitingReturns, (await adminOrders.getAll({ returns: "waiting", search: (await ordersOf(buyer))[0].orderNumber })).total];
  const [before] = await waiting();
  await returns.ask(theirs, wish);
  const { id: returnId } = await seen();
  const decide = (how, status, text) => returns.answer("ADMIN", { actorUserId: admin.id }, returnId, { how, status, text });
  assert.deepEqual([(await seen()).answers, (await seen()).needsUs], [["SEND_BACK", "GIVE_BACK", "REFUSE"], false]);

  await assert.rejects(returns.askForHelp(theirs, returnId, "They never answer"), { status: 409 });
  await returns.answerAsSeller(seller, returnId, { how: "REFUSE", status: "ASKED", text: "It was used" });
  await assert.rejects(returns.askForHelp({ id, buyerId: seller }, returnId, "Not mine"), { status: 404 });
  assert.deepEqual(await waiting(), [before, 0]);
  await returns.askForHelp(theirs, returnId, "It was broken in the box");
  await assert.rejects(returns.askForHelp(theirs, returnId, "Again"), { status: 409 });
  assert.deepEqual([await waiting(), (await seen()).needsUs, (await seen()).helpNote], [[before + 1, 1], true, "It was broken in the box"]);
  // That note is not for the stall.
  assert.doesNotMatch(JSON.stringify(await returns.listForSeller(seller)), /broken in the box/);

  emails.length = 0;
  await decide("SEND_BACK", "REFUSED", "Bole Road 14, Addis Ababa");
  assert.deepEqual(emails.map(({ answer, by, kind, news, stallPays }) => [kind, by, news, answer, stallPays]),
    [["order-return", "ADMIN", "ACCEPTED", "Bole Road 14, Addis Ababa", true], ["seller-order-return", undefined, "ACCEPTED", "Bole Road 14, Addis Ababa", true]]);
  assert.deepEqual([(await seen()).status, (await seen()).sendBackTo, await waiting()], ["ACCEPTED", null, [before, 0]]);
  // The stall can't undo that.
  await assert.rejects(returns.answerAsSeller(seller, returnId, { how: "REFUSE", status: "ACCEPTED", text: "Still no" }), { status: 409 });
  await returns.sendBack(theirs, returnId, {});
  const pay = (amountCents, leftCents, status) => ({ items: [{ itemId, amountCents, status }], deliveryCents: 0, leftCents, reason: "It came back", endsReturn: { returnId, restock: false } });
  // Someone who asked before doesn't have to ask again when they get less than promised.
  await giveBack(product, id, pay(500, 2600, "DELIVERED"));
  assert.deepEqual([(await seen()).status, (await seen()).refundCents, (await seen()).needsUs], ["REFUNDED", 500, true]);
  // The rest settles it, also when the stall doesn't say what it is for.
  await giveBack(product, id, { ...pay(1500, 2100, "DELIVERED"), deliveryCents: 600, endsReturn: undefined });
  assert.deepEqual([(await seen()).status, (await seen()).refundCents, (await seen()).needsUs, (await seen()).answers], ["REFUNDED", 2600, false, []]);
});

test("the marketplace adds what a stall kept, or says that it was enough", async () => {
  for (const enough of [false, true]) {
    const product = await createProduct({ priceCents: 2000, stock: 5 });
    const { id, itemId, theirs, wish } = await arrive(product);
    const admin = await createBuyer([]);
    const seen = async () => (await new OrdersService(prisma).getBuyerOrder(theirs.buyerId, id)).returns[0];
    await returns.ask(theirs, wish);
    const { id: returnId } = await seen();
    const pay = (amountCents, leftCents) => ({ items: [{ itemId, amountCents, status: "DELIVERED" }], deliveryCents: 0, leftCents, reason: "It came back", endsReturn: { returnId, restock: false } });
    await giveBack(product, id, pay(500, 2000));
    assert.deepEqual([(await seen()).status, (await seen()).canAskForHelp], ["REFUNDED", true]);
    await returns.askForHelp(theirs, returnId, "They promised me 20 dollars");
    emails.length = 0;

    if (enough) {
      await returns.answer("ADMIN", { actorUserId: admin.id }, returnId, { how: "REFUSE", status: "REFUNDED", text: "It came back used" });
      assert.deepEqual(emails.map(({ kind, news }) => [kind, news]), [["order-return", "NO_MORE"], ["seller-order-return", "NO_MORE"]]);
    } else {
      const giveBackAsAdmin = async (choice) => refunds.giveBack("ADMIN", { orderId: id, storeId: product.storeId, actorUserId: admin.id }, await asShown(id, choice));
      // The stall already decided whether it goes on sale again.
      await db.orderReturn.update({ where: { id: returnId }, data: { sentAt: new Date() } });
      await assert.rejects(giveBackAsAdmin({ ...pay(1500, 1500), endsReturn: { returnId, restock: true } }), { status: 409 });
      await giveBackAsAdmin(pay(1500, 1500));
    }

    const { canAskForHelp, refundCents, status } = await seen();
    assert.deepEqual([status, refundCents, canAskForHelp], ["REFUNDED", enough ? 500 : 2000, false]);
  }
});

test("a stall that changes its mind and pays leaves nothing for the marketplace to look at", async () => {
  for (const names of [true, false]) {
    const product = await createProduct({ priceCents: 2000, stock: 5 });
    const { id, itemId, theirs, wish } = await arrive(product);
    await returns.ask(theirs, wish);
    const seen = async () => (await new AdminOrdersService(prisma).getOne(id)).returns[0];
    const { id: returnId } = await seen();
    await returns.answerAsSeller(await sellerOf(product), returnId, { how: "REFUSE", status: "ASKED", text: "It was used" });
    await returns.askForHelp(theirs, returnId, "It was not used");
    await giveBack(product, id, { items: [{ itemId, amountCents: 2000, status: "DELIVERED" }], leftCents: 2000, ...(names && { endsReturn: { returnId, restock: false } }) });
    const { answer, answers, canAskForHelp, needsUs, refundCents, status } = await seen();
    assert.deepEqual([status, refundCents, answer, answers, needsUs, canAskForHelp], ["REFUNDED", 2000, null, [], false, false]);
  }
});

test("money for one return leaves another alone while its buyer is still owed the delivery", async () => {
  const [bowl, mug] = await createTwoAtOneStall();

  for (const names of [true, false]) {
    const buyer = await createBuyer([[bowl, 1], [mug, 1]]);
    await payAndNotify(await startCheckout(buyer));
    const [order] = await ordersOf(buyer);
    const { id } = order, theirs = { id, buyerId: buyer.id }, [bowlId, mugId] = [bowl, mug].map((product) => orderItem(order, product).id);
    await db.orderItem.updateMany({ where: { orderId: id }, data: { sellerFulfillmentStatus: "DELIVERED", sentAt: new Date(), deliveredAt: new Date() } });
    const seen = async () => (await new AdminOrdersService(prisma).getOne(id)).returns;
    const pay = (itemId, amountCents, leftCents, returnId) => giveBack(bowl, id, { items: itemId ? [{ itemId, amountCents, status: "DELIVERED" }] : [], deliveryCents: itemId ? 0 : amountCents, leftCents, ...(returnId && { endsReturn: { returnId, restock: false } }) });
    await returns.ask(theirs, { storeId: bowl.storeId, items: [{ itemId: bowlId, quantity: 1 }], reason: "CHANGED_MIND", photoIds: [], amountCents: 2000 });
    await returns.ask(theirs, { storeId: bowl.storeId, items: [{ itemId: mugId, quantity: 1 }], reason: "FAULTY", photoIds: [], amountCents: 2600 });
    const [first, second] = await seen();

    if (names) {
      // The buyer doesn't agree with the stall, and that has to stay so when someone settles the other one.
      await pay(mugId, 2000, 4600, second.id);
      await returns.askForHelp(theirs, second.id, "They kept the delivery");
      await pay(bowlId, 2000, 2600, first.id);
      const [, { helpAskedAt, needsUs, refundCents }] = await seen();
      assert.deepEqual([Boolean(helpAskedAt), needsUs, refundCents], [true, true, 2000]);
    } else {
      // The stall forgets to say what the money is for, and forgets the delivery too.
      await giveBack(bowl, id, { items: [bowlId, mugId].map((itemId) => ({ itemId, amountCents: 2000, status: "DELIVERED" })), leftCents: 4600 });
      assert.deepEqual((await seen()).map(({ amountCents, status }) => [status, amountCents]), [["REFUNDED", 2000], ["ASKED", 600]]);
    }

    await pay(null, 600, 600);
    assert.equal((await refundsFor(id)).at(-1).returnId, second.id);
    assert.deepEqual((await seen()).map(({ canAskForHelp, needsUs, status }) => [status, needsUs, canAskForHelp]), [["REFUNDED", false, false], ["REFUNDED", false, false]]);
  }
});

test("once a buyer keeps something, a return that only waited for the delivery ends", async () => {
  const [bowl, mug] = await createTwoAtOneStall();
  const admin = await createBuyer([]);

  for (const from of ["SENT", "REFUSED", "REFUNDED", "PAID BY THE MARKETPLACE"]) {
    const buyer = await createBuyer([[bowl, 1], [mug, 1]]);
    await payAndNotify(await startCheckout(buyer));
    const [order] = await ordersOf(buyer);
    const { id } = order, theirs = { id, buyerId: buyer.id }, [bowlId, mugId] = [bowl, mug].map((product) => orderItem(order, product).id);
    await db.orderItem.updateMany({ where: { orderId: id }, data: { sellerFulfillmentStatus: "DELIVERED", sentAt: new Date(), deliveredAt: new Date() } });
    await returns.ask(theirs, { storeId: bowl.storeId, items: [{ itemId: bowlId, quantity: 1 }], reason: "CHANGED_MIND", photoIds: [], amountCents: 2000 });
    await returns.ask(theirs, { storeId: bowl.storeId, items: [{ itemId: mugId, quantity: 1 }], reason: "FAULTY", photoIds: [], amountCents: 2600 });
    const seen = async () => (await new AdminOrdersService(prisma).getOne(id)).returns;
    const [first, second] = await seen();

    if (from === "PAID BY THE MARKETPLACE") {
      await refunds.giveBack("ADMIN", { orderId: id, storeId: bowl.storeId, actorUserId: admin.id },
        { items: [{ itemId: mugId, amountCents: 2000, status: "DELIVERED" }], deliveryCents: 600, leftCents: 4600, reason: "It was broken", endsReturn: { returnId: second.id, missingCents: 2600, restock: false } });
      await returns.withdraw(theirs, first.id);
      // Nothing was missing, so it stays a decision of the marketplace.
      assert.deepEqual((await seen()).map(({ answeredBy, status }) => [status, answeredBy]), [["REFUNDED", "ADMIN"]]);
      continue;
    }

    if (from !== "REFUNDED") await db.orderReturn.update({ where: { id: second.id }, data: { status: from, answeredBy: "SELLER", answeredAt: new Date(), answer: "It was used", sentAt: new Date() } });
    await giveBack(bowl, id, { items: [{ itemId: mugId, amountCents: 2000, status: "DELIVERED" }], leftCents: 4600, ...(from === "REFUNDED" && { endsReturn: { returnId: second.id, restock: false } }) });
    if (from !== "SENT") await returns.askForHelp(theirs, second.id, "What about the delivery?");
    assert.deepEqual([(await seen())[1].status, (await seen())[1].missing.totalCents, (await seen())[1].needsUs], [from, 600, from !== "SENT"]);

    await returns.withdraw(theirs, first.id);
    const [one] = await seen();
    assert.deepEqual([one.id, one.status, one.missing.totalCents, one.needsUs, one.canAskForHelp, one.answers], [second.id, "REFUNDED", 0, false, false, []]);
  }
});

test("a stall that isn't open any more can't answer returns", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const { id, theirs, wish } = await arrive(product);
  const seller = await sellerOf(product);
  await returns.ask(theirs, wish);
  const { id: returnId } = await db.orderReturn.findFirstOrThrow({ where: { orderId: id } });
  await db.store.update({ where: { id: product.storeId }, data: { status: "SUSPENDED" } });
  await assert.rejects(returns.answerAsSeller(seller, returnId, { how: "REFUSE", status: "ASKED", text: "It was used" }), { status: 403 });
  await assert.rejects(returns.listForSeller(seller), { status: 403 });
});

test("a stall can say no to something that a buyer never sends, also after the marketplace said yes", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const { id, theirs, wish } = await arrive(product);
  const [seller, admin] = [await sellerOf(product), await createBuyer([])];
  await returns.ask(theirs, wish);
  const { id: returnId } = await db.orderReturn.findFirstOrThrow({ where: { orderId: id } });
  await returns.answer("ADMIN", { actorUserId: admin.id }, returnId, { how: "SEND_BACK", status: "ASKED", text: "Bole Road 14, Addis Ababa" });
  const refuse = () => returns.answerAsSeller(seller, returnId, { how: "REFUSE", status: "ACCEPTED", text: "It never came" });
  await assert.rejects(refuse(), { status: 409 });
  const { sendBy } = (await new OrdersService(prisma).getBuyerOrder(theirs.buyerId, id)).returns[0];
  assert.equal(sendBy, new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));
  await db.orderReturn.update({ where: { id: returnId }, data: { answeredAt: new Date(Date.now() - 15 * 86_400_000) } });
  await refuse();
  assert.equal((await db.orderReturn.findUniqueOrThrow({ where: { id: returnId } })).status, "REFUSED");
});

test("a return that a stall leaves waiting comes to the marketplace by itself", async () => {
  const product = await createProduct({ priceCents: 2000, stock: 5 });
  const { id, theirs, wish } = await arrive(product);
  const needsUs = async () => (await new AdminOrdersService(prisma).getOne(id)).returns[0].needsUs;
  const daysAgo = (days) => new Date(Date.now() - days * 86_400_000);
  await returns.ask(theirs, wish);
  const change = (data) => db.orderReturn.updateMany({ where: { orderId: id }, data });

  await change({ createdAt: daysAgo(2.9) });
  assert.equal(await needsUs(), false);
  await change({ createdAt: daysAgo(3.1) });
  assert.equal(await needsUs(), true);
  await change({ status: "SENT", sentAt: daysAgo(9.9) });
  assert.equal(await needsUs(), false);
  await change({ sentAt: daysAgo(10.1) });
  assert.equal(await needsUs(), true);
  await change({ status: "WITHDRAWN" });
  assert.equal((await new AdminOrdersService(prisma).getAll({ returns: "waiting", search: id })).total, 0);
});

function createStripe() {
  const sessions = new Map();
  const refunded = [];
  const sent = [];
  const byKey = new Map();
  const isGone = ({ status }) => status === "failed" || status === "canceled";
  const fake = {
    sessions, refunded, sent, byKey, answerLost: false, refundsDown: false, refundStatus: "succeeded", surprise: 0, unreachable: new Set(),
    webhooks: signer.webhooks,
    coupons,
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
          sessions.set(id, { id, status: "open", payment_status: "unpaid", payment_intent: null, line_items: params.line_items,
            amount_total: fake.surprise === null ? null : totalOf(params) + fake.surprise,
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
      async create({ payment_intent, amount, metadata = {} }, { idempotencyKey } = {}) {
        assert.ok(payment_intent);
        if (fake.refundsDown) throw new Error("Stripe is unreachable.");
        if (idempotencyKey && byKey.has(idempotencyKey)) return byKey.get(idempotencyKey);
        const earlier = sent.filter((refund) => refund.payment_intent === payment_intent && !isGone(refund));
        const left = earlier.reduce((rest, refund) => rest - refund.amount, sessions.get(payment_intent.slice(3)).amount_total);
        if (!left) throw Object.assign(new Error("Already refunded"), { code: "charge_already_refunded" });
        assert.ok(amount === undefined || (Number.isInteger(amount) && amount > 0));
        if (amount > left) throw new Error("Refund amount is greater than unrefunded amount on charge.");
        const refund = { id: "re_" + randomUUID(), payment_intent, amount: amount ?? left, metadata, status: fake.refundStatus };
        refunded.push(payment_intent);
        sent.push(refund);
        if (idempotencyKey) byKey.set(idempotencyKey, refund);
        if (fake.answerLost) throw new Error("The connection was lost.");
        return refund;
      },
      async list({ payment_intent }) {
        return { data: sent.filter((refund) => refund.payment_intent === payment_intent) };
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

// Every colour costs 5 dollars more than the one before it. The result also has each colour's id.
async function createShoe(stock) {
  const product = await createProduct({ priceCents: 1000, stock: Object.values(stock).reduce((total, left) => total + left, 0) });
  const variants = await db.productVariant.createManyAndReturn({ data: Object.keys(stock).map((colour, index) => ({ productId: product.id,
    optionValues: [colour], sortOrder: index, priceDeltaCents: index * 500, stockQuantity: stock[colour] })) });
  await db.product.update({ where: { id: product.id }, data: { optionNames: ["Colour"] } });
  return { ...product, ...Object.fromEntries(variants.map(({ id, optionValues }) => [optionValues[0], id])) };
}

async function stockLeft(shoe) {
  const variants = await db.productVariant.findMany({ where: { productId: shoe.id }, orderBy: { sortOrder: "asc" } });
  return { ...Object.fromEntries(variants.map(({ optionValues, stockQuantity }) => [optionValues[0], stockQuantity])), total: await stockOf(shoe) };
}

async function createBuyer(lines) {
  const email = "buyer-" + randomUUID() + "@example.invalid";
  const user = await db.user.create({ data: { email, fullName: "Buyer", passwordHash: "unused" } });
  const address = await db.address.create({ data: { userId: user.id, label: "Home", line1: "Test Street", city: "Test City", country: "US", phone: "+1 555 0100" } });
  const { id: cartId } = await db.cart.create({ data: { userId: user.id,
    items: { create: lines.map(([product, quantity, variantId]) => ({ productId: product.id, variantId, quantity })) } } });
  return { id: user.id, email, addressId: address.id, cartId };
}

async function addAsVisitor([product, quantity]) {
  return { visitorKey: (await cart.addItem({ visitorKey: null }, { productId: product.id, quantity })).visitorKey };
}

const contact = { email: "visitor@example.invalid", fullName: "Vera Visitor", line1: "Visitor Street 1", city: "Test City", country: "US", phone: "+1 555 0101" };
const startVisitorCheckout = ({ visitorKey }, changed) => checkout.createVisitorCheckoutSession(visitorKey, { ...contact, ...changed });
const startCheckout = (buyer, discountCode) => checkout.createCheckoutSession(buyer.id, { addressId: buyer.addressId, discountCode });

/** Ten percent off everything, unless told otherwise. */
async function createCode(terms) {
  const { code } = await db.discountCode.create({ data: { code: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(), kind: "PERCENT", amount: 10, ...terms } });
  return code;
}
async function sellerOrderOf({ storeId }) {
  const { sellerProfile } = await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { sellerProfile: { select: { userId: true } } } });
  return (await new SellerOrdersService(prisma, {}).getAll(sellerProfile.userId, {})).items[0];
}
const saved = async (buyer, code, country) => (await cart.getDiscount({ userId: buyer.id }, code, country)).cents;

// Before this change, a payment row held no items and no stock was taken.
async function startOldCheckout(buyer, amountCents) {
  const session = await stripe.checkout.sessions.create({ client_reference_id: buyer.cartId,
    metadata: { cartId: buyer.cartId, userId: buyer.id, addressId: buyer.addressId } });
  stripe.sessions.get(session.id).amount_total = amountCents;
  await db.payment.create({ data: { buyerId: buyer.id, providerRef: session.id, amountCents, currency: "USD" } });
  return { sessionId: session.id };
}

async function setCartQuantity(buyer, product, quantity) {
  const item = await db.cartItem.findFirstOrThrow({ where: { productId: product.id, cart: { userId: buyer.id } } });
  await cart.updateItem({ userId: buyer.id }, item.id, { quantity });
}

const notify = (type, sessionId, id) => notifyAbout(type, { id: sessionId }, id);

function notifyAbout(type, object, id = "evt_" + randomUUID()) {
  const payload = JSON.stringify({ id, type, data: { object } });
  const signature = signer.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  return checkout.handleStripeWebhook(signature, Buffer.from(payload));
}

function payAndNotify(session) {
  stripe.pay(session.sessionId);
  return notify("checkout.session.completed", session.sessionId);
}

/** Someone pays for a thing whose stall was closed in the meantime, so the money goes back. */
async function payForNothing() {
  const product = await createProduct({ priceCents: 3300, stock: 2 });
  const buyer = await createBuyer([[product, 1]]);
  const session = await startCheckout(buyer);
  await db.store.update({ where: { id: product.storeId }, data: { status: "SUSPENDED" } });
  await payAndNotify(session).catch(() => {});
  return [session, buyer];
}

/** The last try is long over. */
const waitAWhile = (id) => db.payment.update({ where: { id }, data: { updatedAt: new Date(Date.now() - 6 * 60_000) } });
const isStuck = async (session) => (await db.payment.count({ where: { ...stuckWithoutOrder(), providerRef: session.sessionId } })) === 1;

const sellerOf = async ({ storeId }) =>
  (await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { sellerProfile: { select: { userId: true } } } })).sellerProfile.userId;
/** The seller of this product gives money back. */
const giveBack = async (product, orderId, choice) =>
  refunds.giveBackAsSeller(await sellerOf(product), orderId, { items: [], deliveryCents: 0, reason: "We ran out", ...(await asShown(orderId, choice)) });
/** Adds what the page showed that the buyer still waits for in this return. */
async function asShown(orderId, { endsReturn, ...choice }) {
  const one = endsReturn && !("missingCents" in endsReturn) && (await new AdminOrdersService(prisma).getOne(orderId)).returns.find(({ id }) => id === endsReturn.returnId);

  return { ...choice, endsReturn: one ? { ...endsReturn, missingCents: one.missing.totalCents } : endsReturn };
}
/** Someone bought one of these, it has arrived, and this is how they ask to return it. */
async function arrive(product, reason = "CHANGED_MIND") {
  const buyer = await createBuyer([[product, 1]]);
  await payAndNotify(await startCheckout(buyer));
  const [{ id, totalCents, items: [item] }] = await ordersOf(buyer);
  await moveItem(product, item, "DELIVERED");
  return { buyer, id, itemId: item.id, theirs: { id, buyerId: buyer.id }, wish: { storeId: product.storeId, items: [{ itemId: item.id, quantity: 1 }], reason, photoIds: [], amountCents: totalCents } };
}
const orderItem = (order, product) => order.items.find(({ productId }) => productId === product.id);
/** What was written down about the money that this product's stall is owed for an order: things, delivery and fee. */
const owed = async (orderId, { storeId }) =>
  (await db.balanceLine.findMany({ where: { orderId, storeId }, orderBy: { createdAt: "asc" } })).map(({ deliveryCents, feeCents, itemsCents }) => [itemsCents, deliveryCents, feeCents]);
const refundsFor = (orderId) => db.refund.findMany({ where: { orderId }, include: { lines: true }, orderBy: { createdAt: "asc" } });
const moveItem = async (product, item, status) =>
  new SellerOrdersService(prisma, { enqueue: async () => {} }).updateParcel(await sellerOf(product), item.orderId, { itemIds: [item.id], status, courier: "DHL", trackingNumber: "T-1" });
/** A refund that is decided, but not sent yet. */
const oweRefund = async (orderId, { storeId }) => (await db.refund.create({ data: { orderId, storeId, decidedBy: "BUYER", amountCents: 2000 } })).id;
/** The bank sends back the last refund. */
const refuseLast = ({ sent }) => notifyAbout("refund.failed", Object.assign(sent.at(-1), { status: "failed" }));
/** Enough time has gone by to try again. */
const makeDue = (orderId) => db.refund.updateMany({ where: { orderId }, data: { attemptedAt: new Date(Date.now() - 3_600_000) } });

const toUnitedStates = { place: "US", priceCents: 600, freeFromCents: null, minDays: 2, maxDays: 4 };

/** Saves them the way the stall's seller does. */
async function createTwoAtOneStall() {
  const [one, other] = [await createProduct({ priceCents: 2000, stock: 5 }), await createProduct({ priceCents: 2000, stock: 5 })];
  await setDelivery(one, [toUnitedStates]);
  return [one, await db.product.update({ where: { id: other.id }, data: { storeId: one.storeId } })];
}

async function setDelivery({ storeId }, rates) {
  const { sellerProfile } = await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { sellerProfile: { select: { userId: true } } } });
  await new SellerDeliveryService(prisma, new StallOpeningService(prisma, {})).replace(sellerProfile.userId, { dispatchDays: 1, rates });
}

const createAdmin = () =>
  db.user.create({ data: { email: "admin-" + randomUUID() + "@example.invalid", fullName: "Admin", passwordHash: "unused", role: "ADMIN" } });

/** Saves the whole list the way an administrator does. */
async function setTax(...rates) {
  const taxRates = new TaxRatesService(prisma);
  await taxRates.replace((await createAdmin()).id, { from: (await taxRates.get()).rates, rates });
}

const makeOverdue = (session) =>
  db.$executeRaw`UPDATE "payments" SET "holdExpiresAt" = now() - interval '1 hour' WHERE "providerRef" = ${session.sessionId}`;
const ordersOf = (buyer) => db.order.findMany({ where: { buyerId: buyer.id }, include: { items: true } });
const visitorOrderFor = (session) => db.order.findFirstOrThrow({ where: { buyerId: null, payment: { providerRef: session.sessionId } } });
const paymentOf = (session) => db.payment.findUniqueOrThrow({ where: { providerRef: session.sessionId } });
const stockOf = async (product) => (await db.product.findUniqueOrThrow({ where: { id: product.id } })).stockQuantity;
const quantities = (items) => Object.fromEntries(items.map((item) => [item.productId, item.quantity]));
