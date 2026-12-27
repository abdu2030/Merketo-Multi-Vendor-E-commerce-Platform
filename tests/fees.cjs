// What the marketplace keeps, for everything and for single categories, and who can change it.
// These tests run the compiled code against a real PostgreSQL database.
const { test, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { plainToInstance } = require("class-transformer");
const { validate } = require("class-validator");

const { UpdateFeesDto } = require("../apps/api/dist/modules/fees/dto/update-fees.dto");
const { findFees } = require("../apps/api/dist/modules/fees/fee");
const { FeesService } = require("../apps/api/dist/modules/fees/fees.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const fees = new FeesService(prisma);
const adminId = db.user.create({ data: { email: randomUUID() + "@example.invalid", fullName: "Admin", passwordHash: "fixture", role: "ADMIN" } }).then(({ id }) => id);
const usual = { basisPoints: 1000, categories: [] };
const only = ({ id: categoryId }, basisPoints) => ({ categoryId, basisPoints });
const createCategory = (name, data = {}) => db.category.create({ data: { name, slug: randomUUID(), ...data } });
const changed = { status: 409, message: /^Someone else changed the fees or categories/ };

beforeEach(() => db.feeRate.deleteMany());
after(async () => {
  await db.feeRate.deleteMany();
  await Promise.all([db.$disconnect(), prisma.$disconnect()]);
});

test("an administrator sets the usual fee and other ones, and sellers read them", async () => {
  const [jewellery, hidden] = [await createCategory("Jewellery"), await createCategory("Attic", { isActive: false })];
  const rings = await createCategory("Rings", { parentId: jewellery.id });
  assert.deepEqual(await fees.getForSellers(), { ...usual, byCategory: {} });

  const to = { basisPoints: 850, categories: [only(rings, 0), only(jewellery, 1500), only(hidden, 2000)] };
  const saved = await fees.replace(await adminId, { from: usual, to });
  const shown = [{ ...only(jewellery, 1500), name: "Jewellery", inside: null }, { ...only(rings, 0), name: "Rings", inside: "Jewellery" }];
  assert.deepEqual(saved, { basisPoints: 850, categories: [{ ...only(hidden, 2000), name: "Attic", inside: null }, ...shown] });
  const signets = await createCategory("Signets", { parentId: rings.id });
  const boxes = await createCategory("Boxes", { parentId: hidden.id });
  // Sellers don't read that there is an attic, but they do read what it means for the boxes in it.
  assert.deepEqual(await fees.getForSellers(), { basisPoints: 850, categories: [{ ...only(boxes, 2000), name: "Boxes", inside: null }, ...shown], byCategory: { [jewellery.id]: 1500, [rings.id]: 0, [signets.id]: 0, [hidden.id]: 2000, [boxes.id]: 2000 } });

  const log = await db.auditLog.findFirstOrThrow({ where: { actorUserId: await adminId, action: "FEES_UPDATED" }, orderBy: { createdAt: "desc" } });
  assert.deepEqual(log.metadata, { from: usual, to });

  await db.category.update({ where: { id: jewellery.id }, data: { isActive: false } });
  assert.deepEqual((await fees.getForSellers()).categories.at(-1), { ...only(rings, 0), name: "Rings", inside: null });

  // A category without its own fee has the one above it.
  const seller = await db.user.create({ data: { email: randomUUID() + "@example.invalid", fullName: "Seller", passwordHash: "fixture", role: "SELLER",
    sellerProfile: { create: { store: { create: { name: "Stall", slug: randomUUID(), description: "Fixture" } } } } }, include: { sellerProfile: { include: { store: true } } } });
  const createProduct = async ({ id: categoryId }) =>
    (await db.product.create({ data: { storeId: seller.sellerProfile.store.id, categoryId, title: "Thing", slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 1 } })).id;
  const products = await Promise.all([jewellery, rings, signets, await createCategory("Chains", { parentId: jewellery.id }), await createCategory("Books")].map(createProduct));
  const found = await findFees(db, products);
  assert.deepEqual(products.map((id) => found.get(id)), [1500, 0, 0, 1500, 850]);
});

test("nobody undoes what someone else saved in the meantime", async () => {
  const [books, toys] = [await createCategory("Books"), await createCategory("Toys")];
  const first = { basisPoints: 1200, categories: [only(books, 500), only(toys, 700)] };
  await fees.replace(await adminId, { from: usual, to: first });

  for (const from of [usual, { ...first, basisPoints: 1000 }, { ...first, categories: [only(books, 500)] }, { ...first, categories: [only(books, 500), only(toys, 701)] }]) {
    await assert.rejects(fees.replace(await adminId, { from, to: usual }), changed);
  }

  // The order of the list doesn't matter. Of two saves at the same moment, one wins.
  const from = { basisPoints: 1200, categories: [only(toys, 700), only(books, 500)] };
  const both = await Promise.allSettled([900, 1100].map(async (basisPoints) => fees.replace(await adminId, { from, to: { basisPoints, categories: [] } })));
  assert.deepEqual(both.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
  assert.equal(await db.feeRate.count(), 1);
});

test("a category that isn't there changes nothing", async () => {
  await assert.rejects(fees.replace(await adminId, { from: usual, to: { basisPoints: 900, categories: [{ categoryId: "cnotthere0001", basisPoints: 100 }] } }), changed);
  assert.deepEqual(await fees.get(), usual);
});

test("only a sensible percentage can be saved, and one for each category", async () => {
  const problemsWith = async (to, from = usual) => (await validate(plainToInstance(UpdateFeesDto, { from, to }), { whitelist: true, forbidNonWhitelisted: true })).length;
  const books = { categoryId: "cbooks000001", basisPoints: 1225 };
  assert.equal(await problemsWith({ basisPoints: 0, categories: [books, { categoryId: "ctoys0000001", basisPoints: 5000 }] }), 0);

  for (const wrong of [undefined, null, {}, [], { basisPoints: 1000 }, { ...usual, basisPoints: -1 }, { ...usual, basisPoints: 5001 }, { ...usual, basisPoints: 10.5 }, { ...usual, basisPoints: "1000" }, { ...usual, storeId: "x" },
    { ...usual, categories: [books, { ...books, basisPoints: 1 }] }, { ...usual, categories: [{ ...books, basisPoints: 5001 }] }, { ...usual, categories: [{ ...books, categoryId: "Books" }] }]) {
    assert.equal(await problemsWith(wrong), 1, JSON.stringify(wrong));
  }

  assert.equal(await problemsWith(usual, null), 1);
});
