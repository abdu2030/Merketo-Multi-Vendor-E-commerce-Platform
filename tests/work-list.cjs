// Whatever waits for an administrator is in one list, and whoever has waited longest comes first.
// These tests run the compiled code against a real PostgreSQL database, which can already hold things that wait.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { AdminDashboardService } = require("../apps/api/dist/modules/admin-dashboard/admin-dashboard.service");
const { AdminWorkService } = require("../apps/api/dist/modules/admin-dashboard/admin-work.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ReportedReviewsService } = require("../apps/api/dist/modules/reviews/reported-reviews.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const work = new AdminWorkService(prisma);
const stats = () => new AdminDashboardService(prisma).getStats();
const reviews = new ReportedReviewsService(prisma, {}, {}, {});

// Long before anything else in the database, so these are always on the first page.
const day = (number) => new Date(Date.UTC(2001, 0, number));
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000);

let buyer;
let categoryId;
let stall;
let other;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Work fixture", slug: randomUUID() } })).id;
  buyer = await db.user.create({ data: { email: `buyer-${randomUUID()}@example.invalid`, fullName: "Bethel Buyer", passwordHash: "unused" } });
  [stall, other] = [await createStall("Harar Weaves"), await createStall("Blue Nile Clay")];
});

after(async () => {
  const theirs = { storeId: { in: [stall.id, other.id] } };
  // Other tests share this database, and nobody should find these at the top of the list.
  await db.sellerApplication.deleteMany({ where: { userId: buyer.id } });
  await db.payment.deleteMany({ where: { providerRef: { startsWith: "work-" } } });
  await db.payout.deleteMany({ where: theirs });
  await db.chat.deleteMany({ where: theirs });
  await db.order.deleteMany({ where: { buyerId: buyer.id } });
  await db.product.deleteMany({ where: theirs });
  await Promise.all([db.$disconnect(), prisma.$disconnect()]);
});

test("everything that waits is in one list, and whoever waits longest is first", async () => {
  const mug = await createProduct({ title: "Mug" });
  const before = await stats();
  const vase = await createProduct({ title: "Vase", status: "PENDING_REVIEW", updatedAt: day(8) });
  const application = await apply({ storeName: "Kiln", createdAt: day(3) });
  const [asked, unanswered, unpaid] = [
    await createReturn({ status: "REFUSED", answeredBy: "SELLER", helpAskedAt: day(9), createdAt: day(1) }),
    await createReturn({ status: "ASKED", createdAt: day(2), reason: "NOT_ARRIVED" }),
    await createReturn({ status: "SENT", sentAt: day(10), createdAt: day(1) })
  ];
  const review = await createReview("Mug", [day(11), day(5)]);
  const chat = await db.chat.create({ data: { storeId: stall.id, buyerId: buyer.id, productId: mug.id, reportedAt: day(4) } });
  const payment = await createPayment({ createdAt: day(7), refundRef: "re_refused" });
  const refund = await createRefund({ status: "FAILED", createdAt: day(6) });
  const often = await createRefund({ status: "OWED", attempts: 3, createdAt: day(12) });
  const back = await createPayout(stall, { dueOn: day(19), status: "FAILED", amountCents: 700 });
  await createPayout(stall, { dueOn: day(26), amountCents: 5900 });
  await createPayout(other, { dueOn: day(26), amountCents: 4100 });

  const { items } = await work.list({});
  const order = (of) => ({ orderId: of.orderId, orderNumber: of.order.orderNumber, person: "Bethel Buyer" });

  assert.deepEqual(items.slice(0, 12), [
    { kind: "RETURN", id: unanswered.id, since: day(2), why: "NO_ANSWER", isMissing: true, stall: "Harar Weaves", ...order(unanswered) },
    { kind: "APPLICATION", id: application.id, since: day(3), stall: "Kiln", person: "Bethel Buyer" },
    { kind: "CHAT", id: chat.id, since: day(4), stall: "Harar Weaves", person: "Bethel Buyer" },
    // Since the first report, however new the last one is.
    { kind: "REVIEW", id: review.id, since: day(5), title: "Mug", stall: "Harar Weaves" },
    { kind: "REFUND", id: refund.id, since: day(6), amountCents: 2000, currency: "USD", isRefused: true, ...order(refund) },
    { kind: "PAYMENT", id: payment.id, since: day(7), amountCents: 3300, currency: "USD", isRefused: true, person: "Vera Visitor" },
    { kind: "PRODUCT", id: vase.id, since: day(8), title: "Vase", stall: "Harar Weaves" },
    { kind: "RETURN", id: asked.id, since: day(9), why: "ASKED_US", isMissing: false, stall: "Harar Weaves", ...order(asked) },
    { kind: "RETURN", id: unpaid.id, since: day(10), why: "NO_MONEY", isMissing: false, stall: "Harar Weaves", ...order(unpaid) },
    { kind: "REFUND", id: often.id, since: day(12), amountCents: 2000, currency: "USD", isRefused: false, ...order(often) },
    { kind: "RETURNED_PAYOUT", id: back.id, since: day(19), amountCents: 700, currency: "USD", stall: "Harar Weaves" },
    // Whoever goes to the bank sends a whole Friday at once.
    { kind: "PAYOUTS", id: "2001-01-26-USD", since: day(26), day: "2001-01-26", stalls: 2, amountCents: 10000, currency: "USD" }
  ]);

  const old = ({ since }) => since < day(31);
  const kindsIn = async (show) => (await work.list({ show })).items.filter(old).map(({ kind }) => kind);
  assert.deepEqual(await kindsIn("stalls"), ["APPLICATION"]);
  assert.deepEqual(await kindsIn("products"), ["PRODUCT"]);
  assert.deepEqual(await kindsIn("returns"), ["RETURN", "RETURN", "RETURN"]);
  assert.deepEqual(await kindsIn("reports"), ["CHAT", "REVIEW"]);
  assert.deepEqual(await kindsIn("money"), ["REFUND", "PAYMENT", "REFUND", "RETURNED_PAYOUT", "PAYOUTS"]);

  // The menu counts the same things.
  const now = await stats();
  const more = (name) => now[name] - before[name];
  assert.deepEqual(["stuckRefunds", "stuckPayments", "waitingReturns", "reportedReviews", "reportedChats", "unsentPayouts", "payoutTasks"].map(more), [2, 1, 3, 1, 1, 3, 2]);
  assert.equal(now.pendingApprovals.total - before.pendingApprovals.total, 2);
  // Money that has to go back to a buyer isn't earned.
  assert.equal(now.revenue.totalPaidCents - before.revenue.totalPaidCents, 0);

  // The page about reviews can show only the one that the list leads to.
  assert.deepEqual((await reviews.list({ id: review.id })).items.map(({ id }) => id), [review.id]);
  assert.deepEqual((await reviews.list({ id: review.id, show: "taken-down" })).items, []);
});

test("nothing is in the list before or after it needs an administrator", async () => {
  const before = await stats();
  const mug = await createProduct({ title: "Another mug", updatedAt: day(1) });
  const ids = [
    mug,
    await createProduct({ status: "REJECTED", updatedAt: day(1) }),
    await createProduct({ status: "DRAFT", updatedAt: day(1) }),
    await apply({ status: "REJECTED", createdAt: day(1) }),
    // The stall still has time to answer, and the parcel to arrive.
    await createReturn({ status: "ASKED", createdAt: daysAgo(2) }),
    await createReturn({ status: "SENT", sentAt: daysAgo(9), createdAt: day(1) }),
    await createReturn({ status: "ACCEPTED", createdAt: day(1) }),
    // The buyer didn't ask us, or we have already decided.
    await createReturn({ status: "REFUSED", answeredBy: "SELLER", createdAt: day(1) }),
    await createReturn({ status: "REFUSED", answeredBy: "ADMIN", helpAskedAt: day(1), createdAt: day(1) }),
    await createReview("Mug", []),
    await createReview("Mug", [day(1)], "REJECTED"),
    await db.chat.create({ data: { storeId: stall.id, buyerId: buyer.id, productId: mug.id, createdAt: day(1) } }),
    await db.chat.create({ data: { storeId: other.id, buyerId: buyer.id, reportedAt: day(1), closedAt: day(2), closedFor: "Rude" } }),
    // Still on its way, or tried only twice.
    await createPayment({ createdAt: new Date(Date.now() - 30 * 60_000) }),
    await createPayment({ createdAt: day(1), refundRef: "re_1", status: "REFUNDED" }),
    await createPayment({ createdAt: day(1), refundReason: null, status: "EXPIRED" }),
    await createRefund({ status: "SENT", createdAt: day(1) }),
    await createRefund({ status: "OWED", attempts: 2, createdAt: day(1) })
  ].map(({ id }) => id);
  await createPayout(other, { dueOn: day(5), status: "PAID", amountCents: 100 });

  const { items } = await work.list({});
  assert.deepEqual(items.filter(({ day: friday, id }) => ids.includes(id) || friday === "2001-01-05"), []);
  const now = await stats();
  for (const name of ["stuckRefunds", "stuckPayments", "waitingReturns", "reportedReviews", "reportedChats", "unsentPayouts", "payoutTasks"]) assert.equal(now[name], before[name], name);
  assert.equal(now.pendingApprovals.total, before.pendingApprovals.total);
});

test("a long list comes in pages, with everything once", async () => {
  // All of them came in the same second, so only their ids tell them apart.
  await db.sellerApplication.createMany({ data: Array.from({ length: 45 }, () => ({ userId: buyer.id, storeName: "Page", storeDescription: "Fixture", phone: "1", address: "1", createdAt: new Date(0) })) });

  const pages = [await work.list({}), await work.list({ page: 2 }), await work.list({ page: 3 })];
  assert.deepEqual(pages.map(({ items }) => items.filter(({ stall: name }) => name === "Page").length), [20, 20, 5]);
  assert.equal(new Set(pages.flatMap(({ items }) => items).map(({ id }) => id)).size, pages.flatMap(({ items }) => items).length);
  assert.deepEqual(pages.slice(0, 2).map(({ hasMore }) => hasMore), [true, true]);

  const others = (await db.sellerApplication.count({ where: { status: "PENDING", storeName: { not: "Page" } } })) + 45;
  const lastPage = Math.ceil(others / 20);
  const last = await work.list({ page: lastPage, show: "stalls" });
  assert.deepEqual([last.items.length, last.hasMore], [others - (lastPage - 1) * 20, false]);
  assert.deepEqual(await work.list({ page: lastPage + 1, show: "stalls" }), { items: [], hasMore: false });
});

async function createStall(name) {
  const key = randomUUID();
  const { sellerProfile } = await db.user.create({
    data: { email: `maker-${key}@example.invalid`, fullName: "Maker", passwordHash: "unused", role: "SELLER",
      sellerProfile: { create: { status: "APPROVED", store: { create: { name, slug: key, description: "Fixture", status: "APPROVED" } } } } },
    include: { sellerProfile: { include: { store: true } } }
  });

  return sellerProfile.store;
}

const createProduct = (data) =>
  db.product.create({ data: { title: "Thing", slug: randomUUID(), description: "Fixture", priceCents: 2000, stockQuantity: 5, status: "APPROVED", categoryId, storeId: stall.id, ...data } });

const apply = (data) => db.sellerApplication.create({ data: { userId: buyer.id, storeName: "Stall", storeDescription: "Fixture", phone: "1", address: "1", ...data } });

const createOrder = () =>
  db.order.create({ data: { orderNumber: randomUUID(), buyerId: buyer.id, status: "PAID", subtotalCents: 2000, totalCents: 2000, shippingAddress: {} } });

const createReturn = async (data) =>
  db.orderReturn.create({ data: { orderId: (await createOrder()).id, storeId: stall.id, reason: "FAULTY", ...data }, include: { order: true } });

const createRefund = async (data) =>
  db.refund.create({ data: { orderId: (await createOrder()).id, storeId: stall.id, decidedBy: "SELLER", amountCents: 2000, ...data }, include: { order: true } });

/** Someone without an account paid, and there is no order. */
const createPayment = (data) =>
  db.payment.create({ data: { providerRef: "work-" + randomUUID(), amountCents: 3300, status: "PAID", refundReason: "Sold out: Mug", checkoutSnapshot: { contact: { fullName: "Vera Visitor", email: "vera@example.invalid" } }, ...data } });

const createPayout = ({ id: storeId }, data) => db.payout.create({ data: { storeId, ...data } });

/** Nobody reviews the same thing twice, so each is about a new one. */
const createReview = async (title, reportedAt, status = "APPROVED") =>
  db.review.create({ data: { productId: (await createProduct({ title })).id, buyerId: buyer.id, rating: 1, comment: "Fixture", status, reports: { create: reportedAt.map((createdAt) => ({ reason: "RUDE", createdAt })) } } });
