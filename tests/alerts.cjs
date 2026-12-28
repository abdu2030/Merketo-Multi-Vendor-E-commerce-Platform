// What goes wrong in the shop is kept, once for each mistake, and without saying who it happened to.
// These tests run the compiled code against a real PostgreSQL database, which can already hold problems.
const { test, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const { ProblemLogger } = require("../apps/api/dist/modules/problems/problem-logger");
const { ProblemsService } = require("../apps/api/dist/modules/problems/problems.service");
const { PrismaService } = require("../apps/api/dist/modules/prisma/prisma.service");
const { database } = require("./browser/fixture.cjs");

const db = new PrismaClient({ datasourceUrl: database });
const prisma = new PrismaService({ get: (key) => (key === "DATABASE_URL" ? database : undefined) });
// Without digits, because a long number would be left out of a problem.
const run = randomUUID().slice(0, 8).replace(/\d/g, (digit) => "ghijklmnop"[digit]);
const MINUTE = 60_000;
const start = Date.now();
const at = (ms) => new Date(start + ms);

/** An API with its own memory. */
const startApi = () => ({ problems: new ProblemsService(prisma) });

const mistake = (message, place = `POST /${run}`) => ({ kind: "REQUEST", place, message });
const ours = { place: { contains: run } };

// What other tests left behind would be counted too.
beforeEach(async () => {
  await db.problem.deleteMany();
});

after(async () => {
  await db.problem.deleteMany({ where: ours });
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

test("signs that the database can't keep don't stop the rest", async () => {
  const { problems } = startApi();
  problems.note({ kind: "PAGE", place: `/${run}`, message: "Zero\0 and half an emoji \ud83d" });
  problems.note(mistake("Error: Ours"));
  await problems.save();
  assert.equal(await db.problem.count({ where: ours }), 2);
  assert.equal(await db.problem.count({ where: { ...ours, message: "Zero and half an emoji " } }), 1);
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
