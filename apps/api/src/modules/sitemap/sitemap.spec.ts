import { ProductStatus } from "@prisma/client";
import { SitemapService } from "./sitemap.service";

const updatedAt = new Date("2026-12-23T10:00:00Z");
const category = (id: string, parentId: string | null, products: number) => ({ id, parentId, slug: id, _count: { products } });

function setUp(categories: object[] = [], home: object | null = null) {
  const prisma = {
    product: { findMany: jest.fn().mockResolvedValue([{ slug: "tumbler", updatedAt }]) },
    store: { findMany: jest.fn().mockResolvedValue([{ slug: "fern-clay", updatedAt }]) },
    category: { findMany: jest.fn().mockResolvedValue(categories) }
  };

  return { prisma, sitemap: new SitemapService(prisma as never, { getPublished: async () => home } as never) };
}

describe("the list of pages for search engines", () => {
  it("only asks for what shoppers can open, and never more than a sitemap can hold", async () => {
    const { prisma, sitemap } = setUp();

    expect(await sitemap.getAll()).toMatchObject({ products: [{ slug: "tumbler", updatedAt }], stalls: [{ slug: "fern-clay", updatedAt }] });
    const [[products], [stalls]] = [prisma.product.findMany.mock.calls[0], prisma.store.findMany.mock.calls[0]];
    expect(products.where).toMatchObject({ status: ProductStatus.APPROVED, category: { isActive: true } });
    expect(stalls.where.products.some).toEqual(products.where);
    expect(products.select).toEqual({ slug: true, updatedAt: true });
    // The rest is for categories, collections and the pages that are always there.
    expect(products.take + stalls.take).toBeLessThan(49_000);
  });

  it("leaves out empty categories, but keeps one whose smaller categories have something", async () => {
    const { sitemap } = setUp([category("home", null, 0), category("tableware", "home", 2), category("cups", "tableware", 1), category("toys", null, 0)]);

    expect((await sitemap.getAll()).categories.map(({ slug }) => slug).sort()).toEqual(["cups", "home", "tableware"]);
  });

  it("ends when categories point at each other by mistake", async () => {
    const { sitemap } = setUp([category("a", "b", 1), category("b", "a", 0)]);

    expect((await sitemap.getAll()).categories).toHaveLength(2);
  });

  it("has the collections on the home page, once there are any", async () => {
    expect((await setUp().sitemap.getAll()).collections).toEqual([]);
    expect((await setUp([], { collections: [{ slug: "gifts", title: "Gifts" }] }).sitemap.getAll()).collections).toEqual([{ slug: "gifts" }]);
  });
});
