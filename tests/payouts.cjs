// What a stall is paid, when, and where the money goes. These tests run the compiled code against a real PostgreSQL database.
const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { ValidationPipe } = require("@nestjs/common");
const { PrismaClient } = require("@prisma/client");

const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { AdminPayoutsService } = require("../apps/api/dist/modules/payouts/admin-payouts.service");
const { keepBalance } = require("../apps/api/dist/modules/payouts/balance");
const { PayoutAccountDto } = require("../apps/api/dist/modules/payouts/dto/payout-account.dto");
const { PayoutAccountsService } = require("../apps/api/dist/modules/payouts/payout-accounts.service");
const { PayoutMaker } = require("../apps/api/dist/modules/payouts/payout-maker.service");
const { PayoutsService } = require("../apps/api/dist/modules/payouts/payouts.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { StallOpeningService } = require("../apps/api/dist/modules/stalls/stall-opening.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const auditLogs = new AuditLogsService(prisma, { log: () => {} });
const emailQueue = { enqueue: async (id, job) => emails.push({ id, ...job }) };
const auth = {
  confirmPassword: async (_userId, password) => {
    if (password !== "right") throw Object.assign(new Error("That isn’t your password."), { status: 403 });
  }
};
const accounts = new PayoutAccountsService(prisma, auth, auditLogs, emailQueue, new StallOpeningService(prisma, emailQueue));
const maker = new PayoutMaker(prisma);
const payouts = new PayoutsService(prisma);
const admin = new AdminPayoutsService(prisma, auditLogs, emailQueue);
/** A Friday. The next ones are the 8th and the 15th. */
const FRIDAY = new Date("2027-01-01T06:00:00Z");
const DAY = 86_400_000;
const later = (days) => new Date(FRIDAY.getTime() + days * DAY);
const telebirr = { bank: "Telebirr", holder: "Selam Seller", number: "+251 91 234 5678" };
let categoryId;
let emails;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Payout fixture", slug: randomUUID() } })).id;
});

beforeEach(() => {
  emails = [];
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("a seller says where their money goes, and nobody sees the whole number again", async () => {
  const stall = await createStall();
  assert.deepEqual(await accounts.get(stall.userId), { account: null });

  const { account } = await accounts.change(stall.userId, { ...telebirr, password: "right" });
  assert.deepEqual([account.bank, account.holder, account.ending, Object.keys(account).length], ["Telebirr", "Selam Seller", "5678", 4]);
  assert.deepEqual(await accounts.get(stall.userId), { account });

  const [email] = emails;
  assert.deepEqual([emails.length, email.kind, email.to, email.bank, email.ending], [1, "payout-account", stall.email, "Telebirr", "5678"]);
  const [log] = await db.auditLog.findMany({ where: { entityId: stall.storeId } });
  assert.deepEqual([log.action, log.actorUserId, log.metadata.ending], ["PAYOUT_ACCOUNT_CHANGED", stall.userId, "5678"]);
  assert.doesNotMatch(JSON.stringify([emails, log, account]), /234/);
});

test("without the password nothing changes, and an older account is kept to look back at", async () => {
  const stall = await createStall();
  await accounts.change(stall.userId, { ...telebirr, password: "right" });

  await assert.rejects(accounts.change(stall.userId, { ...telebirr, number: "666666", password: "wrong" }), { status: 403 });
  assert.equal((await accounts.get(stall.userId)).account.ending, "5678");
  assert.equal(emails.length, 1);

  await accounts.change(stall.userId, { bank: "Bank of Abyssinia", holder: "Selam Seller", number: "10 0042-77", password: "right" });
  assert.equal((await accounts.get(stall.userId)).account.ending, "4277");
  assert.equal(await db.payoutAccount.count({ where: { storeId: stall.storeId } }), 2);
});

test("a stall that isn't open has no payouts, and details that can't be right are refused", async () => {
  for (const { userId } of [await createStall({ status: "SUSPENDED" }), await createUser()]) {
    await assert.rejects(accounts.get(userId), { status: 403 });
    await assert.rejects(accounts.change(userId, { ...telebirr, password: "right" }), { status: 403 });
  }

  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const check = (wrong) => pipe.transform({ ...telebirr, password: "right", ...wrong }, { type: "body", metatype: PayoutAccountDto });

  assert.equal((await check({ bank: "  Telebirr ", number: "\u200e1000 1234 5678 " })).number, "1000 1234 5678");
  for (const wrong of [{ bank: "" }, { bank: "see evil.example" }, { holder: "S" }, { number: "1234" }, { number: "12345; DROP" }, { number: 100012345678 }, { number: "1".repeat(35) }, { password: undefined }, { storeId: "another" }]) {
    await assert.rejects(check(wrong), { status: 400 }, JSON.stringify(wrong));
  }
});

test("on Friday each stall gets what arrived a week ago, less ten percent of the things", async () => {
  const [stall, other] = [await createStall({ account: true }), await createStall({ account: true })];
  await sell(stall, { arrived: -7, things: [5000, 1999, { ...other, soldCents: 3000 }], delivery: 600 });
  await sell(stall, { arrived: -12, things: [1000] });
  // These come a week later: one arrived a day too late, and one was only sent today.
  await sell(stall, { arrived: -6, things: [7000] });
  await sell(stall, { things: [{ soldCents: 8000, sellerFulfillmentStatus: "SHIPPED" }] });

  // Two servers that look at the same moment make it once.
  await Promise.all([maker.makeDue(FRIDAY), maker.makeDue(FRIDAY), maker.makeDue(later(1))]);

  const [payout, ...more] = await payoutsOf(stall);
  // 500 of 5000, 200 of 1999 and 100 of 1000. Nothing of the 600 for delivery.
  assert.deepEqual([more.length, payout.amountCents, payout.status, payout.dueOn.toISOString().slice(0, 10)], [0, 7999 + 600 - 800, "PENDING", "2027-01-01"]);
  assert.equal(payout.lines.length, 2);
  assert.deepEqual((await payoutsOf(other)).map(({ amountCents }) => amountCents), [2700]);

  // The one that was never marked as delivered was promised for the 1st too.
  await maker.makeDue(later(7));
  assert.deepEqual((await payoutsOf(stall)).map(({ amountCents }) => amountCents), [7799, 13500]);
});

test("money waits for the parcel, and for a return that isn't settled", async () => {
  const stall = await createStall({ account: true });
  await sell(stall, { arrived: -20, things: [1000, { soldCents: 1000, sellerFulfillmentStatus: "PROCESSING" }] });
  const returned = await sell(stall, { arrived: -20, things: [3000] });
  const { id } = await db.orderReturn.create({ data: { orderId: returned.id, storeId: stall.storeId, reason: "FAULTY", status: "SENT" } });

  await maker.makeDue(FRIDAY);
  assert.deepEqual(await payoutsOf(stall), []);

  await db.orderReturn.update({ where: { id }, data: { status: "WITHDRAWN" } });
  await maker.makeDue(FRIDAY);
  assert.deepEqual((await payoutsOf(stall)).map(({ amountCents }) => amountCents), [2700]);
});

test("a parcel that left late gets as long on the road, before the stall gets its money", async () => {
  const stall = await createStall({ account: true });
  const late = await sell(stall, { things: [{ soldCents: 1000, sellerFulfillmentStatus: "SHIPPED" }] });
  // Promised within 3 days for the 1st, and sent on that day.
  await db.orderDelivery.updateMany({ where: { orderId: late.id }, data: { sendBy: later(-3) } });
  await db.orderItem.updateMany({ where: { orderId: late.id }, data: { sentAt: FRIDAY } });

  await maker.makeDue(later(7));
  assert.deepEqual(await payoutsOf(stall), []);
  await maker.makeDue(later(14));
  assert.deepEqual((await payoutsOf(stall)).map(({ amountCents }) => amountCents), [900]);
});

test("what goes back after a payout comes off the next ones, and older payouts stay as they were", async () => {
  const stall = await createStall({ account: true });
  const first = await sell(stall, { arrived: -8, things: [4000], delivery: 500 });
  await maker.makeDue(FRIDAY);

  // All of it goes back, more than the stall sells that week. The parcel was sent, so its delivery stays paid.
  await giveBack(stall, first, 4000);
  await sell(stall, { arrived: -1, things: [1000] });
  await maker.makeDue(later(7));
  assert.deepEqual((await payoutsOf(stall)).map(({ amountCents }) => amountCents), [4100]);

  await sell(stall, { arrived: 6, things: [5000] });
  await maker.makeDue(later(14));
  const [paid, next] = await payoutsOf(stall);
  assert.deepEqual([paid.amountCents, paid.lines.length, next.amountCents, next.lines.length], [4100, 1, 900 - 3600 + 4500, 3]);
});

test("an order that was cancelled in time costs the stall nothing", async () => {
  const stall = await createStall({ account: true });
  const order = await sell(stall, { things: [{ soldCents: 2000, sellerFulfillmentStatus: "PAID" }], delivery: 600, placed: -9 });
  await giveBack(stall, order, 2000, { delivery: 600, status: "CANCELLED" });
  await sell(stall, { arrived: -8, things: [1000] });

  await maker.makeDue(FRIDAY);
  assert.deepEqual((await payoutsOf(stall)).map(({ amountCents, lines }) => [amountCents, lines.length]), [[900, 3]]);
});

test("nobody is paid before we know where to, and a closed stall waits until it is open again", async () => {
  const [stall, closed, paused] = [await createStall(), await createStall({ account: true, status: "SUSPENDED" }), await createStall({ account: true })];
  await db.sellerProfile.update({ where: { userId: paused.userId }, data: { status: "SUSPENDED" } });
  for (const one of [stall, closed, paused]) await sell(one, { arrived: -9, things: [1000] });
  await maker.makeDue(FRIDAY);
  for (const one of [stall, closed, paused]) assert.deepEqual(await payoutsOf(one), []);

  // The money of last Friday was waiting for them. What is ready since then waits for the next Friday.
  await accounts.change(stall.userId, { ...telebirr, password: "right" });
  await db.store.update({ where: { id: closed.storeId }, data: { status: "APPROVED" } });
  for (const one of [stall, closed]) await sell(one, { arrived: -4, things: [2000] });
  await maker.makeDue(later(4));
  for (const one of [stall, closed]) {
    assert.deepEqual((await payoutsOf(one)).map(({ amountCents, dueOn }) => [amountCents, dueOn.toISOString().slice(0, 10)]), [[900, "2027-01-01"]]);
  }
});

test("a seller sees what comes next, what comes later and why, and what came before", async () => {
  const stall = await createStall({ account: true });
  assert.deepEqual(await payouts.getAll(stall.userId, FRIDAY), {
    feeBasisPoints: 1000, next: { day: "2027-01-08", amountCents: 0, count: 0, orders: [] }, later: { amountCents: 0, count: 0, orders: [] }, paidCents: 0, payouts: []
  });

  await sell(stall, { arrived: -8, things: [1000] });
  await maker.makeDue(FRIDAY);
  await sell(stall, { arrived: -3, things: [2000], delivery: 250 });
  // Everyone else's payouts are made, and this one could be in them too.
  await sell(stall, { arrived: -9, things: [100] });
  await sell(stall, { arrived: 5, things: [3000], placed: -2 });
  await sell(stall, { things: [{ soldCents: 4000, sellerFulfillmentStatus: "PAID" }], placed: -1 });
  const returned = await sell(stall, { arrived: 0, things: [5000], placed: -3 });
  await db.orderReturn.create({ data: { orderId: returned.id, storeId: stall.storeId, reason: "FAULTY" } });
  const cancelled = await sell(stall, { things: [{ soldCents: 6000, sellerFulfillmentStatus: "PAID" }] });
  await giveBack(stall, cancelled, 6000, { status: "CANCELLED" });

  const { later: rest, next, paidCents, payouts: [made] } = await payouts.getAll(stall.userId, FRIDAY);
  assert.deepEqual([next.day, next.amountCents, next.count], ["2027-01-08", 2050 + 90, 2]);
  assert.deepEqual([rest.amountCents, rest.orders.map(({ amountCents, day, waitsFor }) => [amountCents, day, waitsFor])], [2700 + 4500 + 3600, [[2700, "2027-01-15", null], [4500, null, "RETURN"], [3600, null, "SENDING"]]]);
  assert.deepEqual([made.day, made.amountCents, made.status, made.account, paidCents], ["2027-01-01", 900, "PENDING", null, 0]);
});

test("the stall's front page knows about the next payout, and whether we can send it", async () => {
  const stall = await createStall();
  await sell(stall, { arrived: -8, things: [2000], delivery: 500 });
  await sell(stall, { arrived: 2, things: [9000] });

  assert.deepEqual(await payouts.getNext(stall.storeId, FRIDAY), { day: "2027-01-08", amountCents: 2300, feeBasisPoints: 1000, hasAccount: false });
  await accounts.change(stall.userId, { ...telebirr, password: "right" });
  assert.equal((await payouts.getNext(stall.storeId, FRIDAY)).hasAccount, true);
});

test("a statement has every sale and refund of a payout, for its own stall only", async () => {
  const stall = await createStall({ account: true });
  const first = await sell(stall, { arrived: -9, things: [2000], delivery: 300 });
  await giveBack(stall, first, 500, { status: "DELIVERED" });
  await maker.makeDue(FRIDAY);
  const [{ id }] = await payoutsOf(stall);

  const statement = await payouts.getOne(stall.userId, id);
  assert.deepEqual(statement.totals, { itemsCents: 1500, deliveryCents: 300, feeCents: 150 });
  assert.deepEqual(statement.lines.map(({ amountCents, deliveryCents, feeCents, itemsCents, orderNumber }) => [orderNumber, itemsCents, deliveryCents, feeCents, amountCents]), [
    [first.orderNumber, 2000, 300, 200, 2100],
    [first.orderNumber, -500, 0, -50, -450]
  ]);
  assert.deepEqual([statement.amountCents, statement.day, statement.reference, statement.account], [1650, "2027-01-01", null, null]);

  await assert.rejects(payouts.getOne((await createStall()).userId, id), { status: 404 });
  await assert.rejects(payouts.getAll((await createStall({ status: "SUSPENDED" })).userId), { status: 403 });
});

test("an administrator sends the money, and the seller reads where it went", async () => {
  const [stall, { userId: adminId }] = [await createStall({ account: true }), await createUser()];
  await sell(stall, { arrived: -8, things: [2000] });
  await maker.makeDue(FRIDAY);
  const [{ id }] = await payoutsOf(stall);
  const find = async (show) => (await admin.list({ show, page: 1 })).items.find((one) => one.id === id);

  const { sendTo, sentTo, status, store, updatedAt } = await find();
  assert.deepEqual([sendTo.number, sendTo.bank, sendTo.changedAt, sentTo, status, store.name, store.isOpen], [telebirr.number, "Telebirr", null, null, "PENDING", "Payout Pots", true]);

  // The seller changes it at that very moment, but the money went to what was on the page.
  await accounts.change(stall.userId, { ...telebirr, number: "777 777", password: "right" });
  emails = [];
  const other = await createStall({ account: true });
  const { id: elsewhere } = await db.payoutAccount.findFirstOrThrow({ where: { storeId: other.storeId } });
  await assert.rejects(admin.markSent(adminId, id, { accountId: elsewhere, updatedAt }), { status: 409 });
  const presses = await Promise.allSettled([1, 2].map(() => admin.markSent(adminId, id, { accountId: sendTo.accountId, reference: "FT-42", updatedAt })));
  assert.deepEqual(presses.map((press) => press.status).sort(), ["fulfilled", "rejected"]);
  // Another administrator still has the page from before. If this worked, the stall would be paid twice.
  await assert.rejects(admin.markFailed(adminId, id, { reason: "I can't find the bank.", updatedAt }), { status: 409 });

  assert.equal(await find(), undefined);
  const sent = await find("sent");
  // Nobody needs the whole number any more.
  assert.deepEqual([sent.sendTo, sent.sentTo.ending, sent.reference], [null, "5678", "FT-42"]);
  const theirs = await payouts.getOne(stall.userId, id);
  assert.deepEqual([theirs.status, theirs.account.ending, theirs.reference, (await payouts.getAll(stall.userId, FRIDAY)).paidCents], ["PAID", "5678", "FT-42", 1800]);
  assert.deepEqual(emails.map(({ amountCents, ending, kind, news, to }) => [kind, news, to, amountCents, ending]), [["payout", "SENT", stall.email, 1800, "5678"]]);
  assert.deepEqual((await db.auditLog.findMany({ where: { entityId: id } })).map(({ action, actorUserId }) => [action, actorUserId]), [["PAYOUT_SENT", adminId]]);
});

test("money that comes back is sent again, and the seller hears why", async () => {
  const [stall, { userId: adminId }] = [await createStall({ account: true }), await createUser()];
  await sell(stall, { arrived: -8, things: [2000] });
  await maker.makeDue(FRIDAY);
  const [{ id }] = await payoutsOf(stall);
  const { id: accountId } = await db.payoutAccount.findFirstOrThrow({ where: { storeId: stall.storeId } });

  const changed = async () => (await db.payout.findUniqueOrThrow({ where: { id } })).updatedAt;

  await admin.markSent(adminId, id, { accountId, updatedAt: await changed() });
  await admin.markFailed(adminId, id, { reason: "The name is wrong.", updatedAt: await changed() });
  await assert.rejects(admin.markFailed(adminId, id, { reason: "Pressed twice.", updatedAt: await changed() }), { status: 409 });
  const failed = await payouts.getOne(stall.userId, id);
  assert.deepEqual([failed.status, failed.failureReason, failed.paidAt], ["FAILED", "The name is wrong.", null]);
  assert.deepEqual(emails.map(({ news, reason }) => [news, reason]), [["SENT", undefined], ["FAILED", "The name is wrong."]]);
  assert.equal(new Set(emails.map((email) => email.id)).size, 2);

  await accounts.change(stall.userId, { ...telebirr, number: "888 888", password: "right" });
  const again = (await admin.list({})).items.find((one) => one.id === id);
  assert.deepEqual([again.status, again.failureReason, again.sendTo.number, again.sendTo.changedAt instanceof Date], ["FAILED", "The name is wrong.", "888 888", true]);
  await admin.markSent(adminId, id, { accountId: again.sendTo.accountId, updatedAt: again.updatedAt });
  const { account, failureReason, status } = await payouts.getOne(stall.userId, id);
  assert.deepEqual([status, failureReason, account.ending], ["PAID", null, "8888"]);
  // It is still one payout with the same sales in it.
  await maker.makeDue(FRIDAY);
  assert.deepEqual((await payoutsOf(stall)).map(({ amountCents, lines }) => [amountCents, lines.length]), [[1800, 1]]);
});

const payoutsOf = ({ storeId }) => db.payout.findMany({ where: { storeId }, orderBy: { dueOn: "asc" }, include: { lines: true } });

/** Everything was delivered so many days after the first Friday, unless a thing says otherwise. It was bought and sent long before. */
async function sell(stall, { arrived, delivery = 0, placed = -30, things }) {
  const { id: productId } = await db.product.create({ data: { storeId: stall.storeId, categoryId, title: "Thing", slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 9, status: "APPROVED" } });
  const items = things.map((thing) => (typeof thing === "number" ? { soldCents: thing } : thing)).map(({ email: _email, soldCents, storeId = stall.storeId, userId: _userId, ...thing }) => ({
    productId, storeId, productTitle: "Thing", quantity: 1, unitPriceCents: soldCents, totalCents: soldCents, paidCents: soldCents, soldCents, feeCents: Math.round(soldCents / 10),
    sellerFulfillmentStatus: "DELIVERED", sentAt: later(placed + 1), deliveredAt: arrived === undefined ? null : later(arrived), ...thing
  }));
  const subtotalCents = items.reduce((total, { soldCents }) => total + soldCents, 0);
  const order = await db.order.create({
    data: {
      orderNumber: randomUUID(), status: "PAID", linkKey: randomUUID(), contactName: "Bethel Buyer", contactEmail: "bethel@example.invalid", placedAt: later(placed),
      subtotalCents, totalCents: subtotalCents + delivery, shippingAddress: {}, items: { create: items },
      deliveries: { create: { storeId: stall.storeId, priceCents: delivery, paidCents: delivery, earnedCents: delivery, sendBy: later(placed + 1), arrivesFrom: later(placed), arrivesTo: FRIDAY } }
    },
    include: { items: true }
  });
  await keepBalance(db, order.id);

  return order;
}

/** The first thing in the order goes back, with its money. */
async function giveBack({ storeId }, { id: orderId, items: [{ id }] }, amountCents, { delivery = 0, status = "REFUNDED" } = {}) {
  const lines = [{ orderItemId: id, amountCents }, ...(delivery ? [{ amountCents: delivery }] : [])];
  await db.refund.create({ data: { orderId, storeId, decidedBy: "SELLER", amountCents: amountCents + delivery, lines: { create: lines } } });
  await db.orderItem.update({ where: { id }, data: { sellerFulfillmentStatus: status } });
  await keepBalance(db, orderId);
}

async function createUser() {
  const email = `${randomUUID()}@example.invalid`;
  const { id: userId } = await db.user.create({ data: { email, fullName: "Selam Seller", passwordHash: "not-used" } });

  return { email, userId };
}

async function createStall({ account = false, status = "APPROVED" } = {}) {
  const user = await createUser();
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { userId: user.userId, status: "APPROVED" } });
  const { id: storeId } = await db.store.create({ data: { sellerProfileId, name: "Payout Pots", slug: randomUUID(), description: "Fixture stall for tests.", status, ...(account && { payoutAccounts: { create: telebirr } }) } });

  return { storeId, ...user };
}
