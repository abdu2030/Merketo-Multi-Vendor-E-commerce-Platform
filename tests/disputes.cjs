// What happens when a buyer and a stall don't agree: something never came, or the marketplace has to decide.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { AdminOrdersService } = require("../apps/api/dist/modules/admin-orders/admin-orders.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { ReportedChatsService } = require("../apps/api/dist/modules/chats/reported-chats.service");
const { OrdersService } = require("../apps/api/dist/modules/orders/orders.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { RefundsService } = require("../apps/api/dist/modules/refunds/refunds.service");
const { DisputeMessagesService } = require("../apps/api/dist/modules/returns/dispute-messages.service");
const { ReturnsService } = require("../apps/api/dist/modules/returns/returns.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const auditLogs = new AuditLogsService(prisma, { log: () => {} });
const emailQueue = { enqueue: async (_id, job) => emails.push(job) };
const returns = new ReturnsService(prisma, auditLogs, {}, emailQueue);
const refunds = new RefundsService(prisma, auditLogs, emailQueue, { send: async () => {} });
const messages = new DisputeMessagesService(prisma, auditLogs);
const orders = new OrdersService(prisma);
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000);

let adminId;
let buyerId;
let categoryId;
let emails;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Dispute fixture", slug: randomUUID() } })).id;
  [adminId, buyerId] = [(await createUser("Ada Admin", "ADMIN")).id, (await createUser("Bethel Buyer")).id];
});

beforeEach(() => {
  emails = [];
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("a buyer says that something never came, once its last day is over", async () => {
  const stall = await createStall();
  const { ask, id, seen } = await sell(stall, { expected: 0 });

  // It can still come today.
  assert.equal((await seen()).returnable[0].items[0].canBeMissing, false);
  await assert.rejects(ask("NOT_ARRIVED", 2600), { status: 409 });
  await db.orderDelivery.updateMany({ where: { orderId: id }, data: { sendBy: daysAgo(4), arrivesTo: daysAgo(1) } });
  await db.orderItem.updateMany({ where: { orderId: id }, data: { sentAt: daysAgo(4) } });
  assert.equal((await seen()).returnable[0].items[0].canBeMissing, true);
  // The delivery comes back too, because there was none.
  await assert.rejects(ask("NOT_ARRIVED", 2000), { status: 409 });
  await ask("NOT_ARRIVED", 2600);

  const { returnable, returns: [one] } = await seen();
  await assert.rejects(returns.withdraw({ id, buyerId }, one.id), { status: 409 });
  assert.deepEqual([one.status, one.reason, one.amountCents, returnable], ["ASKED", "NOT_ARRIVED", 2600, []]);
  assert.deepEqual(emails.map(({ isMissing, news, to }) => [news, isMissing, to]), [["ASKED", true, stall.email]]);

  // The stall can't have it sent back. It gives the money back, or says where it is.
  assert.deepEqual((await returns.listForSeller(stall.userId)).returns[0].answers, ["GIVE_BACK", "REFUSE"]);
  await assert.rejects(returns.answerAsSeller(stall.userId, one.id, { how: "SEND_BACK", status: "ASKED", text: "Bole Road 14" }), { status: 409 });
  await assert.rejects(returns.sendBack({ id, buyerId }, one.id, {}), { status: 409 });
  await refunds.giveBackAsSeller(stall.userId, id, await everything(id, one.id));
  const paid = await seen();
  assert.deepEqual([paid.returns[0].status, paid.returns[0].refundCents, paid.items[0].sellerFulfillmentStatus], ["REFUNDED", 2600, "REFUNDED"]);
  // It is lost, so it can't be sold again.
  assert.equal((await db.product.findFirstOrThrow({ where: { storeId: stall.id } })).stockQuantity, 5);
});

test("one of two things comes after all, and everyone goes on with the other", async () => {
  const stall = await createStall();
  const { ask, id, items: [mug, bowl], seen } = await sell(stall, { expected: -3, things: 2 });
  const arrived = (returnId, itemId) => returns.arrived({ id, buyerId }, returnId, [{ itemId, quantity: 1 }]);
  await ask("NOT_ARRIVED", 4600, mug, bowl);
  const [{ id: missingId }] = (await seen()).returns;
  await returns.answerAsSeller(stall.userId, missingId, { how: "REFUSE", status: "ASKED", text: "The courier says that you signed for it." });
  await returns.askForHelp({ id, buyerId }, missingId, "I never saw a courier.");
  assert.deepEqual(emails.map(({ isMissing, kind, news }) => [kind, news, isMissing]), [["seller-order-return", "ASKED", true], ["order-return", "REFUSED", true], ["seller-order-return", "HELP_ASKED", true]]);
  // What the buyer told us isn't for the stall.
  assert.ok(!JSON.stringify([emails, await returns.listForSeller(stall.userId)]).includes("I never saw"));

  // While it is missing, it can't be returned. And only the buyer can say that it is there.
  await assert.rejects(ask("FAULTY", 2000, mug), { status: 409 });
  await assert.rejects(returns.withdraw({ id, buyerId }, missingId), { status: 409 });
  await assert.rejects(returns.arrived({ id, buyerId: adminId }, missingId, [{ itemId: mug, quantity: 1 }]), { status: 404 });
  await arrived(missingId, mug);
  const { returnable, returns: [one] } = await seen();
  // The buyer keeps something, so the delivery stays paid.
  assert.deepEqual([one.status, one.items, one.amountCents, one.mayStillCome, Boolean(one.helpAskedAt)], ["REFUSED", [{ itemId: bowl, quantity: 1, amountCents: 2000 }], 2000, [bowl], true]);
  assert.deepEqual(returnable[0].items, [{ itemId: mug, amountsCents: [2000], until: daysAgo(-30).toISOString().slice(0, 10), canBeMissing: false }]);
  assert.deepEqual([emails.at(-1)].map(({ isMissing, items, news, stillMissing, to }) => [news, isMissing, to, items, stillMissing]), [["WITHDRAWN", true, stall.email, ["1 × Thing 1"], ["1 × Thing 2"]]]);

  // It isn't missing twice, but it can be broken. We still decide about the bowl.
  await assert.rejects(ask("NOT_ARRIVED", 2000, mug), { status: 409 });
  await assert.rejects(arrived(missingId, mug), { status: 409 });
  await ask("FAULTY", 2000, mug);
  assert.deepEqual((await seen()).returns.map(({ reason, status }) => [reason, status]), [["NOT_ARRIVED", "REFUSED"], ["FAULTY", "ASKED"]]);
  assert.deepEqual(await messages.read(adminId, missingId), { messages: [], hasEarlier: false });

  await arrived(missingId, bowl);
  assert.equal(emails.at(-1).stillMissing, undefined);
  assert.deepEqual((await seen()).returns.map(({ reason }) => reason), ["FAULTY"]);
  await assert.rejects(messages.read(adminId, missingId), { status: 404 });
});

test("the stall pays for what is lost, and the rest can still come", async () => {
  const stall = await createStall();
  const { ask, id, items: [mug, bowl], seen } = await sell(stall, { expected: -3, things: 2 });
  await ask("NOT_ARRIVED", 4600, mug, bowl);
  const [{ id: missingId }] = (await seen()).returns;
  const { items, ...all } = await everything(id, missingId);
  await refunds.giveBackAsSeller(stall.userId, id, { ...all, items: items.filter(({ itemId }) => itemId === mug), deliveryCents: 0 });
  await returns.askForHelp({ id, buyerId }, missingId, "The bowl isn’t here either.");
  assert.deepEqual((await seen()).returns.map(({ mayStillCome, status }) => [status, mayStillCome]), [["REFUNDED", [bowl]]]);

  // Nothing is left for us to decide. The buyer keeps the money for the mug, and can return the bowl.
  await returns.arrived({ id, buyerId }, missingId, [{ itemId: bowl, quantity: 1 }]);
  const { returnable, returns: [one] } = await seen();
  assert.deepEqual([one.status, one.refundCents, one.missing.totalCents, one.helpAskedAt, one.canAskForHelp], ["REFUNDED", 2000, 0, null, false]);
  assert.deepEqual(returnable[0].items.map(({ itemId }) => itemId), [bowl]);
});

test("nobody pays for something that arrived while their page was open", async () => {
  const stall = await createStall();
  const { ask, id, items: [mug, bowl], seen } = await sell(stall, { expected: -3, things: 2 });
  await ask("NOT_ARRIVED", 4600, mug, bowl);
  const [{ id: missingId }] = (await seen()).returns;
  const before = await everything(id, missingId);
  await returns.arrived({ id, buyerId }, missingId, [{ itemId: mug, quantity: 1 }]);
  await assert.rejects(refunds.giveBackAsSeller(stall.userId, id, before), { status: 409, message: /return has just changed/ });
  assert.equal(await db.refund.count({ where: { orderId: id } }), 0);

  // The page shows what is still missing now.
  const now = await everything(id, missingId);
  assert.equal(now.endsReturn.missingCents, 2000);
  await refunds.giveBackAsSeller(stall.userId, id, { ...now, items: now.items.filter(({ itemId }) => itemId === bowl), deliveryCents: 0 });
  assert.deepEqual((await seen()).items.map(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus).sort(), ["REFUNDED", "SHIPPED"]);
});

test("a claim ends when the stall has paid for what is still missing", async () => {
  for (const status of ["ASKED", "REFUSED"]) {
    const stall = await createStall();
    const { ask, id, items: [mug, bowl], seen } = await sell(stall, { expected: -3, things: 2 });
    await ask("NOT_ARRIVED", 4600, mug, bowl);
    const [{ id: missingId }] = (await seen()).returns;
    if (status === "REFUSED") await returns.answerAsSeller(stall.userId, missingId, { how: "REFUSE", status: "ASKED", text: "It is on its way." });
    // The stall pays for the bowl, without saying what it is for.
    const { endsReturn: _claim, items, ...all } = await everything(id, missingId);
    await refunds.giveBackAsSeller(stall.userId, id, { ...all, items: items.filter(({ itemId }) => itemId === bowl), deliveryCents: 0 });
    assert.deepEqual((await seen()).returns.map((one) => [one.status, one.mayStillCome]), [[status, [mug]]]);
    await returns.arrived({ id, buyerId }, missingId, [{ itemId: mug, quantity: 1 }]);
    assert.deepEqual((await seen()).returns.map((one) => [one.status, one.answer, one.mayStillCome, one.missing.totalCents]), [["REFUNDED", null, [], 0]]);
    assert.equal(emails.at(-1).stillMissing, undefined);
  }
});

test("of three cups that never came, one can still come", async () => {
  const stall = await createStall();
  const { id, items: [cups], seen } = await sell(stall, { expected: -3 });
  await db.orderItem.update({ where: { id: cups }, data: { quantity: 3 } });
  await returns.ask({ id, buyerId }, { storeId: stall.id, items: [{ itemId: cups, quantity: 3 }], reason: "NOT_ARRIVED", photoIds: [], amountCents: 2600 });
  const [{ id: missingId }] = (await seen()).returns;
  const arrived = (quantity) => returns.arrived({ id, buyerId }, missingId, [{ itemId: cups, quantity }]);
  await assert.rejects(arrived(4), { status: 409 });
  await arrived(1);
  const { returnable, returns: [one] } = await seen();
  assert.deepEqual([one.items, one.mayStillCome], [[{ itemId: cups, quantity: 2, amountCents: 1333 }], [cups]]);
  assert.deepEqual(returnable[0].items.map(({ amountsCents, canBeMissing }) => [amountsCents, canBeMissing]), [[[667], false]]);
  // This one is broken, and so far nothing else came. So the delivery comes back too, until the others are there.
  await returns.ask({ id, buyerId }, { storeId: stall.id, items: [{ itemId: cups, quantity: 1 }], reason: "FAULTY", photoIds: [], amountCents: 1267 });
  await arrived(2);
  assert.deepEqual((await seen()).returns.map(({ amountCents, reason }) => [reason, amountCents]), [["FAULTY", 667]]);
});

test("after the marketplace said no, a buyer can say that it came, but not that it is missing again", async () => {
  const stall = await createStall();
  const { ask, id, items: [thing], seen } = await sell(stall, { expected: -3 });
  await ask("NOT_ARRIVED", 2600);
  const [{ id: missingId }] = (await seen()).returns;
  const answer = (answeredAt) => db.orderReturn.update({ where: { id: missingId }, data: { status: "REFUSED", answeredBy: "ADMIN", answeredAt, answer: "You signed for it.", helpAskedAt: daysAgo(35) } });
  await answer(daysAgo(31));
  assert.deepEqual((await seen()).returns[0].mayStillCome, []);
  await assert.rejects(returns.arrived({ id, buyerId }, missingId, [{ itemId: thing, quantity: 1 }]), { status: 409 });
  await answer(daysAgo(29));
  await returns.arrived({ id, buyerId }, missingId, [{ itemId: thing, quantity: 1 }]);
  await assert.rejects(ask("NOT_ARRIVED", 2600), { status: 409 });

  // Something that the buyer gives back never was missing.
  const other = await sell(stall, { expected: -3 });
  await other.ask("FAULTY", 2600);
  const [{ id: returnId, mayStillCome }] = (await other.seen()).returns;
  assert.deepEqual(mayStillCome, []);
  await assert.rejects(returns.arrived({ id: other.id, buyerId }, returnId, [{ itemId: other.items[0], quantity: 1 }]), { status: 409 });
});

test("when it arrives while the stall pays, only one of them counts", async () => {
  const stall = await createStall();

  for (let run = 0; run < 6; run++) {
    const { ask, id, items: [itemId], seen } = await sell(stall, { expected: -3 });
    await ask("NOT_ARRIVED", 2600);
    const [{ id: missingId }] = (await seen()).returns;
    const choice = await everything(id, missingId);
    // The stall needs a moment longer, so the buyer starts later each time.
    const results = await Promise.allSettled([
      refunds.giveBackAsSeller(stall.userId, id, choice),
      new Promise((resolve) => setTimeout(resolve, run * 4)).then(() => returns.arrived({ id, buyerId }, missingId, [{ itemId, quantity: 1 }]))
    ]);
    assert.deepEqual(results.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
    const paid = await db.refund.count({ where: { orderId: id } });
    assert.equal((await db.orderReturn.findUniqueOrThrow({ where: { id: missingId } })).status, paid ? "REFUNDED" : "WITHDRAWN");
  }
});

test("an administrator reads what they wrote to each other, but only while someone waits for a decision", async () => {
  const stall = await createStall();
  const { ask, id, seen } = await sell(stall, { expected: -3 });
  const other = await sell(stall, { expected: -3 });
  const chat = await write(id, stall.id, ["Where is it?", "It’s with the courier."]);
  await write(other.id, stall.id, ["Something else"]);
  const read = (returnId, before) => messages.read(adminId, returnId, before);
  const looks = () => db.auditLog.findMany({ where: { action: "ADMIN_CHAT_READ", entityId: chat.id }, select: { actorUserId: true, metadata: true } });
  await ask("NOT_ARRIVED", 2600);
  const [{ id: returnId }] = (await seen()).returns;

  // The stall still has time to answer, so it is between the two of them.
  await assert.rejects(read(returnId), { status: 404 });
  await db.orderReturn.update({ where: { id: returnId }, data: { createdAt: daysAgo(3.1) } });
  assert.deepEqual((await read(returnId)).messages.map(({ side, text }) => [side, text]), [["BUYER", "Where is it?"], ["STALL", "It’s with the courier."]]);

  // Saying no gives the stall's answer to the buyer, and ends it for us until the buyer asks.
  await returns.answerAsSeller(stall.userId, returnId, { how: "REFUSE", status: "ASKED", text: "It’s with the courier." });
  await assert.rejects(read(returnId), { status: 404 });
  await returns.askForHelp({ id, buyerId }, returnId, "They don’t answer me any more.");
  assert.equal((await read(returnId)).messages.length, 2);
  assert.deepEqual(await looks(), [{ actorUserId: adminId, metadata: { returnId } }, { actorUserId: adminId, metadata: { returnId } }]);
  // This opens nothing else, because nobody reported them.
  await assert.rejects(new ReportedChatsService(prisma, auditLogs, emailQueue).read(adminId, chat.id), { status: 404 });

  await refunds.giveBack("ADMIN", { orderId: id, storeId: stall.id, actorUserId: adminId }, await everything(id, returnId));
  await assert.rejects(read(returnId), { status: 404 });
  assert.equal((await looks()).length, 2);
});

test("a long conversation comes in parts, and there may be none", async () => {
  const stall = await createStall();
  const { ask, id, seen } = await sell(stall, { expected: -3 });
  await ask("NOT_ARRIVED", 2600);
  const [{ id: returnId }] = (await seen()).returns;
  await db.orderReturn.update({ where: { id: returnId }, data: { createdAt: daysAgo(4) } });
  assert.deepEqual(await messages.read(adminId, returnId), { messages: [], hasEarlier: false });

  await write(id, stall.id, Array.from({ length: 35 }, (_, index) => `Message ${index}`));
  const last = await messages.read(adminId, returnId);
  const first = await messages.read(adminId, returnId, last.messages[0].id);
  assert.deepEqual([last.messages.length, last.hasEarlier, first.messages.map(({ text }) => text), first.hasEarlier], [30, true, ["Message 0", "Message 1", "Message 2", "Message 3", "Message 4"], false]);
});

/** Things for $20.00 each, and $6.00 for delivery. It was on the road for 3 days at most, and should have been there so many days from now. */
async function sell(stall, { expected, things = 1 }) {
  const product = await db.product.create({ data: { title: "Thing", slug: randomUUID(), description: "Fixture", priceCents: 2000, stockQuantity: 5, status: "APPROVED", categoryId, storeId: stall.id } });
  const [subtotalCents, totalCents] = [2000 * things, 2000 * things + 600];
  const { id, items: sold } = await db.order.create({
    data: {
      orderNumber: randomUUID(), buyerId, status: "SHIPPED", subtotalCents, shippingCents: 600, totalCents, shippingAddress: {}, placedAt: daysAgo(4 - expected),
      items: { create: Array.from({ length: things }, (_, index) => ({ productId: product.id, storeId: stall.id, productTitle: `Thing ${index + 1}`, quantity: 1, unitPriceCents: 2000, totalCents: 2000, paidCents: 2000, soldCents: 2000, feeCents: 200, sellerFulfillmentStatus: "SHIPPED", sentAt: daysAgo(3 - expected) })) },
      deliveries: { create: { storeId: stall.id, priceCents: 600, paidCents: 600, earnedCents: 600, sendBy: daysAgo(3 - expected), arrivesFrom: daysAgo(1 - expected), arrivesTo: daysAgo(-expected) } },
      payment: { create: { buyerId, providerRef: randomUUID(), amountCents: totalCents, status: "PAID" } }
    },
    include: { items: true }
  });

  const items = sold.sort((a, b) => a.productTitle.localeCompare(b.productTitle)).map((item) => item.id);

  return {
    id,
    items,
    /** Everything, or only these. */
    ask: (reason, amountCents, ...itemIds) => returns.ask({ id, buyerId }, { storeId: stall.id, items: (itemIds.length ? itemIds : items).map((itemId) => ({ itemId, quantity: 1 })), reason, photoIds: [], amountCents }),
    seen: () => orders.getBuyerOrder(buyerId, id)
  };
}

/** Everything that the buyer paid goes back, for this return. */
async function everything(orderId, returnId) {
  const { items, parts: [{ left }], returns: claims } = await new AdminOrdersService(prisma).getOne(orderId);

  return {
    items: left.items.map(({ amountCents, itemId }) => ({ itemId, amountCents, status: items.find(({ id }) => id === itemId).sellerFulfillmentStatus })),
    deliveryCents: left.deliveryCents,
    leftCents: left.totalCents,
    reason: "It never came.",
    endsReturn: { returnId, missingCents: claims.find(({ id }) => id === returnId).missing.totalCents, restock: false }
  };
}

/** The buyer begins, and then they take turns. */
const write = (orderId, storeId, texts) =>
  db.chat.create({ data: { orderId, storeId, buyerId, messages: { create: texts.map((text, index) => ({ side: index % 2 ? "STALL" : "BUYER", text, createdAt: new Date(Date.now() - (texts.length - index) * 1000) })) } } });

const createUser = (fullName, role = "BUYER") => db.user.create({ data: { email: `${randomUUID()}@example.invalid`, fullName, passwordHash: "unused", role } });

async function createStall() {
  const { email, id: userId } = await createUser("Selam Seller", "SELLER");
  const { store } = await db.sellerProfile.create({
    data: { userId, status: "APPROVED", store: { create: { name: "Clay Court", slug: randomUUID(), description: "Fixture", status: "APPROVED" } } },
    include: { store: true }
  });

  return { id: store.id, email, userId };
}
