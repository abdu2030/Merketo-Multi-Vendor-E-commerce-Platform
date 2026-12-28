// Use the compiled production middleware with two independent HTTP servers and Redis clients.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const { randomUUID } = require("node:crypto");
const express = require("express");

const { RedisConnectionFactory } = require("../apps/api/dist/modules/jobs/redis-connection.factory");
const { SharedRateCounter } = require("../apps/api/dist/common/middleware/shared-rate-counter");
const { createRateLimitMiddleware } = require("../apps/api/dist/common/middleware/rate-limit.middleware");

test("two HTTP instances share a limit, expire together, and fail closed on Redis disconnect", async (t) => {
  const values = { REDIS_URL: "redis://127.0.0.1:16387", QUEUE_PREFIX: randomUUID() };
  const config = { get: (key) => values[key] };
  const counter = [];
  const urls = [];
  for (let i = 0; i < 2; i++) {
    const shared = new SharedRateCounter(new RedisConnectionFactory(config));
    counter.push(shared);
    t.after(() => shared.onModuleDestroy());
    const app = express();
    app.use(createRateLimitMiddleware({ windowMs: 1500, max: 2, shared }));
    app.get("/", (_req, res) => res.send("ok"));
    const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
    t.after(() => new Promise(resolve => server.close(resolve)));
    urls.push("http://127.0.0.1:" + server.address().port);
  }
  await t.test("shared count", async () => {
    for (const c of counter) await c.onModuleInit();
    assert.equal((await fetch(urls[0])).headers.get("x-ratelimit-remaining"), "1");
    assert.equal((await fetch(urls[1])).headers.get("x-ratelimit-remaining"), "0");
    assert.equal((await fetch(urls[0])).status, 429);
  });
  await new Promise(r => setTimeout(r, 1550));
  assert.equal((await fetch(urls[1])).status, 200);
  counter[0].onModuleDestroy();
  assert.equal((await fetch(urls[0])).status, 503);
});

test("the API doesn't listen before Redis answers, so the visitor who wakes it isn't refused", async (t) => {
  // Redis on the internet needs a moment to connect.
  const slow = net.createServer((socket) => setTimeout(() => socket.pipe(net.connect(16387, "127.0.0.1").on("error", () => {})).pipe(socket), 300));
  await new Promise((resolve) => slow.listen(0, "127.0.0.1", resolve));
  const values = { REDIS_URL: "redis://127.0.0.1:" + slow.address().port, QUEUE_PREFIX: randomUUID() };
  const shared = new SharedRateCounter(new RedisConnectionFactory({ get: (key) => values[key] }));
  t.after(() => { shared.onModuleDestroy(); slow.close(); });

  await assert.rejects(shared.increment("visitor", 1000));
  await shared.onModuleInit();
  assert.equal((await shared.increment("visitor", 1000)).count, 1);
});

test("the API counts what each visitor asks for, and nothing else", async (t) => {
  const webServerKey = randomUUID();
  const { ask, web } = await startApi(t, { RATE_LIMIT_MAX: "3", WEB_SERVER_KEY: webServerKey });

  await t.test("visitors behind the same machine have their own count", async () => {
    for (const status of [200, 200, 200, 429]) assert.equal((await ask("203.0.113.1")).status, status);
    assert.equal((await ask("203.0.113.2")).status, 200);
    assert.equal((await ask("198.51.100.9, 203.0.113.1")).status, 429, "a made-up address in front changes nothing");
  });

  await t.test("a browser asking whether it may ask doesn't count", async () => {
    const preflight = { method: "OPTIONS", headers: { Origin: web, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization" } };
    for (let i = 0; i < 5; i++) assert.equal((await ask("203.0.113.3", preflight)).status, 204);
    const answer = await ask("203.0.113.3");
    assert.equal(answer.headers.get("x-ratelimit-remaining"), "2");
    assert.equal(answer.headers.get("cache-control"), "no-store");
  });

  await t.test("a refused browser can read why, and how long to wait", async () => {
    const refused = await ask("203.0.113.1", { headers: { Origin: web } });
    assert.equal(refused.status, 429);
    assert.equal(refused.headers.get("access-control-allow-origin"), web);
    assert.match(refused.headers.get("access-control-expose-headers"), /Retry-After/);
    assert.ok(Number(refused.headers.get("retry-after")) <= 60);
    assert.equal((await refused.json()).message, "Too many requests from your connection. Wait a minute, then try again.");
  });

  await t.test("a page from the web server counts for the visitor who opened it", async () => {
    const server = "192.0.2.50";
    const askFor = (visitor, key) => ask(server, { headers: { "X-Visitor-Address": visitor, "X-Web-Server-Key": key } });
    for (let i = 0; i < 4; i++) assert.equal((await askFor("203.0.113.1" + i, webServerKey)).status, 200);
    assert.equal((await askFor("203.0.113.1", webServerKey)).status, 429, "together with what their browser asked for");
    // Without the right key, the one who asks is the one who counts.
    for (const [status, key] of [[200, "guess"], [200, ""], [200, webServerKey + "x"], [429, "guess"]]) assert.equal((await askFor("203.0.113.99", key)).status, status);
    assert.equal((await askFor("nobody", webServerKey)).status, 429);
  });
});

test("guessing discount codes is slow, and doesn't keep anyone from paying without one", async (t) => {
  const { ask } = await startApi(t, { RATE_LIMIT_MAX: "1000" });
  const limitOf = async (method, path, body) => {
    const { headers } = await ask("203.0.113.1", { path, method, body: body && JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    return [headers.get("x-ratelimit-limit"), headers.get("x-ratelimit-remaining")].map(Number);
  };

  assert.deepEqual(await limitOf("GET", "/cart/discount?code=GUESS1"), [300, 299]);
  assert.deepEqual(await limitOf("POST", "/checkout/sessions", { discountCode: "GUESS2" }), [300, 298], "both ways to guess count together");
  assert.equal((await limitOf("POST", "/checkout/sessions", {}))[0], 1000);
  assert.deepEqual(await limitOf("POST", "/seller/store/discounts", {}), [100, 99]);
  assert.deepEqual(await limitOf("PUT", "/seller/store/discounts/any", {}), [100, 98]);
});

/** The whole API as it runs on Render, where each request has come through a machine of Cloudflare. */
async function startApi(t, settings) {
  const { database, web } = require("./browser/fixture.cjs");
  const api = "http://127.0.0.1:15133/api";
  const server = spawn(process.execPath, ["apps/api/dist/main.js"], { stdio: "ignore", env: { ...process.env,
    NODE_ENV: "test", BIND_HOST: "127.0.0.1", PORT: "15133", FRONTEND_URL: web, CORS_ORIGIN: web, DATABASE_URL: database, REDIS_URL: "redis://127.0.0.1:16387",
    QUEUE_PREFIX: randomUUID(), JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(), GMAIL_USER: "", GMAIL_APP_PASSWORD: "", ...settings } });
  t.after(() => server.kill());
  const ask = (visitor, { headers, path = "/health", ...options } = {}) => fetch(api + path, { ...options, headers: { "X-Forwarded-For": visitor + ", 172.68.10.4", ...headers } });
  for (let n = 0; !(await ask("192.0.2.1").catch(() => null))?.ok; n++) {
    if (n >= 100 || server.exitCode !== null) throw new Error("The API didn't start.");
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  return { ask, web };
}
