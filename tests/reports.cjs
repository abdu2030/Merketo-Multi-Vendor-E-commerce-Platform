// What people looked for in the shop without finding anything.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { EmptySearchCleaner } = require("../apps/api/dist/modules/products/empty-search-cleaner.service");
const { MOST_IN_AN_HOUR, noteEmptySearch } = require("../apps/api/dist/modules/products/empty-searches");
const { ProductsService } = require("../apps/api/dist/modules/products/products.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const shop = new ProductsService(prisma);
const removeOurs = () => db.emptySearch.deleteMany({ where: { hour: { gte: new Date("2040-01-01") } } });

// From an earlier run in this database.
before(removeOurs);
after(async () => {
  await removeOurs();
  await Promise.all([db.$disconnect(), prisma.$disconnect()]);
});

test("a search of the shop that finds nothing is counted, and no other one is", async () => {
  const word = randomUUID().replace(/\d|-/g, "").slice(0, 12).padEnd(12, "q");
  const { storeId } = await createStall("Search");
  const { id: categoryId } = await db.category.create({ data: { name: "Search fixture", slug: randomUUID() } });
  await db.product.create({ data: { storeId, categoryId, title: `Found${word}`, slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 1, status: "APPROVED" } });
  const search = (q, changes) => shop.getAll({ q, page: 1, limit: 12, sort: "relevance", withChoices: true, ...changes });
  const counted = async () => (await db.emptySearch.findMany({ where: { words: { contains: word } }, orderBy: { words: "asc" } })).map(({ count, words }) => [words, count]);

  await search(`Found${word}`);
  // One wrong letter still finds it.
  assert.equal((await search(`Founb${word}`)).items.length, 1);
  await search(`zz ${word}`, { inStock: true });
  await search(`zz ${word}`, { page: 2 });
  await search(`zz ${word}`, { withChoices: undefined });
  await search(`${word}@example.invalid`);
  await shop.suggest(`zz ${word}`);
  assert.deepEqual(await counted(), []);

  await Promise.all([` ZZ  ${word}`, ...Array(9).fill(`zz ${word}`)].map((q) => search(q, { deliverTo: "ET" })));
  const [[words, count], ...others] = await counted();
  assert.deepEqual([words, count, others], [`zz ${word}`, 10, []]);
});

test("made-up words can't fill the database, and old ones go away", async () => {
  const hour = new Date("2047-04-01T10:00:00Z");
  await db.emptySearch.createMany({ data: Array.from({ length: MOST_IN_AN_HOUR }, (_, index) => ({ hour, words: `made up ${index}` })) });
  await noteEmptySearch(prisma, "one more", hour.getTime());
  await noteEmptySearch(prisma, "made up 7", hour.getTime() + 60_000);
  assert.deepEqual([await db.emptySearch.count({ where: { hour } }), (await db.emptySearch.findUnique({ where: { hour_words: { hour, words: "made up 7" } } })).count], [MOST_IN_AN_HOUR, 2]);

  const cleaner = new EmptySearchCleaner(prisma);
  const day = 86_400_000;
  await cleaner.clean(Date.now());
  assert.equal(await db.emptySearch.count({ where: { hour } }), MOST_IN_AN_HOUR);
  // Only this hour's, so that the clock of this test doesn't take away what others need.
  const removed = [];
  const spy = new EmptySearchCleaner({ emptySearch: { deleteMany: async ({ where }) => removed.push(await db.emptySearch.deleteMany({ where: { AND: [where, { hour }] } })) } });
  await spy.clean(hour.getTime() + 400 * day);
  await spy.clean(hour.getTime() + 400 * day + 1);
  assert.deepEqual(removed, [{ count: 0 }, { count: MOST_IN_AN_HOUR }]);
});

test("a search still works when counting it goes wrong", async () => {
  const broken = { emptySearch: { count: async () => { throw new Error("no database"); } } };
  await noteEmptySearch(broken, "candles");
});

async function createStall(name) {
  const { sellerProfile: { store } } = await db.user.create({
    data: { email: `${randomUUID()}@example.invalid`, fullName: "Selam Seller", passwordHash: "not-used", role: "SELLER", sellerProfile: { create: { status: "APPROVED", store: { create: { name, slug: randomUUID(), description: "Fixture", status: "APPROVED", openedAt: new Date() } } } } },
    include: { sellerProfile: { include: { store: true } } }
  });

  return { storeId: store.id, slug: store.slug };
}
