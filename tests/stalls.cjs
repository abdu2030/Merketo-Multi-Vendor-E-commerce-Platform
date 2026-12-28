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
const { HomePageService } = require("../apps/api/dist/modules/home-page/home-page.service");
const { SellerDashboardService } = require("../apps/api/dist/modules/seller-dashboard/seller-dashboard.service");
const { SellerPauseService } = require("../apps/api/dist/modules/seller-dashboard/seller-pause.service");
const { SitemapService } = require("../apps/api/dist/modules/sitemap/sitemap.service");
const { StockAlertsService } = require("../apps/api/dist/modules/stock-alerts/stock-alerts.service");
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
const pauses = new SellerPauseService(prisma);
const homePage = new HomePageService(prisma, products);
const sitemap = new SitemapService(prisma, homePage);
const emails = [];
const stockAlerts = new StockAlertsService(prisma, { enqueue: async (_id, job) => emails.push(job.to) }, { isConfigured: () => true });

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

test("a seller closes the stall until a day, changes their mind, and opens it again", async () => {
  const stall = await createStall();
  const now = async () => (await settings.getDashboard(stall.userId)).store.pause;
  assert.equal(await now(), null);

  assert.deepEqual(await pauses.pause(stall.userId, { reopensOn: dayFromNow(10) }), { pause: { reopensOn: dayFromNow(10) } });
  assert.deepEqual((await stalls.getOne(stall.slug)).pause, { reopensOn: dayFromNow(10) });
  assert.deepEqual(await pauses.pause(stall.userId, {}), { pause: { reopensOn: null } });
  assert.deepEqual(await now(), { reopensOn: null });
  assert.deepEqual(await pauses.open(stall.userId), { pause: null });
  assert.equal((await stalls.getOne(stall.slug)).pause, null);

  const log = await db.auditLog.findMany({ where: { entityId: stall.id }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(log.map(({ action, actorUserId, metadata }) => [action, actorUserId, metadata.reopensOn]), [
    ["STALL_PAUSED", stall.userId, dayFromNow(10)], ["STALL_PAUSED", stall.userId, null], ["STALL_OPENED", stall.userId, null]
  ]);

  // Tomorrow is the first day to choose, and a year from now the last.
  for (const reopensOn of [dayFromNow(1), dayFromNow(365)]) {
    assert.deepEqual(await pauses.pause(stall.userId, { reopensOn }), { pause: { reopensOn } });
  }

  await pauses.open(stall.userId);

  for (const reopensOn of [dayFromNow(0), dayFromNow(-1), dayFromNow(366), "2027-02-30", "2027-13-01"]) {
    await assert.rejects(pauses.pause(stall.userId, { reopensOn }), { status: 400, message: "Choose a day from tomorrow on, and at most a year from now." });
  }

  assert.equal(await now(), null);
});

test("someone without a stall can't close one", async () => {
  await assert.rejects(pauses.pause((await createUser()).id, {}), { status: 404 });
});

test("a stall on a break stays on its own page, and leaves everywhere that shoppers look for things to buy", async () => {
  const category = await db.category.create({ data: { name: "Pause fixture", slug: randomUUID() } });
  const [stall, other] = [await createStall({}), await createStall({})];
  const word = randomUUID().replace(/-/g, "");
  const inCategory = { categoryId: category.id, title: `Jug ${word}` };
  const [jug, otherJug] = [await createProduct(stall, inCategory), await createProduct(other, inCategory)];
  const buyer = await createUser();
  await follows.follow(buyer.id, stall.id);
  const content = {
    scene: { title: "Now", text: "", photoId: null, photoAlt: "", tags: [{ productId: jug.id, x: 1, y: 1 }, { productId: otherJug.id, x: 2, y: 2 }] },
    storeIds: [stall.id],
    collections: [{ slug: "jugs", title: "Jugs", text: "", photoId: null, photoAlt: "", productIds: [jug.id, otherJug.id] }]
  };
  const storesOf = (items) => items.map(({ store }) => store.id).sort();

  const look = async () => {
    const [searched, inCategoryNow, onItsPage, saved, page, suggested, home, map, everyStall, [followed]] = await Promise.all([
      products.getAll({ q: word, withChoices: true }),
      products.getAll({ categorySlug: category.slug }),
      products.getAll({ storeSlug: stall.slug }),
      products.getAll({ ids: [jug.id, otherJug.id] }),
      products.getOneBySlug(jug.slug),
      products.suggest(word),
      homePage.fill(content),
      sitemap.getAll(),
      products.getStalls([stall.id], 0),
      follows.getAll(buyer.id)
    ]);

    return {
      searched: storesOf(searched.items),
      choices: searched.choices.stalls.map(({ slug }) => slug).sort(),
      inCategory: storesOf(inCategoryNow.items),
      suggested: suggested.products.map(({ slug }) => slug).sort(),
      scene: storesOf(home.scene.tags.map(({ product }) => product)),
      collection: storesOf(home.collections[0].products),
      isOnHomePage: home.stalls.some(({ id }) => id === stall.id),
      homeStalls: home.stalls.length,
      // These stay, with the reason beside them.
      onItsPage: onItsPage.items.map(({ store }) => store.pause),
      saved: saved.items.length,
      page: page.store.pause,
      stall: everyStall[0].pause,
      followed: followed.pause,
      hasPages: map.stalls.some(({ slug }) => slug === stall.slug) && map.products.some(({ slug }) => slug === jug.slug)
    };
  };

  const [both, slugs, jugs] = [[stall.id, other.id].sort(), [stall.slug, other.slug].sort(), [jug.slug, otherJug.slug].sort()];
  const open = await look();
  assert.deepEqual(open, {
    searched: both, choices: slugs, inCategory: both, suggested: jugs, scene: both, collection: both, isOnHomePage: true, homeStalls: open.homeStalls,
    onItsPage: [null], saved: 2, page: null, stall: null, followed: null, hasPages: true
  });

  await pauses.pause(stall.userId, { reopensOn: dayFromNow(3) });
  const pause = { reopensOn: dayFromNow(3) };
  const closed = await look();
  assert.deepEqual(closed, {
    searched: [other.id], choices: [other.slug], inCategory: [other.id], suggested: [otherJug.slug], scene: [other.id], collection: [other.id],
    isOnHomePage: false, homeStalls: closed.homeStalls, onItsPage: [pause], saved: 2, page: pause, stall: pause, followed: pause, hasPages: true
  });
  // Another stall takes its place on the home page.
  assert.ok(closed.homeStalls > 0);

  // Someone who looks for the stall by name still finds it. A category with nothing left to buy isn't offered to search engines.
  assert.deepEqual((await products.suggest(stall.name)).stalls.map(({ slug }) => slug), [stall.slug]);
  await pauses.pause(other.userId, {});
  assert.ok(!(await sitemap.getAll()).categories.some(({ slug }) => slug === category.slug));

  // On its day it is back, and nobody had to do anything.
  await db.store.updateMany({ where: { id: { in: [stall.id, other.id] } }, data: { reopensOn: new Date(dayFromNow(0)) } });
  assert.deepEqual({ ...(await look()), homeStalls: 0 }, { ...open, homeStalls: 0 });
});

test("nothing from a stall on a break goes into the cart, and what was there waits", async () => {
  const stall = await createStall();
  const mug = await createProduct(stall);
  const buyer = await createUser();
  const add = () => cart.addItem({ userId: buyer.id }, { productId: mug.id, quantity: 1 });
  await add();
  await pauses.pause(stall.userId, {});

  await assert.rejects(add(), { status: 409, message: `${stall.name} is taking a break, so you can’t buy this right now.` });
  const { items: [line], totals } = await cart.getCart({ userId: buyer.id });
  await assert.rejects(cart.updateItem({ userId: buyer.id }, line.id, { quantity: 2 }), { status: 409 });
  assert.equal((await cart.updateItem({ userId: buyer.id }, line.id, { quantity: 1 })).items[0].quantity, 1);
  assert.deepEqual([line.quantity, line.product.store.pause, line.validation.issues.map(({ code }) => code), totals.invalidItemCount], [1, { reopensOn: null }, ["STALL_PAUSED"], 1]);

  await pauses.open(stall.userId);
  assert.equal((await add()).totals.invalidItemCount, 0);
});

test("the email that something is back in stock waits until the stall opens", async () => {
  const stall = await createStall();
  const mug = await createProduct(stall, { stockQuantity: 0 });
  const email = `waits-${randomUUID()}@example.invalid`;
  await stockAlerts.ask({ email, productId: mug.id });
  await pauses.pause(stall.userId, {});
  await db.product.update({ where: { id: mug.id }, data: { stockQuantity: 3 } });

  await stockAlerts.sendDue();
  assert.ok(!emails.includes(email));
  await pauses.open(stall.userId);
  await stockAlerts.sendDue();
  assert.equal(emails.filter((to) => to === email).length, 1);
});

/** A day in UTC, the way the shop counts them. */
const dayFromNow = (days) => new Date(Date.now() + days * 24 * 60 * 60_000).toISOString().slice(0, 10);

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
