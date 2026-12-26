// What buyers and stalls write to each other, and who can read it.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { ChatsService } = require("../apps/api/dist/modules/chats/chats.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const chats = new ChatsService(prisma);

let categoryId;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Chats fixture", slug: randomUUID() } })).id;
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("a buyer asks about a product, and the stall answers in the same conversation", async () => {
  const { buyer, mug, seller, stall } = await createShop();

  const { chatId, message } = await chats.askAboutProduct(buyer.userId, mug.id, "Can it go in the oven?");
  assert.deepEqual([message.text, message.side], ["Can it go in the oven?", "BUYER"]);

  const seen = await chats.getOne(seller, chatId);
  assert.deepEqual(seen.about, { orderId: null, orderItemId: null, name: mug.title, photo: null, productSlug: mug.slug });
  assert.deepEqual([seen.buyerName, seen.last.side, seen.messages.length, seen.hasEarlier], ["Hana B.", "BUYER", 1, false]);

  await chats.write(seller, chatId, "Yes, up to 200 degrees.");
  assert.equal((await chats.askAboutProduct(buyer.userId, mug.id, "Thank you!")).chatId, chatId);
  const { items, hasMore } = await chats.list(buyer);
  assert.deepEqual([items.length, hasMore, items[0].stall.name, items[0].last.text, items[0].last.side], [1, false, stall.name, "Thank you!", "BUYER"]);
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
    assert.deepEqual((await chats.list(stranger)).items, []);
  }

  // A message of another conversation doesn't open this one.
  const elsewhere = await chats.askAboutProduct(other.buyer.userId, other.mug.id, "Hello");
  assert.deepEqual((await chats.getOne(buyer, chatId, elsewhere.message.id)).messages.filter(({ id }) => id !== message.id), []);
});

test("long conversations come in pages", async () => {
  const { buyer, mug } = await createShop();
  const { chatId } = await chats.askAboutProduct(buyer.userId, mug.id, "0");
  const lastWeek = Date.now() - 7 * 86_400_000;
  await db.chatMessage.updateMany({ where: { chatId }, data: { createdAt: new Date(lastWeek) } });
  await db.chatMessage.createMany({ data: Array.from({ length: 64 }, (_, n) => ({ chatId, side: n % 2 ? "BUYER" : "STALL", text: String(n + 1), createdAt: new Date(lastWeek + n + 1) })) });

  const newest = await chats.getOne(buyer, chatId);
  const earlier = await chats.getOne(buyer, chatId, newest.messages[0].id);
  const oldest = await chats.getOne(buyer, chatId, earlier.messages[0].id);
  assert.deepEqual([newest.hasEarlier, earlier.hasEarlier, oldest.hasEarlier], [true, true, false]);
  assert.deepEqual([...oldest.messages, ...earlier.messages, ...newest.messages].map(({ text }) => Number(text)), Array.from({ length: 65 }, (_, n) => n));
});

test("nobody writes to their own stall, or to one that was closed", async () => {
  const { buyer, mug, seller, stall } = await createShop();
  await assert.rejects(chats.askAboutProduct(seller.userId, mug.id, "Hello"), { status: 403 });
  const draft = await createProduct(stall, { status: "DRAFT" });
  await assert.rejects(chats.askAboutProduct(buyer.userId, draft.id, "Hello"), { status: 404 });

  const { chatId } = await chats.askAboutProduct(buyer.userId, mug.id, "Hello");
  await db.store.update({ where: { id: stall.id }, data: { status: "SUSPENDED" } });
  await assert.rejects(chats.write(buyer, chatId, "Hello?"), { status: 409 });
  await assert.rejects(chats.getOne(seller, chatId), { status: 404 });
  // What was written stays there for the buyer.
  assert.equal((await chats.getOne(buyer, chatId)).messages.length, 1);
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
