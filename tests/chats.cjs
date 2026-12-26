// What buyers and stalls write to each other, and who can read it.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { ReportedChatsService } = require("../apps/api/dist/modules/chats/reported-chats.service");
const { ChatMailer } = require("../apps/api/dist/modules/chats/chat-mailer.service");
const { ChatsService } = require("../apps/api/dist/modules/chats/chats.service");
const { OrdersService } = require("../apps/api/dist/modules/orders/orders.service");
const { SellerOrdersService } = require("../apps/api/dist/modules/seller-orders/seller-orders.service");
const { SellerDashboardService } = require("../apps/api/dist/modules/seller-dashboard/seller-dashboard.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const emails = [];
const emailQueue = { enqueue: async (_id, job) => emails.push(job) };
const chats = new ChatsService(prisma);
const mailer = new ChatMailer(prisma, emailQueue);
const reports = new ReportedChatsService(prisma, new AuditLogsService(prisma), emailQueue);
const dashboard = new SellerDashboardService(prisma);

let categoryId;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Chats fixture", slug: randomUUID() } })).id;
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("a buyer asks about a product, and the stall answers in the same conversation", async () => {
  const { buyer, mug, seller, stall } = await createShop();

  const { chatId, message } = await chats.askAboutProduct(buyer.userId, mug.id, "Can it go in the oven?");
  assert.deepEqual([message.text, message.side], ["Can it go in the oven?", "BUYER"]);
  assert.deepEqual([await chats.countUnread(buyer), await chats.countUnread(seller)], [0, 1]);

  const seen = await chats.getOne(seller, chatId);
  assert.deepEqual(seen.about, { orderId: null, orderItemId: null, name: mug.title, photo: null, productSlug: mug.slug });
  assert.deepEqual([seen.buyerName, seen.isUnread, seen.last.side, seen.messages.length, seen.hasEarlier], ["Hana B.", true, "BUYER", 1, false]);
  await chats.markRead(seller, chatId, message.id);
  assert.equal(await chats.countUnread(seller), 0);

  await chats.write(seller, chatId, "Yes, up to 200 degrees.");
  assert.equal((await chats.askAboutProduct(buyer.userId, mug.id, "Thank you!")).chatId, chatId);
  const { items, hasMore } = await chats.list(buyer);
  assert.deepEqual([items.length, hasMore, items[0].stall.name, items[0].isUnread, items[0].last.text, items[0].last.side], [1, false, stall.name, true, "Thank you!", "BUYER"]);
  assert.deepEqual((await chats.getOne(buyer, chatId)).messages.map(({ side, text }) => [side, text]), [
    ["BUYER", "Can it go in the oven?"], ["STALL", "Yes, up to 200 degrees."], ["BUYER", "Thank you!"]
  ]);

  // The conversation stays when the product is gone, without a link to it.
  for (const [gone, back] of [
    [() => db.store.update({ where: { id: stall.id }, data: { status: "SUSPENDED" } }), () => db.store.update({ where: { id: stall.id }, data: { status: "APPROVED" } })],
    [() => db.product.update({ where: { id: mug.id }, data: { status: "ARCHIVED" } }), () => undefined]
  ]) {
    await gone();
    assert.deepEqual((await chats.getOne(buyer, chatId)).about, { ...seen.about, productSlug: null });
    await back();
  }

  await db.product.delete({ where: { id: mug.id } });
  assert.equal((await chats.getOne(buyer, chatId)).about.name, mug.title);
  await chats.write(buyer, chatId, "Is it gone?");
});

test("nobody else can read a conversation or write in it", async () => {
  const { buyer, mug } = await createShop();
  const other = await createShop();
  const { chatId, message } = await chats.askAboutProduct(buyer.userId, mug.id, "Hello");
  const strangers = [other.buyer, other.seller, { side: "STALL", userId: buyer.userId }, { side: "BUYER", linkKey: randomUUID() }];

  for (const stranger of strangers) {
    await assert.rejects(chats.getOne(stranger, chatId), { status: 404 });
    await assert.rejects(chats.write(stranger, chatId, "Hello"), { status: 404 });
    await assert.rejects(chats.markRead(stranger, chatId, message.id), { status: 404 });
    assert.deepEqual([(await chats.list(stranger)).items, await chats.countUnread(stranger)], [[], 0]);
  }

  // A message of another conversation doesn't open this one.
  const elsewhere = await chats.askAboutProduct(other.buyer.userId, other.mug.id, "Hello");
  await assert.rejects(chats.markRead(buyer, chatId, elsewhere.message.id), { status: 404 });
  assert.deepEqual((await chats.getOne(buyer, chatId, elsewhere.message.id)).messages.filter(({ id }) => id !== message.id), []);
});

test("each stall in an order has its own conversation, also for someone without an account", async () => {
  const { buyer, mug, seller, stall } = await createShop();
  const other = await createShop();
  const { id: orderId, orderNumber } = await createOrder([mug, other.mug], { buyerId: buyer.userId });
  const theirs = { id: orderId, buyerId: buyer.userId };

  const [first, second, elsewhere] = await Promise.all([
    chats.askAboutOrder(theirs, stall.id, "Where is it?"),
    chats.askAboutOrder(theirs, stall.id, "It hasn’t arrived."),
    chats.askAboutOrder(theirs, other.stall.id, "Thank you, it’s lovely.")
  ]);
  assert.equal(first.chatId, second.chatId);
  assert.notEqual(first.chatId, elsewhere.chatId);
  const order = await new OrdersService(prisma).getBuyerOrder(buyer.userId, orderId);
  assert.deepEqual(new Map(order.chats.map(({ id, storeId }) => [storeId, id])), new Map([[stall.id, first.chatId], [other.stall.id, elsewhere.chatId]]));
  const { items: [sold] } = await new SellerOrdersService(prisma, emailQueue).getAll(seller.userId, {});
  assert.equal(sold.chatId, first.chatId);
  const seen = await chats.getOne(seller, first.chatId);
  assert.deepEqual([seen.about.name, seen.about.orderId, seen.messages.length], [`Order ${orderNumber}`, orderId, 2]);
  assert.equal((await db.orderItem.findUnique({ where: { id: seen.about.orderItemId } })).storeId, stall.id);
  await assert.rejects(chats.askAboutOrder({ id: orderId, buyerId: other.buyer.userId }, stall.id, "Hello"), { status: 404 });
  await assert.rejects(chats.askAboutOrder(theirs, (await createShop()).stall.id, "Hello"), { status: 404 });

  const linkKey = randomUUID();
  const visit = await createOrder([mug], { linkKey, contactName: "Noor Haddad", contactEmail: "noor@example.invalid" });
  const visitor = { side: "BUYER", linkKey };
  const asked = await chats.askAboutOrder({ linkKey }, stall.id, "Can you wrap it?");
  assert.deepEqual([(await chats.getOne(seller, asked.chatId)).buyerName, (await chats.getOne(seller, asked.chatId)).about.orderId], ["Noor H.", visit.id]);
  await chats.write(seller, asked.chatId, "Of course.");
  assert.deepEqual([(await chats.getOne(visitor, asked.chatId)).messages.length, await chats.countUnread(visitor)], [2, 1]);
  await assert.rejects(chats.getOne(visitor, first.chatId), { status: 404 });
});

test("a seller writes first about an order in their stall, and only about that", async () => {
  const { buyer, mug, seller, stall } = await createShop();
  const other = await createShop();
  const { id: orderId } = await createOrder([mug], { buyerId: buyer.userId });

  const [mine, theirs] = await Promise.all([
    chats.writeToBuyer(seller.userId, orderId, "Blue is sold out. Is green fine?"),
    chats.askAboutOrder({ id: orderId, buyerId: buyer.userId }, stall.id, "When will you send it?")
  ]);
  assert.equal(mine.chatId, theirs.chatId);
  assert.deepEqual([await chats.countUnread(buyer), (await dashboard.getDashboard(seller.userId)).waiting.messages], [1, 1]);
  await assert.rejects(chats.writeToBuyer(other.seller.userId, orderId, "Hello"), { status: 404 });
  await assert.rejects(chats.writeToBuyer(buyer.userId, orderId, "Hello"), { status: 404 });
  const own = await createOrder([mug], { buyerId: seller.userId });
  await assert.rejects(chats.writeToBuyer(seller.userId, own.id, "Hello"), { status: 403 });
  const { email: contactEmail } = await db.user.findUnique({ where: { id: seller.userId } });
  const visit = await createOrder([mug], { linkKey: randomUUID(), contactEmail, contactName: "Liya" });
  await assert.rejects(chats.writeToBuyer(seller.userId, visit.id, "Hello"), { status: 403 });
  await assert.rejects(chats.askAboutOrder({ linkKey: visit.linkKey }, stall.id, "Hello"), { status: 403 });

  await db.store.update({ where: { id: stall.id }, data: { status: "SUSPENDED" } });
  await assert.rejects(chats.writeToBuyer(seller.userId, orderId, "Hello"), { status: 404 });
  await assert.rejects(chats.write(seller, mine.chatId, "Hello"), { status: 404 });
});

test("reading goes up to what was on the screen, and never back", async () => {
  const { buyer, mug, seller } = await createShop();
  const { chatId, message: first } = await chats.askAboutProduct(buyer.userId, mug.id, "One");
  const { message: second } = await chats.write(buyer, chatId, "Two");
  assert.ok(second.writtenAt > first.writtenAt);

  await chats.markRead(seller, chatId, first.id);
  assert.equal(await chats.countUnread(seller), 1);
  await Promise.all([chats.markRead(seller, chatId, second.id), chats.markRead(seller, chatId, first.id)]);
  assert.equal(await chats.countUnread(seller), 0);
  await chats.markRead(seller, chatId, first.id);
  assert.equal(await chats.countUnread(seller), 0);
});

test("each side gets one email about everything that waits, until they have read it", async () => {
  const { buyer, mug, seller, stall } = await createShop();
  const { linkKey } = await createOrder([mug], { linkKey: randomUUID(), contactName: "Noor Haddad", contactEmail: "noor@example.invalid" });
  const visitor = { side: "BUYER", linkKey };
  const { chatId, message } = await chats.askAboutOrder({ linkKey }, stall.id, "Where is it?");
  const { email: toStall } = await db.user.findUnique({ where: { id: seller.userId } });
  const { orderNumber } = await db.order.findUnique({ where: { linkKey } });
  /** What went out for this conversation when the server looks so many minutes after now. */
  const sentAfter = async (minutes, id = chatId) => {
    const before = emails.length;
    // Two servers look at the same moment.
    await Promise.all([1, 2].map(() => mailer.sendDue(new Date(Date.now() + minutes * 60_000))));
    return emails.slice(before).filter((job) => job.chatId === id);
  };

  // Someone who has the page open would read it before the email goes out.
  assert.deepEqual(await sentAfter(1), []);
  await chats.write(visitor, chatId, "Hello?");
  assert.deepEqual(await sentAfter(3), [
    { kind: "chat-message", to: toStall, recipientName: "Liya Maker", chatId, linkKey: undefined, forStall: true, from: "Noor H.", about: `order ${orderNumber}`, text: "Where is it?\nHello?" }
  ]);
  const { message: last } = await chats.write(visitor, chatId, "Is anyone there?");
  assert.deepEqual(await sentAfter(3), []);

  // A day later they still haven't read any of it.
  assert.deepEqual((await sentAfter(1441)).map(({ text }) => text), ["Where is it?\nHello?\nIs anyone there?"]);
  assert.deepEqual(await sentAfter(1441), []);
  await chats.markRead(seller, chatId, last.id);
  await chats.write(visitor, chatId, "Thank you.");
  assert.deepEqual((await sentAfter(3)).map(({ text }) => text), ["Thank you."]);

  // What was read before the email went out doesn't need one.
  const { message: answer } = await chats.write(seller, chatId, "It left today.");
  await chats.markRead(visitor, chatId, answer.id);
  assert.deepEqual(await sentAfter(3), []);
  await chats.write(seller, chatId, "It’s with you on Monday.");
  assert.deepEqual((await sentAfter(3)).map(({ forStall, from, linkKey: key, text, to }) => [to, from, forStall, key, text]), [["noor@example.invalid", stall.name, false, linkKey, "It’s with you on Monday."]]);
  assert.ok(message.writtenAt < last.writtenAt);

  // Anyone can sign up with somebody else's address, and answer them from their own stall.
  const asked = await chats.askAboutProduct(buyer.userId, mug.id, "Is it big?");
  await chats.write(seller, asked.chatId, "It holds half a litre.");
  assert.deepEqual((await sentAfter(3, asked.chatId)).map(({ about, forStall }) => [about, forStall]), [[mug.title, true]]);
  await db.user.update({ where: { id: buyer.userId }, data: { emailVerifiedAt: new Date() } });
  assert.deepEqual((await sentAfter(3, asked.chatId)).map(({ linkKey: key, recipientName }) => [key, recipientName]), [[undefined, "Hana Bekele"]]);

  // Nobody gets news about a stall that is gone, or from last week.
  await chats.markRead(seller, chatId, (await chats.write(seller, chatId, "Bye")).message.id);
  await chats.write(visitor, chatId, "Bye!");
  assert.deepEqual((await sentAfter(3 * 1440)).filter(({ forStall }) => forStall), []);
  await db.store.update({ where: { id: stall.id }, data: { status: "SUSPENDED" } });
  assert.deepEqual((await sentAfter(3)).filter(({ forStall }) => forStall), []);
});

test("an administrator reads a conversation only after a report, and can close it", async () => {
  const { buyer, mug, seller, stall } = await createShop();
  const other = await createShop();
  const { userId: adminId } = await createUser("Ada Admin");
  const { chatId } = await chats.askAboutProduct(buyer.userId, mug.id, "Is it big?");
  await chats.write(seller, chatId, "Pay me directly and it’s cheaper.");
  const waiting = async (show) => (await reports.list({ show })).items.filter(({ id }) => id === chatId);

  await assert.rejects(reports.read(adminId, chatId), { status: 404 });
  await assert.rejects(reports.decide(adminId, chatId, { decision: "CLOSE", reason: "No report" }), { status: 409 });
  await assert.rejects(reports.report(other.buyer, chatId, { reason: "SPAM" }), { status: 404 });
  assert.deepEqual(await waiting(), []);

  await Promise.all([1, 2, 3].map(() => reports.report(buyer, chatId, { reason: "PAY_ELSEWHERE", note: "Look at the second one." })));
  await reports.report(seller, chatId, { reason: "OTHER" });
  const [row] = await waiting();
  assert.deepEqual([row.stall.name, row.buyerName, row.closedFor], [stall.name, "Hana B.", null]);
  assert.deepEqual(row.reports.map(({ note, reason, side }) => [side, reason, note]), [["BUYER", "PAY_ELSEWHERE", "Look at the second one."], ["STALL", "OTHER", null]]);
  assert.equal("messages" in row, false);
  const { messages } = await reports.read(adminId, chatId);
  assert.deepEqual(messages.map(({ side }) => side), ["BUYER", "STALL"]);
  // The log can't be avoided by asking for the earlier ones first.
  assert.equal((await reports.read(adminId, chatId, messages[1].id)).messages.length, 1);

  // Nothing wrong: the administrator can't read on, and people can still write.
  await reports.decide(adminId, chatId, { decision: "KEEP" });
  await assert.rejects(reports.read(adminId, chatId), { status: 404 });
  await chats.write(buyer, chatId, "No, thank you.");

  await reports.report(buyer, chatId, { reason: "PAY_ELSEWHERE" });
  const before = emails.length;
  const decided = await Promise.allSettled([1, 2].map(() => reports.decide(adminId, chatId, { decision: "CLOSE", reason: "Asked for money outside Velabro." })));
  assert.deepEqual(decided.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
  assert.deepEqual(emails.slice(before).map(({ about, forStall, from, kind, reason }) => [kind, forStall, from, about, reason]).sort((a, b) => a[1] - b[1]), [
    ["chat-closed", false, stall.name, mug.title, "Asked for money outside Velabro."], ["chat-closed", true, "Hana B.", mug.title, "Asked for money outside Velabro."]
  ]);
  await assert.rejects(chats.write(buyer, chatId, "Hello?"), { status: 409 });
  await assert.rejects(chats.write(seller, chatId, "Hello?"), { status: 409 });
  await assert.rejects(chats.askAboutProduct(buyer.userId, mug.id, "Hello?"), { status: 409 });
  await assert.rejects(reports.report(seller, chatId, { reason: "OTHER" }), { status: 409 });
  assert.deepEqual([(await chats.getOne(buyer, chatId)).closedFor, (await chats.getOne(buyer, chatId)).messages.length], ["Asked for money outside Velabro.", 3]);
  assert.deepEqual([(await waiting()).length, (await waiting("closed")).length, (await reports.read(adminId, chatId)).messages.length], [0, 1, 3]);

  await reports.decide(adminId, chatId, { decision: "OPEN" });
  await chats.write(seller, chatId, "I’m sorry.");
  await assert.rejects(reports.read(adminId, chatId), { status: 404 });
  const log = await db.auditLog.findMany({ where: { entityId: chatId, actorUserId: adminId }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(log.map(({ action }) => action), ["ADMIN_CHAT_READ", "ADMIN_CHAT_READ", "ADMIN_CHAT_KEEP", "ADMIN_CHAT_CLOSE", "ADMIN_CHAT_READ", "ADMIN_CHAT_OPEN"]);
  assert.deepEqual(log[2].metadata, { reports: [{ side: "BUYER", reason: "PAY_ELSEWHERE" }, { side: "STALL", reason: "OTHER" }] });
});

test("the one that waits longest is first, and two administrators can't both decide", async () => {
  const { buyer, mug, seller, stall } = await createShop();
  const { userId: adminId } = await createUser("Ada Admin");
  const { id: orderId } = await createOrder([mug], { buyerId: buyer.userId });
  const { chatId: first } = await chats.askAboutProduct(buyer.userId, mug.id, "One");
  const { chatId: second } = await chats.askAboutOrder({ id: orderId, buyerId: buyer.userId }, stall.id, "Two");
  await reports.report(buyer, first, { reason: "RUDE" });
  await reports.report(buyer, second, { reason: "RUDE" });
  // Writing on doesn't move it to the end.
  await chats.write(seller, first, "Three");
  assert.deepEqual((await reports.list({})).items.map(({ id }) => id).filter((id) => id === first || id === second), [first, second]);

  const decided = await Promise.allSettled([
    reports.decide(adminId, first, { decision: "KEEP" }), reports.decide(adminId, first, { decision: "CLOSE", reason: "It was rude." }), reports.report(seller, first, { reason: "OTHER" })
  ]);
  assert.equal(decided.slice(0, 2).filter(({ status }) => status === "fulfilled").length >= 1, true);
  const { closedAt, reportedAt, reports: left } = await db.chat.findUnique({ where: { id: first }, include: { reports: true } });
  // A report that nobody decided about is still there for the next one, and a closed one has none.
  assert.equal(Boolean(reportedAt), left.length > 0);
  assert.equal(Boolean(closedAt && left.length), false);

  // The seller of a stall that we closed too can't read it, so the email would send them nowhere.
  await db.store.update({ where: { id: stall.id }, data: { status: "SUSPENDED" } });
  const before = emails.length;
  await reports.decide(adminId, second, { decision: "CLOSE", reason: "It was rude." });
  assert.deepEqual(emails.slice(before).map(({ forStall }) => forStall), [false]);
});

test("long conversations and long lists come in pages", async () => {
  const { buyer, mug, seller, stall } = await createShop();
  const { chatId } = await chats.askAboutProduct(buyer.userId, mug.id, "0");
  const lastWeek = Date.now() - 7 * 86_400_000;
  await db.chatMessage.updateMany({ where: { chatId }, data: { createdAt: new Date(lastWeek) } });
  await db.chatMessage.createMany({ data: Array.from({ length: 64 }, (_, n) => ({ chatId, side: n % 2 ? "BUYER" : "STALL", text: String(n + 1), createdAt: new Date(lastWeek + n + 1) })) });

  const newest = await chats.getOne(buyer, chatId);
  const earlier = await chats.getOne(buyer, chatId, newest.messages[0].id);
  const oldest = await chats.getOne(buyer, chatId, earlier.messages[0].id);
  assert.deepEqual([newest.hasEarlier, earlier.hasEarlier, oldest.hasEarlier], [true, true, false]);
  assert.deepEqual([...oldest.messages, ...earlier.messages, ...newest.messages].map(({ text }) => Number(text)), Array.from({ length: 65 }, (_, n) => n));

  for (let n = 0; n < 20; n += 1) {
    const { id: orderId } = await createOrder([mug], { buyerId: buyer.userId });
    await chats.askAboutOrder({ id: orderId, buyerId: buyer.userId }, stall.id, `Order ${n}`);
  }

  await chats.write(seller, chatId, "Last of all");
  const [one, two] = [await chats.list(seller, 1), await chats.list(seller, 2)];
  assert.deepEqual([one.items.length, one.hasMore, two.items.length, two.hasMore], [20, true, 1, false]);
  assert.deepEqual([one.items[0].id, one.items[1].last.text, two.items[0].last.text], [chatId, "Order 19", "Order 0"]);
});

test("nobody writes to their own stall, to one that was closed, or without an end", async () => {
  const { buyer, mug, seller, stall } = await createShop();
  await assert.rejects(chats.askAboutProduct(seller.userId, mug.id, "Hello"), { status: 403 });
  const own = await createOrder([mug], { buyerId: seller.userId });
  await assert.rejects(chats.askAboutOrder({ id: own.id, buyerId: seller.userId }, stall.id, "Hello"), { status: 403 });
  const draft = await createProduct(stall, { status: "DRAFT" });
  await assert.rejects(chats.askAboutProduct(buyer.userId, draft.id, "Hello"), { status: 404 });

  // All at the same moment, so that nobody gets past the limit by being quick.
  const { chatId } = await chats.askAboutProduct(buyer.userId, mug.id, "0");
  const wrote = await Promise.allSettled(Array.from({ length: 34 }, (_, n) => chats.write(buyer, chatId, String(n + 1))));
  assert.deepEqual([wrote.filter(({ status }) => status === "fulfilled").length, new Set(wrote.map(({ reason }) => reason?.status)).has(429)], [29, true]);
  await chats.write(seller, chatId, "The stall can still answer.");

  const mugs = await Promise.all(Array.from({ length: 12 }, () => createProduct(stall)));
  const asked = await Promise.allSettled(mugs.map(({ id }) => chats.askAboutProduct(buyer.userId, id, "And this one?")));
  assert.deepEqual([asked.filter(({ status }) => status === "fulfilled").length, asked.find(({ reason }) => reason).reason.status], [9, 429]);

  const { id: orderId } = await createOrder([mug], { buyerId: buyer.userId });
  await db.store.update({ where: { id: stall.id }, data: { status: "SUSPENDED" } });
  await assert.rejects(chats.write(buyer, chatId, "Hello?"), { status: 409 });
  await assert.rejects(chats.askAboutOrder({ id: orderId, buyerId: buyer.userId }, stall.id, "Hello?"), { status: 409 });
  assert.equal(await db.chat.count({ where: { orderId } }), 0);
  await assert.rejects(chats.getOne(seller, chatId), { status: 404 });
  // What was written stays there for the buyer.
  assert.equal((await chats.getOne(buyer, chatId)).messages.length, 30);
});

async function createUser(fullName = "Hana Bekele") {
  const { email, id: userId } = await db.user.create({ data: { email: `${randomUUID()}@example.invalid`, fullName, passwordHash: "x" } });

  return { email, userId };
}

/** A stall with something in it, its seller, and someone who looks around. */
async function createShop() {
  const [{ userId: buyerId }, { userId: sellerId }] = [await createUser(), await createUser("Liya Maker")];
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { userId: sellerId, status: "APPROVED" } });
  const stall = await db.store.create({ data: { sellerProfileId, name: `Stall ${randomUUID()}`, slug: randomUUID(), description: "Fixture" } });

  return { buyer: { side: "BUYER", userId: buyerId }, mug: await createProduct(stall), seller: { side: "STALL", userId: sellerId }, stall };
}

const createProduct = (stall, data = {}) =>
  db.product.create({
    data: { storeId: stall.id, categoryId, title: `Mug ${randomUUID()}`, slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 9, status: "APPROVED", ...data }
  });

const createOrder = (products, data) =>
  db.order.create({
    data: {
      orderNumber: randomUUID(), status: "PAID", subtotalCents: 1000, totalCents: 1000, shippingAddress: {}, ...data,
      items: { create: products.map(({ id, storeId, title }) => ({ storeId, productId: id, productTitle: title, unitPriceCents: 1000, quantity: 1, totalCents: 1000 })) }
    }
  });
