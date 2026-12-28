// A review counts for a product and a stall, so only someone who had the thing in their hands writes one, and only once.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { AdminDashboardService } = require("../apps/api/dist/modules/admin-dashboard/admin-dashboard.service");
const { AuditLogsService } = require("../apps/api/dist/modules/audit-logs/audit-logs.service");
const { OrdersService } = require("../apps/api/dist/modules/orders/orders.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ReportedReviewsService } = require("../apps/api/dist/modules/reviews/reported-reviews.service");
const { ReviewsService } = require("../apps/api/dist/modules/reviews/reviews.service");
const { SellerReviewsService } = require("../apps/api/dist/modules/reviews/seller-reviews.service");
const { BuyerReviewsService } = require("../apps/api/dist/modules/reviews/buyer-reviews.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const auditLogs = new AuditLogsService(prisma, { log: () => {} });
const orders = new OrdersService(prisma);
const news = [];
const emails = [];
const deleted = [];
const cloudinary = {
  uploadImage: async (file, folder) => ({ url: "https://photos.example.test/" + randomUUID() + ".jpg", publicId: folder + "/" + randomUUID() }),
  deleteImage: async (publicId) => void deleted.push(publicId)
};
const reviews = new BuyerReviewsService(prisma, auditLogs, cloudinary, { create: async (one) => void news.push(one) });
const shop = new ReviewsService(prisma);
const emailQueue = { enqueue: async (id, job) => void emails.push({ id, ...job }) };
const replies = new SellerReviewsService(prisma, auditLogs, emailQueue);
const reports = new ReportedReviewsService(prisma, auditLogs, emailQueue, { create: async (one) => void news.push(one) });
const words = "It pours well and never drips.";

let categoryId;
let stall;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Review fixture", slug: randomUUID() } })).id;
  stall = await createStall();
});

beforeEach(() => {
  news.length = emails.length = deleted.length = 0;
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("a buyer reviews what they got, with photos and how the size fits", async () => {
  const shoe = await createProduct();
  const buyer = await createBuyer("Sara Lemma Kebede");
  const { items: [item], theirs } = await createOrder(buyer, [{ ...shoe, optionLabel: "Colour: Blue, Size: EU 42" }]);
  const [first, second] = [await reviews.addPhoto(theirs, item.id, "photo"), await reviews.addPhoto(theirs, item.id, "photo")];
  assert.deepEqual((await see(theirs)).reviewable, [{ itemId: item.id, asksFit: true }]);

  await write(theirs, item, { rating: 4, fit: "SMALL", usualSize: "41", photoIds: [first.id, second.id] });

  const { reviewable, reviews: [review] } = await see(theirs);
  assert.deepEqual(reviewable, []);
  assert.deepEqual({ ...review, id: 0, createdAt: 0 }, {
    id: 0, createdAt: 0, itemId: item.id, rating: 4, comment: words, photos: [first.url, second.url], fit: "SMALL", usualSize: "41",
    bought: "Blue, EU 42", name: "Sara K.", reply: null, takenDownFor: null
  });
  assert.deepEqual(await starsOf(shoe), [4, 1]);
  assert.deepEqual((await db.auditLog.findMany({ where: { entityId: review.id } })).map(({ action, actorUserId }) => [action, actorUserId]), [["BUYER_REVIEW_CREATED", buyer.id]]);
  assert.deepEqual(news.map(({ message, title, userId }) => [userId, title, message]), [[stall.sellerId, "Sara K. reviewed Shoe", "They gave it 4 of 5 stars. You can reply under Reviews."]]);
});

test("someone who bought without an account does the same, once for their email address", async () => {
  const mug = await createProduct({ title: "Mug" });
  const visitor = { contactName: "Vera", contactEmail: `vera-${randomUUID()}@example.invalid` };
  const [first, second] = [await createOrder(visitor, [mug]), await createOrder(visitor, [mug])];
  assert.deepEqual((await see(first.theirs)).reviewable, [{ itemId: first.items[0].id, asksFit: false }]);

  // It has no size, so there is nothing to say about that.
  await write(first.theirs, first.items[0], { fit: "LARGE", usualSize: "41" });

  const { reviews: [{ fit, name, usualSize }] } = await see(first.theirs);
  assert.deepEqual([name, fit, usualSize], ["Vera", null, null]);
  await assert.rejects(write(second.theirs, second.items[0]), { status: 409 });
  assert.deepEqual((await see(second.theirs)).reviewable, []);
  // Someone else with the same address can buy it too, so the other order can't delete it.
  const { id } = await db.review.findFirst({ where: { productId: mug.id } });
  assert.deepEqual((await see(second.theirs)).reviews, []);
  await assert.rejects(reviews.remove(second.theirs, id), { status: 404 });
  await reviews.remove(first.theirs, id);
  assert.deepEqual(await starsOf(mug), [0, 0]);
});

test("only what was sent can be reviewed, also when it went back", async () => {
  const buyer = await createBuyer();

  for (const [status, allowed] of [["PAID", false], ["PROCESSING", false], ["CANCELLED", false], ["SHIPPED", true], ["DELIVERED", true], ["REFUNDED", true]]) {
    const { items: [item], theirs } = await createOrder(buyer, [await createProduct()], status);

    assert.equal((await see(theirs)).reviewable.length, allowed ? 1 : 0, status);
    if (allowed) {
      await write(theirs, item);
    } else {
      await assert.rejects(write(theirs, item), { status: 409 }, status);
      await assert.rejects(reviews.addPhoto(theirs, item.id, "photo"), { status: 409 }, status);
    }
  }
});

test("nobody reviews what someone else bought, or their own things", async () => {
  const pot = await createProduct();
  const [buyer, other] = [await createBuyer(), await createBuyer()];
  const { items: [item], theirs } = await createOrder(buyer, [pot]);
  const [photo, elsewhere] = [await reviews.addPhoto(theirs, item.id, "photo"), await createOrder(other, [pot])];

  await assert.rejects(write({ ...theirs, buyerId: other.id }, item), { status: 404 });
  await assert.rejects(write(elsewhere.theirs, item), { status: 404 });
  await assert.rejects(reviews.addPhoto({ ...theirs, buyerId: other.id }, item.id, "photo"), { status: 404 });
  await assert.rejects(write(elsewhere.theirs, elsewhere.items[0], { photoIds: [photo.id] }), { status: 400 });
  // Nothing is left of the one whose photo wasn't theirs.
  assert.deepEqual(await starsOf(pot), [0, 0]);

  await write(theirs, item);
  const { id } = await db.review.findFirst({ where: { productId: pot.id } });
  await assert.rejects(reviews.remove(elsewhere.theirs, id), { status: 404 });

  const { email } = await db.user.findUnique({ where: { id: stall.sellerId } });
  for (const seller of [{ id: stall.sellerId }, { contactName: "Not me", contactEmail: email }]) {
    const own = await createOrder(seller, [pot]);
    assert.deepEqual((await see(own.theirs)).reviewable, []);
    await assert.rejects(write(own.theirs, own.items[0]), { status: 403 });
  }
});

test("one review for a product, whatever the size, the order and the moment", async () => {
  const shoe = await createProduct();
  const buyer = await createBuyer();
  const sizes = ["Size: 41", "Size: 42"].map((optionLabel) => ({ ...shoe, optionLabel }));
  const [first, second] = [await createOrder(buyer, sizes), await createOrder(buyer, [shoe])];
  assert.equal((await see(first.theirs)).reviewable.length, 2);

  const tries = [...first.items.map((item) => write(first.theirs, item)), write(second.theirs, second.items[0])];
  const results = await Promise.allSettled(tries);

  assert.deepEqual(results.map(({ reason, status }) => reason?.status ?? status).sort(), [409, 409, "fulfilled"]);
  // It shows in every order that has the product.
  for (const { theirs } of [first, second]) {
    const { reviewable, reviews } = await see(theirs);
    assert.deepEqual([reviewable.length, reviews.length], [0, 1]);
  }
});

test("someone who buys it with an account and without one is still one person", async () => {
  const pot = await createProduct();
  const buyer = await createBuyer();
  const orders = [await createOrder(buyer, [pot]), await createOrder({ contactName: "Bethel", contactEmail: buyer.email }, [pot])];

  for (const [mine, elsewhere] of [orders, [...orders].reverse()]) {
    await write(mine.theirs, mine.items[0]);
    const { reviewable, reviews: written } = await see(elsewhere.theirs);
    assert.deepEqual([reviewable, written, (await see(mine.theirs)).reviews.length], [[], [], 1]);
    await assert.rejects(write(elsewhere.theirs, elsewhere.items[0]), { status: 409 });
    const { id } = await db.review.findFirst({ where: { productId: pot.id } });
    await assert.rejects(reviews.remove(elsewhere.theirs, id), { status: 404 });
    await reviews.remove(mine.theirs, id);
  }
  assert.deepEqual(await starsOf(pot), [0, 0]);
});

test("every star counts when many people review at the same moment", async () => {
  const pot = await createProduct();
  const bought = await Promise.all([1, 2, 3, 4, 5, 5, 5, 5].map(async (rating) => ({ rating, ...(await createOrder(await createBuyer(), [pot])) })));

  await Promise.all(bought.map(({ items, rating, theirs }) => write(theirs, items[0], { rating })));
  assert.deepEqual(await starsOf(pot), [3.75, 8]);

  const written = await db.review.findMany({ where: { productId: pot.id, rating: { lt: 5 } } });
  await Promise.all(written.map(({ buyerId, id }) => reviews.remove({ id: "any", buyerId }, id)));
  assert.deepEqual(await starsOf(pot), [5, 4]);
});

test("a deleted review takes its photos along and leaves room for another, but one that we took down stays", async () => {
  const pot = await createProduct();
  const { items: [item], theirs } = await createOrder(await createBuyer(), [pot]);
  const photo = await reviews.addPhoto(theirs, item.id, "photo");
  await write(theirs, item, { rating: 1, photoIds: [photo.id] });
  const [{ id }] = (await see(theirs)).reviews;
  const { publicId } = await db.reviewPhoto.findUnique({ where: { id: photo.id } });

  await reviews.remove(theirs, id);

  assert.deepEqual([deleted, await db.reviewPhoto.count({ where: { orderItemId: item.id } }), await starsOf(pot)], [[publicId], 0, [0, 0]]);
  // Everyone can read where a photo is, so that doesn't say which order it came from.
  assert.equal(publicId.split("/")[0], "reviews");

  await write(theirs, item, { rating: 2 });
  assert.equal(new Set(news.map(({ idempotencyKey }) => idempotencyKey)).size, 1, "the stall hears about it once");
  const [again] = (await see(theirs)).reviews;
  await db.review.update({ where: { id: again.id }, data: { status: "REJECTED", takenDownFor: "It has someone's address." } });
  await assert.rejects(reviews.remove(theirs, again.id), { status: 409 });
  await assert.rejects(write(theirs, item), { status: 409 });
  const { reviewable, reviews: [{ takenDownFor }] } = await see(theirs);
  assert.deepEqual([reviewable, takenDownFor], [[], "It has someone's address."]);
});

test("a photo that Cloudinary keeps doesn't keep the review, and nobody uploads without end", async () => {
  const { items: [item], theirs } = await createOrder(await createBuyer(), [await createProduct()]);
  const photos = [];
  for (let n = 0; n < 12; n++) photos.push(await reviews.addPhoto(theirs, item.id, "photo"));
  await assert.rejects(reviews.addPhoto(theirs, item.id, "photo"), { status: 409 });
  await write(theirs, item, { photoIds: [photos[0].id] });
  const [{ id }] = (await see(theirs)).reviews;
  const unreachable = { ...cloudinary, deleteImage: async () => { throw new Error("Unreachable"); } };
  const service = new BuyerReviewsService(prisma, auditLogs, unreachable, { create: async () => {} });
  service.logger.warn = () => {};

  await service.remove(theirs, id);

  assert.deepEqual((await see(theirs)).reviews, []);
});

test("everyone sees the newest reviews first, six at a time, and none that we took down", async () => {
  const shoe = await createProduct();
  const people = ["Abel A", "Bethel B", "Chala C", "Dawit D", "Eden E", "Feven F", "Girma G", "Hana H"];
  for (const [index, name] of people.entries()) {
    const { items, theirs } = await createOrder(await createBuyer(name), [{ ...shoe, optionLabel: "Size: 42" }]);
    await write(theirs, items[0], { fit: index % 4 ? "SMALL" : "LARGE" });
  }
  const names = async (page) => (await shop.listForProduct(shoe.id, page)).items.map(({ name }) => name[0]).join("");
  assert.deepEqual([await names(), await names(2), await names(3)], ["HGFEDC", "BA", ""]);
  const { fit, hasMore, items: [newest] } = await shop.listForProduct(shoe.id);
  assert.deepEqual([fit, hasMore, (await shop.listForProduct(shoe.id, 2)).hasMore], ["SMALL", true, false]);
  assert.deepEqual(Object.keys(newest).sort(), ["bought", "comment", "createdAt", "fit", "id", "name", "photos", "rating", "reply", "usualSize"]);

  await db.review.update({ where: { id: newest.id }, data: { status: "REJECTED" } });
  assert.deepEqual([await names(), await names(2)], ["GFEDCB", "A"]);
  await db.product.update({ where: { id: shoe.id }, data: { status: "ARCHIVED" } });
  await assert.rejects(shop.listForProduct(shoe.id), { status: 404 });
});

test("someone who still has version 1 open sees the reviews too, without anybody's full name", async () => {
  const cup = await createProduct();
  const { items: [item], theirs } = await createOrder(await createBuyer("Marta Haile"), [cup]);
  await write(theirs, item);
  const { items: [review], product, reviews: [old] } = await shop.listForProduct(cup.id);

  assert.deepEqual(product, { averageRating: review.rating, reviewCount: 1 });
  assert.deepEqual(old, { ...review, buyer: { fullName: "Marta H." }, images: review.photos, verifiedPurchase: true });
  assert.deepEqual(Object.keys(await shop.listForProduct(cup.id, 1)), ["items", "hasMore", "fit"]);
});

test("a stall replies once, can change it, and the buyer hears about the first time", async () => {
  const other = await createStall();
  const pot = await createProduct({ storeId: other.id, title: "Pot" });
  const account = await createOrder(await createBuyer("Sara Kebede"), [pot]);
  const visitor = await createOrder({ contactName: "Vera", contactEmail: "vera@example.invalid" }, [pot]);
  await write(account.theirs, account.items[0]);
  await write(visitor.theirs, visitor.items[0], { rating: 2 });
  const { items: [newest, oldest], unanswered } = await replies.list(other.sellerId, {});
  assert.deepEqual([newest.name, newest.product, oldest.name, unanswered], ["Vera", { title: "Pot" }, "Sara K.", 2]);

  await replies.reply(other.sellerId, newest.id, "We are sorry to hear that.");
  await replies.reply(other.sellerId, newest.id, "We are sorry, and sent you a new one.");
  await replies.reply(other.sellerId, oldest.id, "Thank you!");

  const [review] = (await see(visitor.theirs)).reviews;
  assert.equal(review.reply.text, "We are sorry, and sent you a new one.");
  assert.deepEqual((await shop.listForProduct(pot.id)).items.map(({ reply }) => reply.text), [review.reply.text, "Thank you!"]);
  assert.deepEqual(emails.map(({ linkKey, news, orderId, recipientName, storeName, text }) => [news, recipientName, orderId, linkKey, storeName, text]), [
    ["REPLIED", "Vera", visitor.id, visitor.linkKey, "Stall", "We are sorry to hear that."],
    ["REPLIED", "Sara Kebede", account.id, undefined, "Stall", "Thank you!"]
  ]);

  await replies.removeReply(other.sellerId, newest.id);
  const waiting = await replies.list(other.sellerId, { show: "unanswered" });
  assert.deepEqual([waiting.items.map(({ id }) => id), waiting.unanswered], [[newest.id], 1]);
  // The queue sends each email once, whatever happens to the reply.
  await replies.reply(other.sellerId, newest.id, "Did the new one arrive?");
  assert.equal(new Set(emails.map(({ id }) => id)).size, 2);
});

test("a stall can't answer for another, for itself while it's closed, or to what we took down", async () => {
  const pot = await createProduct();
  const { items: [item], theirs } = await createOrder(await createBuyer(), [pot]);
  await write(theirs, item);
  const { id } = await db.review.findFirst({ where: { productId: pot.id } });
  const refuses = async (userId) => {
    await assert.rejects(replies.reply(userId, id, "Thank you!"), { status: 404 });
    await assert.rejects(replies.removeReply(userId, id), { status: 404 });
    assert.equal((await replies.list(userId, {})).items.some((review) => review.id === id), false);
  };
  await refuses((await createStall()).sellerId);
  await db.store.update({ where: { id: stall.id }, data: { status: "SUSPENDED" } });
  await refuses(stall.sellerId).finally(() => db.store.update({ where: { id: stall.id }, data: { status: "APPROVED" } }));
  await db.review.update({ where: { id }, data: { status: "REJECTED" } });
  await refuses(stall.sellerId);
  assert.equal(emails.length, 0);
});

test("anyone reports a review, and nobody can fill the list or hide a review that way", async () => {
  const pot = await createProduct();
  const { items: [item], theirs } = await createOrder(await createBuyer(), [pot]);
  await write(theirs, item);
  const { id } = await db.review.findFirst({ where: { productId: pot.id } });
  const reader = await createBuyer();
  await Promise.all([1, 2, 3].map(() => reports.report(reader.id, id, { reason: "FAKE", note: "I know them." })));
  for (let n = 0; n < 25; n++) await reports.report(null, id, { reason: "RUDE" });

  const [first] = (await reports.list({})).items;
  assert.deepEqual([first.id, first.orderId, first.store.name, first.reports.length, first.takenDownFor], [id, theirs.id, "Stall", 20, null]);
  assert.deepEqual(first.reports.filter(({ reason }) => reason === "FAKE").map(({ note }) => note), ["I know them."]);
  assert.deepEqual([(await shop.listForProduct(pot.id)).items.length, await starsOf(pot)], [1, [5, 1]]);

  await reports.decide(await admin(), id, { decision: "KEEP" });
  assert.equal((await reports.list({})).items.some((review) => review.id === id), false);
  assert.deepEqual([(await shop.listForProduct(pot.id)).items.length, emails.length, news.length], [1, 0, 1]);

  // The stall can write something new under it, so the same reader can report it again. It counts from the start.
  await reports.report(reader.id, id, { reason: "RUDE", note: "Read the reply." });
  const { items: [mug], theirs: another } = await createOrder(await createBuyer(), [await createProduct()]);
  await write(another, mug);
  const [{ id: worse }] = (await see(another)).reviews;
  await Promise.all([1, 2].map(() => reports.report(null, worse, { reason: "FAKE" })));
  const both = (await reports.list({})).items.filter((review) => [id, worse].includes(review.id));
  assert.deepEqual(both.map((review) => [review.id, review.reports.map(({ note }) => note)]), [[worse, [null, null]], [id, ["Read the reply."]]]);
  for (const one of both) await reports.decide(await admin(), one.id, { decision: "KEEP" });
  await assert.rejects(reports.report(null, "nothing", { reason: "RUDE" }), { status: 404 });
});

test("a review that we take down no longer counts, its writer hears why, and it can come back", async () => {
  const pot = await createProduct({ title: "Pot" });
  const [{ items: [bad], theirs }, good] = [await createOrder({ contactName: "Vera", contactEmail: "vera@example.invalid" }, [pot]), await createOrder(await createBuyer(), [pot])];
  await write(theirs, bad, { rating: 1 });
  await write(good.theirs, good.items[0]);
  const [{ id }] = (await see(theirs)).reviews;
  await reports.report(null, id, { reason: "PRIVATE_DETAILS" });
  const adminId = await admin();
  const waiting = async () => (await new AdminDashboardService(prisma).getStats()).reportedReviews;
  const before = await waiting();

  await reports.decide(adminId, id, { decision: "TAKE_DOWN", reason: "It has someone's address." });

  assert.deepEqual([await starsOf(pot), (await shop.listForProduct(pot.id)).items.length, before - (await waiting())], [[5, 1], 1, 1]);
  assert.equal((await see(theirs)).reviews[0].takenDownFor, "It has someone's address.");
  assert.deepEqual(emails.map(({ linkKey, news, text, to }) => [news, to, linkKey, text]), [["TAKEN_DOWN", "vera@example.invalid", theirs.linkKey, "It has someone's address."]]);
  assert.deepEqual((await reports.list({ show: "taken-down" })).items.find((review) => review.id === id).takenDownFor, "It has someone's address.");
  await assert.rejects(reports.report(null, id, { reason: "RUDE" }), { status: 404 });
  for (const decision of ["KEEP", "TAKE_DOWN", "REMOVE_REPLY"]) await assert.rejects(reports.decide(adminId, id, { decision, reason: "Again" }), { status: 409 });

  await reports.decide(adminId, id, { decision: "PUT_BACK" });
  assert.deepEqual([await starsOf(pot), (await see(theirs)).reviews[0].takenDownFor], [[3, 2], null]);
  await assert.rejects(reports.decide(adminId, id, { decision: "PUT_BACK" }), { status: 409 });
});

test("only the reply goes when that is what is wrong, and the stall hears why", async () => {
  const pot = await createProduct({ title: "Pot" });
  const { items: [item], theirs } = await createOrder(await createBuyer(), [pot]);
  await write(theirs, item, { rating: 1 });
  const [{ id }] = (await see(theirs)).reviews;
  const adminId = await admin();
  await assert.rejects(reports.decide(adminId, id, { decision: "REMOVE_REPLY", reason: "It's rude." }), { status: 409 });
  await replies.reply(stall.sellerId, id, "You are wrong, and silly.");
  news.length = 0;

  await reports.decide(adminId, id, { decision: "REMOVE_REPLY", reason: "It's rude." });

  assert.deepEqual([(await see(theirs)).reviews[0].reply, await starsOf(pot)], [null, [1, 1]]);
  assert.deepEqual(news.map(({ message, title, userId }) => [userId, title, message]), [[stall.sellerId, "We removed your reply to a review of Pot", "Reason: It's rude. You can write a new one."]]);
});

const admin = async () => (await createBuyer("Admin")).id;

const see = (theirs) => ("buyerId" in theirs ? orders.getBuyerOrder(theirs.buyerId, theirs.id) : orders.getVisitorOrder(theirs.linkKey));

const write = (theirs, item, more) => reviews.write(theirs, { itemId: item.id, rating: 5, comment: words, photoIds: [], ...more });

async function starsOf(product) {
  const { averageRating, reviewCount } = await db.product.findUnique({ where: { id: product.id } });

  return [Number(averageRating), reviewCount];
}

async function createStall() {
  const key = randomUUID();
  const { id: sellerId, sellerProfile } = await db.user.create({
    data: { email: `maker-${key}@example.invalid`, fullName: "Maker", passwordHash: "unused", role: "SELLER",
      sellerProfile: { create: { status: "APPROVED", store: { create: { name: "Stall", slug: key, description: "Fixture", status: "APPROVED" } } } } },
    include: { sellerProfile: { include: { store: true } } }
  });

  return { ...sellerProfile.store, sellerId };
}

const createProduct = ({ storeId = stall.id, title = "Shoe" } = {}) =>
  db.product.create({ data: { title, slug: randomUUID(), description: "Fixture", priceCents: 2000, stockQuantity: 5, status: "APPROVED", categoryId, storeId } });

const createBuyer = (fullName = "Bethel Buyer") => db.user.create({ data: { email: `buyer-${randomUUID()}@example.invalid`, fullName, passwordHash: "unused" } });

/** The buyer is an account, or the name and address of someone without one. */
async function createOrder(buyer, products, status = "DELIVERED") {
  const linkKey = buyer.id ? null : randomUUID();
  const who = buyer.id ? { buyerId: buyer.id } : { ...buyer, linkKey };
  const order = await db.order.create({
    data: { orderNumber: randomUUID(), ...who, status, subtotalCents: 2000, totalCents: 2000, shippingAddress: {},
      items: { create: products.map(({ id, optionLabel, storeId, title }) => ({ productId: id, storeId, productTitle: title, optionLabel, unitPriceCents: 2000, quantity: 1, totalCents: 2000, sellerFulfillmentStatus: status })) } },
    include: { items: { orderBy: { createdAt: "asc" } } }
  });

  return { ...order, theirs: linkKey ? { linkKey } : { id: order.id, buyerId: buyer.id } };
}
