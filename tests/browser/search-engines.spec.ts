import { test, expect, APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
const { web, database } = require("./fixture.cjs");
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const short = run.slice(0, 8);
const photo = web + "/images/catalog-collection.webp";
const cloud = "https://res.cloudinary.com/demo/image/upload/";
const trick = 'Odd </script><script>window.wasTricked = true</script> Pot';

test.beforeAll(async () => {
  const passwordHash = await hash(randomUUID(), 8);
  const [cups] = await Promise.all([["Cups", "For tea and coffee."], ["Empty", null]].map(([name, description]) =>
    db.category.create({ data: { name: name + " " + short, slug: String(name).toLowerCase() + "-" + run, description } })));
  const open = async (name: string, details: object) => {
    const user = await db.user.create({ data: { email: name.toLowerCase() + "-search-" + run + "@example.invalid", fullName: name, passwordHash, role: "SELLER" } });
    const profile = await db.sellerProfile.create({ data: { userId: user.id, status: "APPROVED" } });
    return db.store.create({ data: { sellerProfileId: profile.id, name: name + " " + short, slug: name.toLowerCase() + "-" + run, description: "Thrown by hand.\nFired twice.", status: "APPROVED", ...details } });
  };
  const [kiln, plain, shut] = [await open("Kiln", { bannerUrl: cloud + "v1/kiln.webp" }), await open("Plain", {}), await open("Shut", { status: "SUSPENDED" })];
  const list = (title: string, storeId: string, details: object = {}) => db.product.create({ data: { storeId, categoryId: cups.id, title, slug: title.toLowerCase().replace(/[^a-z]+/g, "-") + "-" + run, description: "Holds 300 ml.\n\n" + "Glazed inside and out. ".repeat(20),
    priceCents: 2800, stockQuantity: 4, status: "APPROVED", images: { create: { url: photo } }, ...details } });
  await list("Shut Cup", shut.id);
  await list("Draft Cup", kiln.id, { status: "PENDING_REVIEW" });
  await list("Plain Cup", plain.id);
  await list(trick, kiln.id, { stockQuantity: 0 });
  for (let n = 0; n < 11; n++) await list("Cup " + String.fromCharCode(97 + n), kiln.id);
  await list("Tumbler", kiln.id, { priceCents: 2650, averageRating: 4, reviewCount: 1, images: { create: { url: cloud + "v1312461204/sample.webp" } }, optionNames: ["Colour"],
    variants: { create: [{ optionValues: ["Blue"], priceDeltaCents: 350, stockQuantity: 4, sortOrder: 0 }, { optionValues: ["Red"], stockQuantity: 0, sortOrder: 1 }] } });
});
test.afterAll(() => db.$disconnect());

/** Reads a page like a chat app does: only the top of it, and without running anything. */
async function preview(request: APIRequestContext, path: string) {
  const response = await request.get(web + path, { headers: { "User-Agent": "TelegramBot (like TwitterBot)" } });
  const html = await response.text();
  const head = html.slice(0, html.indexOf("</head>"));
  const decode = (text?: string) => text?.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const meta = (name: string) => decode(head.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1]);
  return { html, status: response.status(), title: decode(head.match(/<title>(.*?)<\/title>/)?.[1]), description: meta("description"), photo: meta("og:image"), sharedTitle: meta("og:title"), sharedWords: meta("og:description"),
    card: meta("twitter:card"), robots: meta("robots"), address: decode(head.match(/<link rel="canonical" href="([^"]*)"/)?.[1]) };
}
const productData = (html: string) => JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]);

test("a product shows its own title, price, words and photo, and tells search engines the price of each option", async ({ page, request }) => {
  const product = await preview(request, "/products/tumbler-" + run + "?from=chat");
  expect(product).toMatchObject({ title: "Tumbler | Velabro", sharedTitle: "Tumbler", card: "summary_large_image", robots: undefined, address: web + "/products/tumbler-" + run,
    photo: cloud + "c_limit,w_1200,h_1200,f_jpg,q_auto/v1312461204/sample.webp" });
  expect(product.description).toMatch(new RegExp("^From \\$26\\.50 at Kiln " + short + "\\. Holds 300 ml\\. Glazed inside and out\\. .*[a-z.]…$"));
  expect(product.description!.length).toBeLessThanOrEqual(161);
  expect(product.sharedWords).toBe(product.description);
  const offer = (name: string, price: string, stock: string) => ({ "@type": "Offer", name: "Tumbler, " + name, price, priceCurrency: "USD", availability: "https://schema.org/" + stock, url: web + "/products/tumbler-" + run,
    seller: { "@type": "Organization", name: "Kiln " + short, url: web + "/stalls/kiln-" + run } });
  expect(productData(product.html)).toMatchObject({ "@type": "Product", name: "Tumbler", image: [cloud + "v1312461204/sample.webp"], offers: [offer("Blue", "30.00", "InStock"), offer("Red", "26.50", "OutOfStock")],
    aggregateRating: { ratingValue: 4, reviewCount: 1 } });

  // A seller can't end the script early with a title of their own.
  const { slug } = await db.product.findFirstOrThrow({ where: { title: trick, store: { slug: "kiln-" + run } } });
  const odd = productData((await preview(request, "/products/" + slug)).html);
  expect(odd).toMatchObject({ name: trick, offers: { price: "28.00", availability: "https://schema.org/OutOfStock" } });
  expect(odd).not.toHaveProperty("aggregateRating");
  await page.goto("/products/" + slug);
  await expect(page.getByRole("heading", { level: 1, name: trick })).toBeVisible();
  expect(await page.evaluate(() => "wasTricked" in window)).toBe(false);
});

test("categories, stalls and the home page have their own previews, and filters lead back to the full list", async ({ request }) => {
  const cups = "/products?categorySlug=cups-" + run;
  const usual = web + "/images/share.jpg";
  expect(await preview(request, cups)).toMatchObject({ title: `Cups ${short} | Velabro`, description: "For tea and coffee.", address: web + cups, robots: undefined, photo: expect.stringContaining("sample.webp") });
  expect(await preview(request, cups + "&page=2")).toMatchObject({ title: `Cups ${short}, page 2 | Velabro`, address: web + cups + "&page=2", robots: undefined });
  expect(await preview(request, cups + "&inStock=true&colour=Blue&sort=price_asc")).toMatchObject({ address: web + cups, robots: undefined });
  expect(await preview(request, "/products")).toMatchObject({ title: "Everything | Velabro", address: web + "/products", robots: undefined });
  expect((await preview(request, "/products?q=tumbler")).robots).toBe("noindex");
  expect((await preview(request, "/products?categorySlug=empty-" + run)).robots).toBe("noindex");
  expect(await preview(request, "/stalls/kiln-" + run + "?q=cup")).toMatchObject({ title: `Kiln ${short} | Velabro`, description: "Thrown by hand. Fired twice.", address: web + "/stalls/kiln-" + run, photo: cloud + "c_limit,w_1200,h_1200,f_jpg,q_auto/v1/kiln.webp" });
  expect((await preview(request, "/stalls/plain-" + run)).photo).toBe(photo);
  expect(await preview(request, "/")).toMatchObject({ title: "Velabro | Everything here has a maker", address: web, photo: usual, robots: undefined });
  expect(await preview(request, "/stalls")).toMatchObject({ title: "Stalls | Velabro", address: web + "/stalls", photo: usual });
  expect((await request.get(usual)).headers()["content-type"]).toBe("image/jpeg");
  expect((await preview(request, "/products/shut-cup-" + run)).status).toBe(404);
});

test("the sitemap lists what shoppers can open, and private pages ask not to be listed", async ({ request }) => {
  const response = await request.get(web + "/sitemap.xml");
  expect(response.headers()["content-type"]).toContain("application/xml");
  const xml = await response.text();
  const found = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, address]) => address).filter((address) => address.includes(run)).map((address) => address.slice(web.length).replace("-" + run, ""));
  expect(found).toHaveLength(17);
  expect(found).toEqual(expect.arrayContaining(["/products?categorySlug=cups", "/stalls/kiln", "/stalls/plain", "/products/tumbler", "/products/plain-cup"]));
  expect(found.join()).not.toMatch(/shut|draft|empty/);
  expect(xml).toMatch(new RegExp(`/products/tumbler-${run}</loc>\\s*<lastmod>\\d{4}-\\d\\d-\\d\\dT`));
  for (const path of ["/", "/products", "/stalls", "/about", "/returns", "/terms", "/privacy"]) expect(xml).toContain(`<loc>${web + path}</loc>`);

  const robots = await (await request.get(web + "/robots.txt")).text();
  expect(robots).toContain("Sitemap: " + web + "/sitemap.xml");
  expect(robots).toContain("Disallow: /*?*colour=");
  expect(robots).not.toMatch(/Disallow: \/(\s|$|dashboard|products)/);

  for (const path of ["/cart", "/checkout", "/checkout/success", "/saved", "/dashboard", "/dashboard/orders", "/dashboard/admin", "/password-reset", "/verify-email", "/account-closed"]) expect([path, (await preview(request, path)).robots]).toEqual([path, "noindex"]);
});
