// Someone closes their account: nothing about them stays, what was sold does, and nobody disappears in the middle of something.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { hash } = require("bcryptjs");

const { AdminOrdersService } = require("../apps/api/dist/modules/admin-orders/admin-orders.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { AuthService } = require("../apps/api/dist/modules/auth/auth.service");
const { EmailActionRateLimitService } = require("../apps/api/dist/modules/auth/email-action-rate-limit.service");
const { JwtTokenService } = require("../apps/api/dist/modules/auth/jwt-token.service");
const { LoginRateLimitService } = require("../apps/api/dist/modules/auth/login-rate-limit.service");
const { PasswordService } = require("../apps/api/dist/modules/auth/password.service");
const { ChatsService } = require("../apps/api/dist/modules/chats/chats.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ReviewsService } = require("../apps/api/dist/modules/reviews/reviews.service");
const { CloseAccountService } = require("../apps/api/dist/modules/users/close-account.service");
const { accessSecret, database } = require("./browser/fixture.cjs");

const settings = { DATABASE_URL: database, JWT_ACCESS_SECRET: accessSecret, JWT_REFRESH_SECRET: "close-refresh-" + randomUUID() };
const config = { get: (key) => settings[key] };
const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService(config);
const emails = [];
const emailQueue = { enqueue: async (_id, job) => emails.push(job) };
const auth = new AuthService(config, new JwtTokenService(config), new PasswordService(), prisma, { create: async () => {} }, new LoginRateLimitService(config), emailQueue, new EmailActionRateLimitService());
const closing = new CloseAccountService(prisma, auth, new AuditLogsService(prisma), emailQueue);
const chats = new ChatsService(prisma);
const password = "Close-" + randomUUID();
const DAY = 86_400_000;
const daysAgo = (days) => new Date(Date.now() - days * DAY);

let categoryId, passwordHash;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Closing fixture", slug: randomUUID() } })).id;
  passwordHash = await hash(password, 4);
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("nothing in the whole database says who it was, and what was sold stays", async () => {
  const mark = randomUUID().slice(0, 8);
  const secrets = { name: `Hana${mark}`, email: `hana-${mark}@example.invalid`, phone: `+251 911 ${mark}`, home: `12 Rose${mark} Street`, label: `Mum${mark}` };
  const { id } = await createUser({ email: secrets.email, fullName: `${secrets.name} Bekele`, phone: secrets.phone });
  const { mug, sellerId, stall } = await createStall();
  const sentTo = { line1: "7 Parcel Road", line2: null, city: "Adama", state: null, country: "Ethiopia", postalCode: null };
  const shippingAddress = { id: "address", label: secrets.label, ...sentTo, phone: secrets.phone };

  await db.address.create({ data: { userId: id, label: secrets.label, line1: secrets.home, city: "Addis Ababa", country: "Ethiopia", phone: secrets.phone, isDefault: true } });
  await db.cart.create({ data: { userId: id, items: { create: { productId: mug.id, quantity: 1 } } } });
  await db.savedProduct.create({ data: { userId: id, productId: mug.id } });
  await db.storeFollow.create({ data: { userId: id, storeId: stall.id } });
  await db.stockAlert.create({ data: { email: secrets.email, productId: mug.id } });
  await db.notification.create({ data: { userId: id, title: `Hi ${secrets.name}`, message: "Your order is on its way." } });
  await db.sellerApplication.create({ data: { userId: id, storeName: `${secrets.name}’s mugs`, storeDescription: "Mugs", phone: secrets.phone, address: secrets.home, status: "REJECTED" } });
  const order = await createOrder(id, mug, "DELIVERED", { contactName: `${secrets.name} Bekele`, shippingAddress });
  await db.payment.create({ data: { buyerId: id, orderId: order.id, providerRef: randomUUID(), amountCents: 1000, status: "PAID", checkoutSnapshot: { items: [], shippingAddress } } });
  await db.payment.create({ data: { buyerId: id, providerRef: randomUUID(), amountCents: 1000, status: "EXPIRED", checkoutSnapshot: { items: [], shippingAddress: { ...shippingAddress, line1: secrets.home } } } });
  await db.review.create({ data: { productId: mug.id, buyerId: id, orderItemId: order.items[0].id, rating: 5, comment: "It keeps the coffee warm." } });
  const { chatId } = await chats.askAboutOrder({ id: order.id, buyerId: id }, stall.id, "Thank you, it came today.");
  await signIn(secrets.email);

  assert.deepEqual((await whereIs(Object.values(secrets))).sort(), ["addresses", "notifications", "orders", "payments", "seller_applications", "stock_alerts", "users"]);
  await closing.close(id, password);
  assert.deepEqual(await whereIs(Object.values(secrets)), []);

  const kept = await db.order.findUnique({ where: { id: order.id }, include: { payment: true } });
  assert.deepEqual([kept.buyerId, kept.totalCents, kept.shippingAddress, kept.payment.checkoutSnapshot], [id, 1000, sentTo, { items: [], shippingAddress: { country: "Ethiopia" } }]);
  assert.deepEqual((await new AdminOrdersService(prisma).getOne(order.id)).buyer, { id, fullName: "Closed account", email: "", phone: null });
  assert.deepEqual((await new ReviewsService(prisma).listForProduct(mug.id, 1)).items.map(({ comment, name }) => [name, comment]), [["A buyer", "It keeps the coffee warm."]]);

  // The stall still has what they wrote, and hears that nobody would read an answer.
  const seller = { side: "STALL", userId: sellerId };
  const chat = await chats.getOne(seller, chatId);
  assert.deepEqual([chat.buyerName, chat.isBuyerGone, chat.messages[0].text], ["A buyer", true, "Thank you, it came today."]);
  await assert.rejects(chats.write(seller, chatId, "Enjoy it!"), { status: 409, message: "This buyer closed their account, so nobody would read your message." });
});

test("the old sign-in and the old password lead nowhere, and the address is free again", async () => {
  const { email, id } = await createUser();
  const { refreshToken } = await signIn(email);

  await closing.close(id, password);
  assert.deepEqual(emails.at(-1), { kind: "account-closed", to: email, recipientName: "Hana Bekele" });
  assert.equal(await db.auditLog.count({ where: { action: "ACCOUNT_CLOSED", actorUserId: id, entityId: id } }), 1);

  await assert.rejects(auth.refresh(refreshToken), { status: 401 });
  await assert.rejects(signIn(email), { status: 401 });
  const { email: address } = await db.user.findUnique({ where: { id } });

  for (const guess of [password, "", "closed"]) {
    await assert.rejects(auth.login({ email: address, password: guess }), { status: 401 });
  }

  const again = await auth.register({ email, fullName: "Hana Bekele", password });
  assert.notEqual(again.user.id, id);
});

test("a sign-in from the very moment that it closed can't be renewed", async () => {
  const { email, id } = await createUser();
  const { refreshToken } = await signIn(email);

  await db.user.update({ where: { id }, data: { closedAt: new Date() } });
  await assert.rejects(auth.refresh(refreshToken), { status: 401 });
});

test("it takes the right password", async () => {
  const { email, id } = await createUser();

  await assert.rejects(closing.close(id, "Not-" + password), { status: 403, message: "That isn’t your password." });
  assert.equal((await db.user.findUnique({ where: { id } })).email, email);
  assert.equal((await signIn(email)).user.id, id);
});

test("nobody goes while something they bought, or their money, is still on its way", async () => {
  const { mug, stall } = await createStall();
  const notYet = { status: 409, message: /hasn’t arrived yet/ };
  const cases = [
    ["PAID", {}, {}, notYet],
    ["PROCESSING", {}, {}, notYet],
    ["SHIPPED", { sentAt: daysAgo(3) }, {}, notYet],
    // Nobody said that it arrived, and the buyer had weeks to say that it never came.
    ["SHIPPED", { sentAt: daysAgo(22) }, {}, null],
    ["DELIVERED", {}, {}, null],
    ["CANCELLED", {}, {}, null],
    ["DELIVERED", {}, { returns: { create: { storeId: stall.id, reason: "FAULTY", status: "ASKED" } } }, { status: 409, message: /a return that isn’t finished/ }],
    ["DELIVERED", {}, { returns: { create: { storeId: stall.id, reason: "FAULTY", status: "REFUSED", answeredBy: "SELLER", helpAskedAt: new Date() } } }, { status: 409, message: /a return that isn’t finished/ }],
    ["DELIVERED", {}, { returns: { create: { storeId: stall.id, reason: "FAULTY", status: "WITHDRAWN" } } }, null],
    ["CANCELLED", {}, { refunds: { create: { storeId: stall.id, decidedBy: "SELLER", amountCents: 1000, status: "FAILED" } } }, { status: 409, message: /money is still on its way back/ }],
    ["CANCELLED", {}, { refunds: { create: { storeId: stall.id, decidedBy: "SELLER", amountCents: 1000, status: "SENT" } } }, null]
  ];

  await Promise.all(
    cases.map(async ([status, item, data, problem]) => {
      const { id } = await createUser();
      await createOrder(id, mug, status, data, item);
      const close = closing.close(id, password);

      await (problem ? assert.rejects(close, problem, `${status} ${JSON.stringify(data)}`) : close);
      assert.equal((await db.user.findUnique({ where: { id } })).closedAt === null, Boolean(problem), `${status} ${JSON.stringify(data)}`);
    })
  );
});

test("nobody goes while a payment can still come in, or has to go back", async () => {
  const payment = (data) => db.payment.create({ data: { providerRef: randomUUID(), amountCents: 1000, ...data } });
  const [mine, fromVisit, owed] = [await createUser(), await createUser(), await createUser()];

  await payment({ buyerId: mine.id });
  // A visitor's payment page was open while their cart moved to this account.
  await payment({ cartId: (await db.cart.create({ data: { userId: fromVisit.id } })).id });
  await payment({ buyerId: owed.id, status: "PAID", refundReason: "Sold out: Mug" });

  await assert.rejects(closing.close(mine.id, password), { status: 409, message: /can still be paid/ });
  await assert.rejects(closing.close(fromVisit.id, password), { status: 409, message: /can still be paid/ });
  await assert.rejects(closing.close(owed.id, password), { status: 409, message: /money is still on its way back/ });
});

test("someone with a stall, or in the team, can't do it alone. Someone who only asked for a stall can", async () => {
  const { sellerId } = await createStall();
  const [helper, applicant] = [await createUser({ role: "SUPPORT" }), await createUser({ role: "PENDING_SELLER" })];
  await db.sellerApplication.create({ data: { userId: applicant.id, storeName: "Mugs", storeDescription: "Mugs", phone: "+251 911 000 000", address: "Adama" } });

  await assert.rejects(closing.close(sellerId, password), { status: 409, message: /^You have a stall/ });
  await assert.rejects(closing.close(helper.id, password), { status: 409, message: /^You’re in the marketplace’s team/ });
  await closing.close(applicant.id, password);
  assert.deepEqual([await db.sellerApplication.count({ where: { userId: applicant.id } }), (await db.user.findUnique({ where: { id: applicant.id } })).role], [0, "BUYER"]);
});

test("an address that is being saved at that moment doesn't stay behind", async () => {
  const { id } = await createUser();
  let saved;
  const saving = db.$transaction(async (tx) => {
    await tx.address.create({ data: { userId: id, label: "Home", line1: "1 Late Street", city: "Adama", country: "Ethiopia" } });
    await new Promise((resolve) => (saved = resolve));
  });

  while (!saved) await new Promise((resolve) => setTimeout(resolve, 5));
  const close = closing.close(id, password);
  await new Promise((resolve) => setTimeout(resolve, 300));
  saved();
  await Promise.all([saving, close]);
  assert.equal(await db.address.count({ where: { userId: id } }), 0);
});

const signIn = (email) => auth.login({ email, password });
const createUser = (data = {}) => db.user.create({ data: { email: randomUUID() + "@example.invalid", fullName: "Hana Bekele", passwordHash, emailVerifiedAt: new Date(), ...data } });

async function createStall() {
  const { id: sellerId } = await createUser({ fullName: "Liya Maker", role: "SELLER" });
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { userId: sellerId, status: "APPROVED" } });
  const stall = await db.store.create({ data: { sellerProfileId, name: `Stall ${randomUUID()}`, slug: randomUUID(), description: "Fixture" } });
  const mug = await db.product.create({ data: { storeId: stall.id, categoryId, title: "Mug", slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 9, status: "APPROVED" } });

  return { mug, sellerId, stall };
}

const createOrder = (buyerId, { id: productId, storeId }, status, data = {}, item = {}) =>
  db.order.create({
    data: {
      buyerId, orderNumber: randomUUID(), status, subtotalCents: 1000, totalCents: 1000, shippingAddress: {}, placedAt: daysAgo(30), ...data,
      items: { create: { storeId, productId, productTitle: "Mug", unitPriceCents: 1000, quantity: 1, totalCents: 1000, sellerFulfillmentStatus: status, ...item } }
    },
    include: { items: true }
  });

/** Every table with a row that has one of these words anywhere in it. */
async function whereIs(words) {
  const tables = await db.$queryRaw`SELECT "table_name" AS "name" FROM "information_schema"."tables" WHERE "table_schema" = 'public' AND "table_type" = 'BASE TABLE'`;
  const found = [];

  for (const { name } of tables) {
    const [{ count }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS "count" FROM "${name}" AS "row" WHERE EXISTS (SELECT 1 FROM unnest($1::text[]) AS "word" WHERE position(lower("word") IN lower("row"::text)) > 0)`, words);
    if (count) found.push(name);
  }

  return found;
}
