#!/usr/bin/env node
// Looks at a running shop from outside, like a visitor. It changes nothing and needs no password.
// node apps/api/scripts/check-live.js https://the-shop https://the-api/api

const [site, api] = process.argv.slice(2).map((address) => address.replace(/\/+$/, ""));
const checks = [];

if (!site || !api) {
  console.error("Usage: node apps/api/scripts/check-live.js https://the-shop https://the-api/api");
  process.exit(2);
}

const check = (name, look) => checks.push({ name, look });
// The free plan of Render needs up to a minute to wake up.
const get = (url, options = {}) => fetch(url, { signal: AbortSignal.timeout(90_000), redirect: "manual", ...options });
const ask = async (path) => {
  const response = await get(api + path);

  if (!response.ok) {
    throw new Error(`${path} answered ${response.status}`);
  }

  return (await response.json()).data;
};
const read = async (path) => {
  const response = await get(site + path);

  if (response.status !== 200) {
    throw new Error(`${path} answered ${response.status}`);
  }

  return { headers: response.headers, html: await response.text() };
};
const must = (isRight, problem) => {
  if (!isRight) {
    throw new Error(problem);
  }
};
let product;
let stall;

check("The API answers", async () => must((await ask("/health")).status === "ok", "It isn't healthy"));
check("The API is version 2, and reaches the database", async () => {
  await ask("/home");
  stall = (await ask("/stalls")).items[0];
  product = (await ask("/products?limit=1")).items[0];

  return `${product ? "products" : "no product yet"}, ${stall ? "stalls" : "no open stall yet"}`;
});
check("The API lets the shop's own pages in", async () => {
  const allowed = (await get(`${api}/categories`, { headers: { Origin: site } })).headers.get("access-control-allow-origin");

  must(allowed === site, `CORS_ORIGIN has to contain ${site}`);
});
check("The API keeps strangers out", async () => {
  const { status } = await get(`${api}/admin/work`);

  must(status === 401, `/admin/work answered ${status} without a sign-in`);
});
check("Stripe is set up", async () => {
  // Without a signature it has to be refused, and only an API that has Stripe's secrets can say so.
  const { status } = await get(`${api}/checkout/webhooks/stripe`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });

  must(status === 400, status === 503 ? "STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET is missing" : `A message without a signature got ${status}`);
});
check("The pages use this API", async () => {
  const policy = (await read("/")).headers.get("content-security-policy") ?? "";

  must(policy.includes(new URL(api).origin), "NEXT_PUBLIC_API_URL is another address");
});
check("The pages open", async () => {
  const paths = ["/", "/products", "/stalls", "/cart", "/login", "/register", "/track", "/about", "/returns", "/terms", "/privacy", product && `/products/${product.slug}`, stall && `/stalls/${stall.slug}`].filter(Boolean);
  const pages = await Promise.all(paths.map(read));
  const empty = paths.filter((_path, index) => !/<h1[\s>]/.test(pages[index].html));

  must(empty.length === 0, `No heading on ${empty.join(", ")}`);

  return paths.join(" ");
});
check("The pages say who runs the shop", async () => {
  const pages = await Promise.all(["/about", "/terms", "/privacy"].map(read));
  const gaps = [...new Set(pages.flatMap(({ html }) => [...html.matchAll(/data-gap="(\w+)"/g)].map(([, gap]) => gap)))];

  must(gaps.length === 0, `Fill in ${gaps.join(", ")} in apps/web/src/lib/business.ts`);
});
check("Photos open", async () => {
  if (!product) {
    return "no product yet";
  }

  const { html } = await read(`/products/${product.slug}`);
  const addresses = [...html.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map(([, address]) => new URL(address.replaceAll("&amp;", "&"), site).href).slice(0, 4);
  const answers = await Promise.all(addresses.map((address) => get(address)));
  const broken = addresses.filter((_address, index) => !answers[index].ok || !answers[index].headers.get("content-type")?.startsWith("image/"));

  must(broken.length === 0, `These don't: ${broken.join(" ")}`);

  return `${addresses.length} on ${product.title}`;
});
check("Search engines find the pages", async () => {
  const [{ html: robots }, { html: sitemap }] = await Promise.all(["/robots.txt", "/sitemap.xml"].map(read));

  must(robots.includes(`${site}/sitemap.xml`), "robots.txt names another address");
  must(!product || sitemap.includes(`${site}/products/`), "The sitemap has no products");
});

(async () => {
  let failed = 0;

  for (const { name, look } of checks) {
    const started = Date.now();

    try {
      const note = await look();

      console.log(`OK     ${name}${note ? ` (${note})` : ""}, ${Date.now() - started} ms`);
    } catch (error) {
      failed += 1;
      console.log(`WRONG  ${name}: ${error.message}`);
    }
  }

  console.log(failed ? `${failed} of ${checks.length} are wrong.` : `All ${checks.length} are fine.`);
  process.exitCode = failed ? 1 : 0;
})();
