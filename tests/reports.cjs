// The reports for administrators: what was sold on their own days, which stalls sold most, what people looked for in vain, and the files.
// These tests run the compiled code against a real PostgreSQL database.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { plainToInstance } = require("class-transformer");
const { validate } = require("class-validator");

const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { ReportQueryDto } = require("../apps/api/dist/modules/reports/dto/report-query.dto");
const { OldRecordsCleaner } = require("../apps/api/dist/modules/reports/old-records-cleaner.service");
const { ReportsService } = require("../apps/api/dist/modules/reports/reports.service");
const { MOST_IN_AN_HOUR, noteEmptySearch } = require("../apps/api/dist/modules/products/empty-searches");
const { ProductsService } = require("../apps/api/dist/modules/products/products.service");
const { MOST_SOURCES_IN_AN_HOUR, VisitsService } = require("../apps/api/dist/modules/visits/visits.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
const reports = new ReportsService(prisma);
const shop = new ProductsService(prisma);

let productId;

// Other tests put orders in the same database, so each of these has a year of its own, long from now.
before(async () => {
  // From an earlier run in this database.
  const inThoseYears = { placedAt: { gte: new Date("2040-01-01") } };
  await db.emptySearch.deleteMany({ where: { hour: { gte: new Date("2040-01-01") } } });
  await db.visit.deleteMany({ where: { hour: { gte: new Date("2040-01-01") } } });
  await db.payment.deleteMany({ where: { order: inThoseYears } });
  await db.order.deleteMany({ where: inThoseYears });
  const { id: categoryId } = await db.category.create({ data: { name: "Reports fixture", slug: randomUUID() } });
  const { storeId } = await createStall("Reports");
  productId = (await db.product.create({ data: { storeId, categoryId, title: "Thing", slug: randomUUID(), description: "Fixture", priceCents: 1000, stockQuantity: 1 } })).id;
});

after(async () => {
  await db.emptySearch.deleteMany({ where: { hour: { gte: new Date("2040-01-01") } } });
  await db.visit.deleteMany({ where: { hour: { gte: new Date("2040-01-01") } } });
  await Promise.all([db.$disconnect(), prisma.$disconnect()]);
});

test("sales leave out delivery, tax and what went back, and so does our fee", async () => {
  const [pots, rugs] = [await createStall("Pots"), await createStall("Rugs")];
  // Two pots of $50 with 10% off and 15% tax. Half of the first one went back.
  const { id: orderId, items } = await order("2041-03-10T12:00:00Z", {
    things: [{ ...pots, totalCents: 5000, paidCents: 5175, soldCents: 4500, feeCents: 450 }, { ...pots, totalCents: 5000, paidCents: 5175, soldCents: 4500, feeCents: 450 }, { ...rugs, totalCents: 9900, paidCents: 11385, soldCents: 9900, feeCents: 990 }],
    discountCents: 1000, discountCode: "TEN", discountStoreId: pots.storeId, taxCents: 2835, deliveryCents: 700
  });
  await db.refund.create({ data: { orderId, storeId: pots.storeId, decidedBy: "SELLER", amountCents: 2588, lines: { create: { orderItemId: items[0].id, amountCents: 2588 } } } });
  // From before we kept our fee with an order.
  await order("2041-03-11T12:00:00Z", { things: [{ ...rugs, totalCents: 300, status: "DELIVERED" }] });
  const { id: closedId, items: [closed] } = await order("2041-03-11T13:00:00Z", { things: [{ ...rugs, totalCents: 800, paidCents: 800, soldCents: 800, feeCents: 80, status: "CANCELLED" }], status: "CANCELLED", payment: "REFUNDED" });
  await db.refund.create({ data: { orderId: closedId, storeId: rugs.storeId, decidedBy: "BUYER", amountCents: 800, lines: { create: { orderItemId: closed.id, amountCents: 800 } } } });
  // Nobody paid for these.
  await order("2041-03-11T14:00:00Z", { things: [{ ...rugs, totalCents: 7777 }], payment: "FAILED" });
  await order("2041-03-11T14:00:00Z", { things: [{ ...rugs, totalCents: 7777 }], payment: null });

  await db.store.update({ where: { id: rugs.storeId }, data: { status: "SUSPENDED" } });

  const { before: earlier, sales, stalls } = await see("2041-03-10", "2041-03-12");

  assert.deepEqual(sales, {
    cents: 6750 + 9900 + 300, orders: 2, closedOrders: 1, feeCents: 675 + 990, refundedCents: 2588 + 800,
    by: "day", parts: [16650, 300, 0].map((cents, index) => ({ from: `2041-03-1${index}`, to: `2041-03-1${index}`, cents }))
  });
  assert.deepEqual((await read("days", "2041-03-10", "2041-03-12")).slice(1), [["2041-03-10", "0", "1", "166.50"], ["2041-03-11", "0", "1", "3.00"], ["2041-03-12", "0", "0", "0.00"]]);
  assert.deepEqual(earlier, { days: 3, cents: 0, orders: 0, visits: 0 });
  assert.deepEqual(stalls, { count: 2, best: [{ id: rugs.storeId, name: "Rugs", slug: rugs.slug, isOpen: false, cents: 10200, orders: 2 }, { id: pots.storeId, name: "Pots", slug: pots.slug, isOpen: true, cents: 6750, orders: 1 }] });
  assert.deepEqual((await see("2041-03-13", "2041-03-15")).before, { days: 3, cents: 16950, orders: 2, visits: 0 });

  // Its only order was cancelled, so it didn't sell anything. The file still says what went back.
  const vases = await createStall("Vases");
  await order("2041-04-01T12:00:00Z", { things: [{ ...vases, totalCents: 800, status: "CANCELLED" }], status: "CANCELLED", payment: "REFUNDED" });
  assert.deepEqual((await see("2041-04-01", "2041-04-01")).stalls, { count: 0, best: [] });
  assert.equal((await read("stalls", "2041-04-01", "2041-04-01")).length, 2);
});

test("days begin and end where the administrator is", async () => {
  const stall = await createStall("Clock");
  // 23:30 in Addis Ababa on the 14th, half past midnight on the 15th, and the last minute of the 15th.
  await order("2042-05-14T20:30:00Z", { things: [{ ...stall, totalCents: 100 }] });
  await order("2042-05-14T21:30:00Z", { things: [{ ...stall, totalCents: 20 }] });
  await order("2042-05-15T20:59:59.999Z", { things: [{ ...stall, totalCents: 3 }] });
  const sold = async (day, timeZone) => (await see(day, day, timeZone)).sales.cents;

  assert.deepEqual([await sold("2042-05-14", "Africa/Addis_Ababa"), await sold("2042-05-15", "Africa/Addis_Ababa")], [100, 23]);
  assert.deepEqual([await sold("2042-05-14"), await sold("2042-05-15"), await sold("2042-05-15", "Mars/Olympus")], [120, 3, 3]);
  assert.deepEqual([await sold("2042-05-15", "+23:59"), await sold("2042-05-14", "-23:59")], [120, 3]);
  assert.deepEqual((await see("2042-05-14", "2042-05-15", "Africa/Addis_Ababa")).sales.parts.map(({ cents }) => cents), [100, 23]);
});

test("the ten stalls that sold most are named, and all of them are in the file", async () => {
  const stalls = await Promise.all(Array.from({ length: 12 }, (_, index) => createStall(`Stall ${String(index).padStart(2, "0")}`)));
  // The first two sold as much as each other.
  await Promise.all(stalls.map((stall, index) => order("2043-06-01T10:00:00Z", { things: [{ ...stall, totalCents: 1000 - Math.max(index, 1) }] })));

  const { best, count } = (await see("2043-06-01", "2043-06-01")).stalls;

  assert.deepEqual([count, best.map(({ name }) => name)], [12, Array.from({ length: 10 }, (_, index) => `Stall ${String(index).padStart(2, "0")}`)]);
  assert.equal((await read("stalls", "2043-06-01", "2043-06-01")).length, 13);
});

test("a busy day counts whole, also when more orders come in than are read at once", async () => {
  const stall = await createStall("Busy");
  const orders = Array.from({ length: 1001 }, () => ({ id: randomUUID(), orderNumber: randomUUID(), linkKey: randomUUID(), contactName: "Bethel Buyer", contactEmail: "bethel@example.invalid", status: "PAID", placedAt: new Date("2044-07-01T10:00:00Z"), subtotalCents: 5, totalCents: 5, shippingAddress: {} }));
  await db.order.createMany({ data: orders });
  await db.orderItem.createMany({ data: orders.map(({ id: orderId }) => ({ orderId, productId, storeId: stall.storeId, productTitle: "Thing", quantity: 1, unitPriceCents: 5, totalCents: 5 })) });
  await db.payment.createMany({ data: orders.map(({ id: orderId }) => ({ orderId, providerRef: randomUUID(), amountCents: 5, status: "PAID" })) });

  const { cents, orders: count } = (await see("2044-07-01", "2044-07-01")).sales;

  assert.deepEqual([cents, count], [5005, 1001]);
  assert.equal(new Set((await read("orders", "2044-07-01", "2044-07-01")).map(([number]) => number)).size, 1002);
});

test("the files have everything about the money, and nobody's name or address", async () => {
  const [pots, rugs] = [await createStall("=1+1"), await createStall('Rugs, "fine" ones')];
  const { orderNumber } = await order("2045-01-02T22:00:00Z", {
    things: [{ ...pots, totalCents: 5000, paidCents: 5175, soldCents: 4500, feeCents: 450 }, { ...rugs, totalCents: 1000, paidCents: 1150, soldCents: 1000, feeCents: 100 }],
    discountCents: 500, discountCode: "TEN", discountStoreId: pots.storeId, taxCents: 825, deliveryCents: 700, status: "SHIPPED"
  });
  const { orderNumber: second, id: orderId, items: [item] } = await order("2045-01-03T10:00:00Z", { things: [{ ...rugs, totalCents: 1000, paidCents: 900, soldCents: 1000, feeCents: 100 }], discountCents: 100, discountCode: "OURS" });
  await db.refund.create({ data: { orderId, storeId: rugs.storeId, decidedBy: "SELLER", amountCents: 450, lines: { create: { orderItemId: item.id, amountCents: 450 } } } });

  assert.deepEqual(await read("orders", "2045-01-01", "2045-01-31", "Africa/Addis_Ababa"), [
    ["Order", "Day", "Status", "Country", "Stalls", "Things", "Delivery", "Discount", "Discount code", "Discount paid by", "Tax", "Paid", "Given back", "Our fee"],
    [orderNumber, "2045-01-03", "On the way", "ET", `'=1+1 / Rugs, "fine" ones`, "60.00", "7.00", "5.00", "TEN", "'=1+1", "8.25", "70.25", "0.00", "5.50"],
    [second, "2045-01-03", "Paid", "ET", 'Rugs, "fine" ones', "10.00", "0.00", "1.00", "OURS", "Marketplace", "0.00", "9.00", "4.50", "0.50"]
  ]);
  assert.deepEqual(await read("stalls", "2045-01-01", "2045-01-31"), [
    ["Stall", "Address", "Orders", "Sales", "Delivery", "Our fee", "For the stall", "Given back to buyers"],
    ["'=1+1", `/stalls/${pots.slug}`, "1", "45.00", "7.00", "4.50", "47.50", "0.00"],
    ['Rugs, "fine" ones', `/stalls/${rugs.slug}`, "2", "15.00", "0.00", "1.50", "13.50", "4.50"]
  ]);
  assert.deepEqual(await read("days", "2045-01-02", "2045-01-03"), [["Day", "Visits", "Orders", "Sales"], ["2045-01-02", "0", "1", "55.00"], ["2045-01-03", "0", "1", "5.00"]]);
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

test("searches are added up for the administrator's days, the most common first", async () => {
  const note = (words, moment, times = 1) => Promise.all(Array.from({ length: times }, () => noteEmptySearch(prisma, words, Date.parse(moment))));
  await note("ሻማ", "2046-02-01T10:59:00Z", 3);
  await note("ሻማ", "2046-02-02T21:30:00Z", 2);
  await note("=cmd", "2046-02-01T10:00:00Z", 2);
  await note("lamp", "2046-02-01T10:00:00Z", 2);
  await note("lamp", "2046-01-31T20:59:59Z", 9);
  await note("lamp", "2046-02-03T21:00:00Z", 9);

  const { searches } = await see("2046-02-01", "2046-02-03", "Africa/Addis_Ababa");

  assert.deepEqual(searches, { count: 9, words: [{ text: "ሻማ", count: 5, lastDay: "2046-02-03" }, { text: "=cmd", count: 2, lastDay: "2046-02-01" }, { text: "lamp", count: 2, lastDay: "2046-02-01" }] });
  assert.deepEqual(await read("searches", "2046-02-01", "2046-02-03", "Africa/Addis_Ababa"), [["Looked for", "Times", "Last day"], ["ሻማ", "5", "2046-02-03"], ["'=cmd", "2", "2046-02-01"], ["lamp", "2", "2046-02-01"]]);

  await db.emptySearch.createMany({ data: Array.from({ length: 25 }, (_, index) => ({ hour: new Date("2046-03-01T10:00:00Z"), words: `word ${index}` })) });
  const { count, words } = (await see("2046-03-01", "2046-03-01")).searches;
  assert.deepEqual([count, words.length, (await read("searches", "2046-03-01", "2046-03-01")).length], [25, 20, 26]);
});

test("made-up words can't fill the database, and old ones go away", async () => {
  const hour = new Date("2047-04-01T10:00:00Z");
  await db.emptySearch.createMany({ data: Array.from({ length: MOST_IN_AN_HOUR }, (_, index) => ({ hour, words: `made up ${index}` })) });
  await noteEmptySearch(prisma, "one more", hour.getTime());
  await noteEmptySearch(prisma, "made up 7", hour.getTime() + 60_000);
  assert.deepEqual([await db.emptySearch.count({ where: { hour } }), (await db.emptySearch.findUnique({ where: { hour_words: { hour, words: "made up 7" } } })).count], [MOST_IN_AN_HOUR, 2]);

  const cleaner = new OldRecordsCleaner(prisma);
  const day = 86_400_000;
  await cleaner.clean(Date.now());
  assert.equal(await db.emptySearch.count({ where: { hour } }), MOST_IN_AN_HOUR);
  // Only this hour's, so that the clock of this test doesn't take away what others need.
  const removed = [];
  const others = { deleteMany: async () => undefined };
  const spy = new OldRecordsCleaner({ emptySearch: { deleteMany: async ({ where }) => removed.push(await db.emptySearch.deleteMany({ where: { AND: [where, { hour }] } })) }, visit: others, problem: others, moneyAlert: others });
  await spy.clean(hour.getTime() + 400 * day);
  await spy.clean(hour.getTime() + 400 * day + 1);
  assert.deepEqual(removed, [{ count: 0 }, { count: MOST_IN_AN_HOUR }]);
});

test("visits are added up for the administrator's days, with the sites that sent most people", async () => {
  const visits = new VisitsService(prisma);
  const come = async (source, moment, times = 1) => { while (times--) await visits.note(source, Date.parse(moment)); };
  // In Addis Ababa, the first of February begins at 21:00 the evening before.
  await come("google.com", "2047-01-31T20:59:59Z");
  await come("", "2047-01-31T21:00:00Z", 2);
  await come("google.com", "2047-02-01T09:30:00Z", 3);
  await Promise.all([1, 2, 3].map(() => come("telegram.org", "2047-02-02T20:59:59Z")));
  await come("telegram.org", "2047-02-02T21:00:00Z");

  const { before, visits: seen } = await see("2047-02-01", "2047-02-02", "Africa/Addis_Ababa");
  assert.deepEqual(seen, { count: 8, sources: [{ name: "google.com", count: 3 }, { name: "telegram.org", count: 3 }, { name: "", count: 2 }] });
  assert.equal(before.visits, 1);
  assert.deepEqual((await read("days", "2047-02-01", "2047-02-02", "Africa/Addis_Ababa")).slice(1).map((line) => line.slice(0, 2)), [["2047-02-01", "5"], ["2047-02-02", "3"]]);
});

test("made-up sites can't make the list of visits endless, and are still counted", async () => {
  const visits = new VisitsService(prisma);
  const hour = new Date("2048-05-01T10:00:00Z");
  for (let number = 0; number < MOST_SOURCES_IN_AN_HOUR + 5; number++) await visits.note(`s${number}.example`, hour.getTime());
  await visits.note("s1.example", hour.getTime());

  const countOf = async (source) => (await db.visit.findUnique({ where: { hour_source: { hour, source } } }))?.count;
  assert.deepEqual([await countOf("s1.example"), await countOf(""), await countOf("s104.example")], [2, 5, undefined]);
});

test("old visits, solved problems and reminders about money don't stay for ever", async () => {
  const day = 86_400_000;
  const now = Date.now();
  const at = (days) => new Date(now - days * day);
  const [old, young] = [randomUUID(), randomUUID()];
  await db.visit.createMany({ data: [{ hour: at(401), source: old }, { hour: at(399), source: young }] });
  await db.problem.createMany({ data: [[old, 31], [young, 29]].map(([key, days]) => ({ key, kind: "PAGE", place: "/", message: "", firstAt: at(90), lastAt: at(days) })) });
  await db.moneyAlert.createMany({ data: [{ about: old, createdAt: at(8) }, { about: young, createdAt: at(6) }] });
  await new OldRecordsCleaner(prisma).clean(now);

  const either = { in: [old, young] };
  assert.deepEqual((await db.visit.findMany({ where: { source: either } })).map(({ source }) => source), [young]);
  assert.deepEqual((await db.problem.findMany({ where: { key: either } })).map(({ key }) => key), [young]);
  assert.deepEqual((await db.moneyAlert.findMany({ where: { about: either } })).map(({ about }) => about), [young]);
  await Promise.all([db.visit.deleteMany({ where: { source: young } }), db.problem.deleteMany({ where: { key: young } }), db.moneyAlert.deleteMany({ where: { about: young } })]);
});

test("a search still works when counting it goes wrong", async () => {
  const broken = { emptySearch: { count: async () => { throw new Error("no database"); } } };
  await noteEmptySearch(broken, "candles");
});

test("only a sensible period can be asked for", async () => {
  const problemsWith = async (query) => (await validate(plainToInstance(ReportQueryDto, query), { whitelist: true, forbidNonWhitelisted: true })).length;
  assert.equal(await problemsWith({ from: "2028-02-29", to: "2028-03-01", timeZone: "Africa/Addis_Ababa" }), 0);
  for (const from of [undefined, "", "yesterday", "2027-02-30", "2027-13-01", "2027-1-1", "2027-01-01T00:00:00Z", "9999-12-31", ["2027-01-01"]]) {
    assert.equal(await problemsWith({ from, to: "2028-03-01" }), 1, String(from));
    assert.equal(await problemsWith({ from: "2027-01-01", to: from }), 1, String(from));
  }

  await assert.rejects(see("2048-01-02", "2048-01-01"), { status: 400, message: /before the first day/ });
  await assert.rejects(see("2048-01-01", "2049-01-01"), { status: 400, message: /a year at most/ });
  await assert.rejects(reports.getFile("orders", { from: "2048-01-01", to: "2049-01-01" }), { status: 400 });
  assert.deepEqual((await see("2048-01-01", "2048-12-31")).sales.parts.at(-1), { from: "2048-12-01", to: "2048-12-31", cents: 0 });
  assert.equal((await read("days", "2048-01-01", "2048-12-31")).length, 367);
});

const see = (from, to, timeZone) => reports.get({ from, to, timeZone });

/** The rows of a file, the way a spreadsheet reads them. */
async function read(file, from, to, timeZone) {
  const { text } = await reports.getFile(file, { from, to, timeZone });
  assert.equal(text[0], "\uFEFF");
  assert.doesNotMatch(text, /Bethel|bethel|Demo Street|Adama/);

  return text.slice(1).trimEnd().split("\r\n").map((line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(([, quoted, plain]) => quoted?.replaceAll('""', '"') ?? plain));
}

async function createStall(name) {
  const { sellerProfile: { store } } = await db.user.create({
    data: { email: `${randomUUID()}@example.invalid`, fullName: "Selam Seller", passwordHash: "not-used", role: "SELLER", sellerProfile: { create: { status: "APPROVED", store: { create: { name, slug: randomUUID(), description: "Fixture", status: "APPROVED", openedAt: new Date() } } } } },
    include: { sellerProfile: { include: { store: true } } }
  });

  return { storeId: store.id, slug: store.slug };
}

/** The first stall delivers. */
async function order(placedAt, { deliveryCents = 0, payment = "PAID", things, ...changes }) {
  const subtotalCents = things.reduce((total, thing) => total + thing.totalCents, 0);
  const totalCents = subtotalCents + deliveryCents + (changes.taxCents ?? 0) - (changes.discountCents ?? 0);

  return db.order.create({
    data: {
      orderNumber: randomUUID(), linkKey: randomUUID(), contactName: "Bethel Buyer", contactEmail: "bethel@example.invalid", status: "PAID", placedAt, subtotalCents, shippingCents: deliveryCents, totalCents,
      shippingAddress: { fullName: "Bethel Buyer", line1: "12 Demo Street", city: "Adama", country: "ET" },
      ...changes,
      items: {
        create: things.map(({ slug: _slug, status = "PAID", ...thing }, index) => ({ productId, productTitle: "Thing", quantity: 1, unitPriceCents: thing.totalCents, sellerFulfillmentStatus: status, createdAt: new Date(Date.parse(placedAt) + index), ...thing }))
      },
      deliveries: { create: { storeId: things[0].storeId, priceCents: deliveryCents, paidCents: deliveryCents, earnedCents: deliveryCents, sendBy: new Date(placedAt), arrivesFrom: new Date(placedAt), arrivesTo: new Date(placedAt) } },
      ...(payment ? { payment: { create: { providerRef: randomUUID(), amountCents: totalCents, status: payment } } } : {})
    },
    include: { items: { orderBy: { createdAt: "asc" } } }
  });
}
