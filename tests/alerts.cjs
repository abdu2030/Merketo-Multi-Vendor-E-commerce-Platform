// What goes wrong in the shop is kept, and the administrators get an email about it, but not a hundred.
// These tests run the compiled code against a real PostgreSQL database, which can already hold problems and stuck money.
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { AlertMailer } = require("../apps/api/dist/modules/problems/alert-mailer.service");
const { ProblemLogger } = require("../apps/api/dist/modules/problems/problem-logger");
const { ProblemsService } = require("../apps/api/dist/modules/problems/problems.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
// Without digits, because a long number would be left out of a problem.
const run = randomUUID().slice(0, 8).replace(/\d/g, (digit) => "ghijklmnop"[digit]);
const admin = `alerts-${run}@example.invalid`;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const start = Date.now();
const at = (ms) => new Date(start + ms);

let buyerId;
let storeId;

/** An API with its own memory. `sent` is what this administrator got. */
function startApi({ on = prisma, isConfigured = true, works = () => true } = {}) {
  const sent = [];
  const problems = new ProblemsService(on);
  const mail = { isConfigured: () => isConfigured, sendQueuedEmail: async (job) => works(job) && (job.to !== admin || Boolean(sent.push(job))) };

  return { alerts: new AlertMailer(on, mail, problems), problems, sent };
}

const mistake = (message, place = `POST /${run}`) => ({ kind: "REQUEST", place, message });
const ours = { place: { contains: run } };

before(async () => {
  await db.user.create({ data: { email: admin, fullName: "Abeba Admin", passwordHash: "unused", role: "ADMIN" } });
  const buyer = await db.user.create({ data: { email: `buyer-${admin}`, fullName: "Bethel Buyer", passwordHash: "unused" } });
  buyerId = buyer.id;
  storeId = (await db.sellerProfile.create({ data: { status: "APPROVED", user: { create: { email: `seller-${admin}`, fullName: "Selam Maker", passwordHash: "unused" } },
    store: { create: { name: "Alerts", slug: `alerts-${run}`, description: "Fixture", status: "APPROVED" } } }, include: { store: true } })).store.id;
});

beforeEach(async () => {
  // What other tests left behind would be in these emails too.
  await db.problem.deleteMany();
  await startApi().alerts.run(at(0));
});

after(async () => {
  await db.problem.deleteMany({ where: ours });
  await db.order.deleteMany({ where: { buyerId } });
  await db.payment.deleteMany({ where: { providerRef: { contains: run } } });
  await db.user.delete({ where: { email: admin } });
  await Promise.all([db.$disconnect(), prisma.$disconnect()]);
});

test("the same mistake is one problem, however often it happens and on however many servers", async () => {
  const [one, other] = [startApi(), startApi()];
  one.problems.note(mistake("Error: Stripe took 31 s"), at(1000));
  one.problems.note(mistake("Error: Stripe took 45 s"), at(3000));
  other.problems.note(mistake("Error: Stripe took 9 s"), at(2000));
  other.problems.note(mistake("Error: Something else"), at(2000));
  await Promise.all([one.problems.save(), other.problems.save()]);

  const { items } = await one.problems.list();
  assert.deepEqual(items.map(({ count, message }) => [message.replace(/\d+/, "n"), count]).sort(), [["Error: Something else", 1], ["Error: Stripe took n s", 3]]);
  const slow = items.find(({ count }) => count === 3);
  assert.ok(slow.firstAt < slow.lastAt);

  // Solved is gone, until it happens again.
  await one.problems.solve(slow.id);
  await assert.rejects(one.problems.solve(slow.id), { status: 404 });
  one.problems.note(mistake("Error: Stripe took 2 s"), at(5000));
  await one.problems.save();
  assert.deepEqual((await one.problems.list()).items.map(({ count, message }) => [message, count]), [["Error: Stripe took 2 s", 1], ["Error: Something else", 1]], "the last one comes first");
});

test("strangers can't keep our own mistakes out of the list", async () => {
  const { problems } = startApi();
  const letters = (number) => String(number).replace(/\d/g, (digit) => "abcdefghij"[digit]);
  const pageBroke = (message, minutes) => problems.note({ kind: "PAGE", place: `/${run}`, message }, at(minutes * MINUTE));
  problems.note(mistake("Error: Ours"));
  for (let number = 0; number < 120; number++) pageBroke(letters(number), 1);
  await problems.save();
  assert.equal(await db.problem.count({ where: { kind: "PAGE" } }), 50);

  // A page that really broke gets in, and stays as long as it goes on.
  pageBroke("Real", 2);
  await problems.save();
  for (let minute = 3; minute < 63; minute++) {
    pageBroke(letters(minute + 200), minute);
    if (minute % 20 === 0) pageBroke("Real", minute);
    if (minute % 10 === 0) await problems.save();
  }
  await problems.save();
  assert.equal(await db.problem.count({ where: { kind: "PAGE" } }), 50);
  assert.equal((await db.problem.findFirst({ where: { ...ours, message: "Real" } })).count, 4);
  assert.equal(await db.problem.count({ where: { ...ours, kind: "REQUEST" } }), 1);
});

test("signs that the database can't keep don't stop the alerts", async () => {
  const { alerts, problems, sent } = startApi();
  problems.note({ kind: "PAGE", place: `/${run}`, message: "Zero\0 and half an emoji \ud83d" });
  problems.note(mistake("Error: Ours"));
  await alerts.run(at(MINUTE));
  assert.deepEqual(sent.map(({ kind, problems }) => [kind, problems.length]), [["problem-alert", 2]]);
  assert.equal(await db.problem.count({ where: { ...ours, message: "Zero and half an emoji " } }), 1);

  // Whatever else can't be saved doesn't mean that the database is away.
  problems.save = async () => { throw new Error("No room"); };
  for (let minute = 2; minute < 10; minute++) await alerts.run(at(minute * MINUTE));
  assert.equal(sent.length, 1);
});

test("the first problem is emailed right away, and the rest once an hour", async () => {
  const { alerts, problems, sent } = startApi();
  problems.note(mistake("Error: First"));
  problems.note(mistake("Error: First"));
  await alerts.run(at(MINUTE));
  assert.deepEqual(sent, [{ kind: "problem-alert", to: admin, recipientName: "Abeba Admin", problems: [{ kind: "REQUEST", place: `POST /${run}`, count: 2 }] }]);

  // More of the same isn't news. Something else waits until the hour is over.
  problems.note(mistake("Error: First"), at(2 * MINUTE));
  problems.note(mistake("Error: Second", `GET /${run}`));
  problems.note(mistake("Error: Third", `PUT /${run}`));
  await alerts.run(at(30 * MINUTE));
  assert.equal(sent.length, 1);
  await Promise.all([alerts.run(at(62 * MINUTE)), startApi().alerts.run(at(62 * MINUTE))]);
  await alerts.run(at(63 * MINUTE));
  const later = sent.slice(1).flatMap((email) => email.problems.map(({ place }) => place));
  assert.ok(later.every((place) => place !== `POST /${run}`) && later.length <= 2);

  // A day later it doesn't happen any more. And then it does, so nobody has looked at it.
  await alerts.run(at(25 * HOUR));
  assert.ok(sent.slice(1).every((email) => email.problems.every(({ place }) => place !== `POST /${run}`)));
  problems.note(mistake("Error: First"), at(25 * HOUR));
  await alerts.run(at(27 * HOUR));
  assert.deepEqual(sent.at(-1).problems, [{ kind: "REQUEST", place: `POST /${run}`, count: 4 }]);
  // And after this it didn't happen any more.
  await alerts.run(at(60 * HOUR));
  assert.equal(sent.at(-1).problems[0].count, 4);
});

test("solving one problem doesn't bring the next email sooner", async () => {
  const { alerts, problems, sent } = startApi();
  for (const [minute, emails] of [[1, 1], [30, 1], [62, 2]]) {
    problems.note(mistake(`Error: ${"x".repeat(minute)}`));
    await alerts.run(at(minute * MINUTE));
    assert.equal(sent.length, emails);
    if (minute === 1) await db.problem.deleteMany({ where: ours });
  }
});

test("an administrator who can't get emails doesn't keep the others from getting them", async () => {
  const other = await db.user.create({ data: { email: `a'${admin}`, fullName: "First In Line", passwordHash: "unused", role: "ADMIN", createdAt: new Date(0) } });
  try {
    const { alerts, problems, sent } = startApi({ works: (job) => { if (job.to === other.email) throw new Error("Email address is invalid."); return true; } });
    problems.note(mistake("Error: First"));
    await alerts.run(at(MINUTE));
    assert.equal(sent.length, 1);
  } finally {
    await db.user.delete({ where: { id: other.id } });
  }
});

test("an email that didn't get out goes out later", async () => {
  let works = false;
  const { alerts, problems, sent } = startApi({ works: () => works });
  problems.note(mistake("Error: First"));
  await alerts.run(at(MINUTE));
  assert.equal((await db.problem.findFirst({ where: ours })).emailedAt, null);
  works = true;
  await alerts.run(at(2 * MINUTE));
  assert.equal(sent.length, 0, "it waits a little before it tries again");
  await alerts.run(at(12 * MINUTE));
  assert.equal(sent.length, 1);

  // Without an email address to send from, everything is still in the list.
  const silent = startApi({ isConfigured: false });
  silent.problems.note(mistake("Error: Silent"));
  await silent.alerts.run(at(3 * HOUR));
  assert.equal(silent.sent.length, 0);
  assert.equal((await db.problem.findFirst({ where: { ...ours, message: "Error: Silent" } })).emailedAt, null);
});

test("money that doesn't get to a buyer is emailed once, and again after the next refusal", async () => {
  const { alerts, sent } = startApi();
  const payment = (data) => db.payment.create({ data: { providerRef: `cs_${run}_${randomUUID()}`, amountCents: 3300, ...data } });
  const order = await db.order.create({ data: { orderNumber: `ALERT-${run}`, buyerId, status: "CANCELLED", subtotalCents: 2000, totalCents: 2000, shippingAddress: {},
    payment: { create: { providerRef: `cs_${run}`, amountCents: 2000, status: "PAID" } } } });
  const refund = (data) => db.refund.create({ data: { orderId: order.id, storeId, decidedBy: "SELLER", amountCents: 2000, ...data } });
  const refused = await refund({ status: "FAILED", providerRef: `re_${run}` });
  await refund({ status: "OWED", attempts: 3, amountCents: 500 });
  await payment({ status: "PAID", refundReason: "Sold out: Mug", refundRef: `re_lost_${run}` });
  await payment({ status: "FAILED", amountCents: 4200 });
  // Nothing is wrong with these, or not yet.
  await refund({ status: "OWED", attempts: 1 });
  await refund({ status: "SENT", attempts: 1 });
  await payment({ status: "PAID", refundReason: "Sold out: Mug" });
  await payment({ status: "EXPIRED" });
  // Stripe is just being asked.
  await payment({ status: "PAID", refundReason: "Sold out: Mug", createdAt: at(-2 * HOUR) });

  await Promise.all([alerts.run(at(MINUTE)), startApi().alerts.run(at(MINUTE))]);
  await alerts.run(at(2 * MINUTE));
  const emails = await db.moneyAlert.findMany({ where: { createdAt: at(MINUTE) } });
  assert.equal(emails.length, 4, "each of them once, by whichever server was first");

  // Someone sent it again, and the bank refused that one too.
  await db.refund.update({ where: { id: refused.id }, data: { providerRef: `re_again_${run}` } });
  await alerts.run(at(3 * MINUTE));
  assert.deepEqual(sent.at(-1), { kind: "money-alert", to: admin, recipientName: "Abeba Admin", unpaid: [],
    stuck: [{ amountCents: 2000, currency: "USD", orderNumber: `ALERT-${run}`, isRefused: true }] });

  // An email that didn't get out leaves nothing behind.
  await db.refund.update({ where: { id: refused.id }, data: { providerRef: `re_third_${run}` } });
  await startApi({ works: () => false }).alerts.run(at(4 * MINUTE));
  assert.equal(await db.moneyAlert.count({ where: { createdAt: at(4 * MINUTE) } }), 0);
});

test("the administrators hear it when the database stays away, and nothing is lost", async () => {
  let isAway = false;
  const refuse = async () => { throw new Error("Can't reach database server"); };
  const on = { user: { findMany: (query) => (isAway ? refuse() : db.user.findMany(query)) }, refund: db.refund, payment: db.payment, moneyAlert: db.moneyAlert,
    problem: new Proxy(db.problem, { get: (target, name) => (isAway && typeof target[name] === "function" ? refuse : target[name]) }) };
  const { alerts, problems, sent } = startApi({ on });
  await alerts.run(at(0));
  isAway = true;
  problems.note(mistake("Error: Can't reach database server"), at(MINUTE));
  for (let minute = 1; minute < 30; minute++) await alerts.run(at(minute * MINUTE));
  assert.deepEqual(sent, [{ kind: "database-away", to: admin, recipientName: "Abeba Admin", since: at(MINUTE).toISOString() }]);

  isAway = false;
  await alerts.run(at(30 * MINUTE));
  assert.equal((await db.problem.findFirst({ where: ours })).count, 1);
  assert.equal(sent.at(-1).kind, "problem-alert");
  // It goes away again right after, for a short time. That isn't worth another email.
  isAway = true;
  for (let minute = 31; minute < 60; minute++) await alerts.run(at(minute * MINUTE));
  assert.equal(sent.length, 2);
});

test("whatever the API writes to its log as a mistake becomes a problem, without saying who it happened to", async () => {
  const { problems } = startApi();
  const logger = new ProblemLogger(problems);
  const write = process.stderr.write;
  process.stderr.write = () => true;
  try {
    logger.error(`Email job ${randomUUID()} failed.`, undefined, `Email${run}`);
    logger.error(`Email job ${randomUUID()} failed.`, undefined, `Email${run}`);
    logger.error(JSON.stringify({ event: "HTTP_EXCEPTION", method: "GET", route: `/api/${run}/:id`, path: "/api/secret", errorName: "Error", errorMessage: "No room for bethel@example.invalid" }), undefined, "HttpExceptionFilter");
    logger.error(JSON.stringify({ event: "HTTP_REQUEST", method: "GET", path: `/api/${run}/7`, statusCode: 500 }), undefined, "HTTP");
    logger.warn("Not a mistake", `Email${run}`);
  } finally {
    process.stderr.write = write;
  }
  await problems.save();

  const kept = await db.problem.findMany({ where: ours, orderBy: { count: "desc" }, select: { count: true, kind: true, message: true, place: true } });
  assert.deepEqual(kept, [
    { kind: "BACKGROUND", place: `Email${run}`, message: "Email job […] failed.", count: 2 },
    { kind: "REQUEST", place: `GET /api/${run}/:id`, message: "Error: No room for […]", count: 1 }
  ]);
});

test("the API that runs keeps its mistakes, answers broken pages, and says why it stopped", async (t) => {
  const { web } = require("./browser/fixture.cjs");
  const api = "http://127.0.0.1:15134/api";
  // The last words of a server whose code threw something that nobody caught.
  const start = `require("./apps/api/dist/main.js"); process.on("message", (text) => { throw new Error(text); });`;
  const server = spawn(process.execPath, ["-e", start], { stdio: ["ignore", "ignore", "ignore", "ipc"], env: { ...process.env,
    NODE_ENV: "test", BIND_HOST: "127.0.0.1", PORT: "15134", FRONTEND_URL: "https://moved.example", CORS_ORIGIN: web, DATABASE_URL: database, REDIS_URL: "",
    JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(), STRIPE_SECRET_KEY: "", GMAIL_USER: "", GMAIL_APP_PASSWORD: "" } });
  t.after(() => server.kill());
  for (let n = 0; !(await fetch(api + "/health").catch(() => null))?.ok; n++) {
    if (n >= 100 || server.exitCode !== null) throw new Error("The API didn't start.");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const post = (path, body, type = "application/json") => fetch(api + path, { method: "POST", headers: { "Content-Type": type, Origin: web }, body });
  const report = (body) => post("/problems", JSON.stringify(body)).then(({ status }) => status);

  // Not our mistakes.
  assert.equal((await post("/auth/login", "x".repeat(11_000_000))).status, 413);
  assert.equal((await fetch(api + "/products/a%00b")).status, 404);
  assert.equal((await fetch(api + "/products?q=a%00b")).status, 400);
  assert.equal((await post("/auth/login", '{"email":"half-an-emoji-\\ud83d@example.invalid","password":"unused-1"}')).status, 400);
  assert.equal((await fetch(api + "/health", { headers: { Origin: "https://elsewhere.example" } })).status, 403);
  assert.equal(await report({ page: "https://elsewhere.example", message: "Click here" }), 400);
  // Ours: a payment message can't be read without Stripe's key, and a page that broke.
  assert.equal((await post("/checkout/webhooks/stripe", "{}")).status, 503);
  assert.equal(await report({ page: `/${run}/[slug]`, message: "TypeError: x is undefined, for bethel@example.invalid" }), 204);
  // One address can't go on for ever.
  const answers = await Promise.all(Array.from({ length: 30 }, () => report({ page: `/${run}`, message: "Again" })));
  assert.deepEqual([...new Set(answers)].sort(), [204, 429]);

  server.send(`Out of ink ${run}`);
  assert.equal(await new Promise((resolve) => server.once("exit", resolve)), 1);
  const found = await db.problem.findMany({ select: { kind: true, message: true, place: true } });
  const find = (kind, place) => found.filter((one) => one.kind === kind && one.place === place).map(({ message }) => message);
  assert.deepEqual(find("PAGE", `/${run}/[slug]`), ["TypeError: x is undefined, for […]"]);
  assert.match(find("REQUEST", "POST /api/checkout/webhooks/stripe").join(), /Stripe is not configured/);
  assert.match(find("BACKGROUND", "The API stopped").join(), /Out of ink/);
  assert.match(find("BACKGROUND", "Settings").join(), /CORS_ORIGIN/);
  assert.deepEqual(found.filter(({ kind }) => kind === "REQUEST").length, 1);
});
