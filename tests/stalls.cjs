// What a seller chooses for their stall, and what shoppers then see and can buy.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { CartService } = require("../apps/api/dist/modules/cart/cart.service");
const { OrdersService } = require("../apps/api/dist/modules/orders/orders.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ProductsService } = require("../apps/api/dist/modules/products/products.service");
const { SellerDashboardService } = require("../apps/api/dist/modules/seller-dashboard/seller-dashboard.service");
const { FollowsService } = require("../apps/api/dist/modules/stalls/follows.service");
const { StallsService } = require("../apps/api/dist/modules/stalls/stalls.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const cart = new CartService(prisma, { invalidate: async () => {} });
const orders = new OrdersService(prisma);
const products = new ProductsService(prisma);
const stalls = new StallsService(prisma, products);
const follows = new FollowsService(prisma, products);
const settings = new SellerDashboardService(prisma);

let categoryId;

before(async () => {
  categoryId = (await db.category.create({ data: { name: "Stalls fixture", slug: randomUUID() } })).id;
});

after(() => Promise.all([db.$disconnect(), prisma.$disconnect()]));

test("the awning has the colour that the seller chose, wherever the stall is named", async () => {
  const stall = await createStall();
  const mug = await createProduct(stall);
  const buyer = await createUser();
  const { id: orderId } = await order(buyer, stall, mug);
  await follows.follow(buyer.id, stall.id);
  await cart.addItem({ userId: buyer.id }, { productId: mug.id, quantity: 1 });

  const everywhere = async () => {
    const [list, product, page, all, followed, inCart, bought, suggested] = await Promise.all([
      products.getAll({ storeSlug: stall.slug, withChoices: true }),
      products.getOneBySlug(mug.slug),
      stalls.getOne(stall.slug),
      products.getStalls([stall.id], 0),
      follows.getAll(buyer.id),
      cart.getCart({ userId: buyer.id }),
      orders.getBuyerOrder(buyer.id, orderId),
      products.suggest(stall.name)
    ]);

    return [list.items[0].store, list.choices.stalls[0], product.store, page, all[0], all[0].products[0].store, followed[0], inCart.items[0].product.store, bought.items[0].store, suggested.stalls[0]];
  };

  assert.deepEqual((await everywhere()).map(({ awningColor, slug }) => [slug, awningColor]), Array(10).fill([stall.slug, null]));
  const saved = await settings.updateStoreSettings(stall.userId, { awningColor: "MARIGOLD" });
  assert.equal(saved.store.awningColor, "MARIGOLD");
  assert.equal((await settings.getDashboard(stall.userId)).store.awningColor, "MARIGOLD");
  assert.deepEqual((await everywhere()).map(({ awningColor, slug }) => [slug, awningColor]), Array(10).fill([stall.slug, "MARIGOLD"]));

  // Saving something else doesn't change it.
  await settings.updateStoreSettings(stall.userId, { returnsNote: "Unused, please." });
  assert.equal((await stalls.getOne(stall.slug)).awningColor, "MARIGOLD");
});

const createUser = () => db.user.create({ data: { email: `stalls-${randomUUID()}@example.invalid`, fullName: "Sara Stalls", passwordHash: "unused" } });

async function createStall(data = {}) {
  const { id: userId } = await createUser();
  const { id: sellerProfileId } = await db.sellerProfile.create({ data: { userId, status: "APPROVED" } });
  // Names without the same letters, or the search would find a stall for another one.
  const name = `Stall ${randomUUID().replace(/-/g, "")}`;
  const { id, slug } = await db.store.create({ data: { sellerProfileId, name, slug: randomUUID(), description: "Fixture", ...data } });

  return { id, name, slug, userId };
}

const createProduct = (stall, data = {}) =>
  db.product.create({
    data: { storeId: stall.id, categoryId, title: `Mug ${randomUUID()}`, slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 9, status: "APPROVED", ...data }
  });

const order = (buyer, stall, product) =>
  db.order.create({
    data: {
      buyerId: buyer.id, orderNumber: randomUUID(), status: "PAID", subtotalCents: 1000, totalCents: 1000, placedAt: new Date(), shippingAddress: {},
      items: { create: [{ storeId: stall.id, productId: product.id, productTitle: product.title, unitPriceCents: 1000, quantity: 1, totalCents: 1000, sellerFulfillmentStatus: "PAID" }] }
    }
  });
