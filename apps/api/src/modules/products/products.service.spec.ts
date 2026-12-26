import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ProductStatus, SellerStatus } from "@prisma/client";
import { ProductsService } from "./products.service";

describe("ProductsService", () => {
  it("lists approved public products with filters, pagination, sorting, and formatted output", async () => {
    const product = buildProduct();
    const prisma = {
      category: { findMany: jest.fn().mockResolvedValue([{ id: "footwear_id", parentId: null, slug: "footwear" }]) },
      product: {
        count: jest.fn(),
        findMany: jest.fn()
      },
      $transaction: jest.fn().mockResolvedValue([1, [product]])
    };
    const service = new ProductsService(prisma as never);

    const result = await service.getAll({
      q: " Shoes ",
      categorySlug: "footwear",
      storeSlug: "seller-store",
      minPriceCents: 1000,
      maxPriceCents: 5000,
      inStock: true,
      sort: "newest",
      page: 2,
      limit: 6
    });

    expect(prisma.product.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        status: ProductStatus.APPROVED,
        // During a sale, its price is the one that counts.
        AND: {
          OR: [
            { sales: { some: expect.objectContaining({ priceCents: { gte: 1000, lte: 5000 } }) } },
            { sales: { none: expect.anything() }, priceCents: { gte: 1000, lte: 5000 } }
          ]
        },
        stockQuantity: { gt: 0 },
        category: { isActive: true, id: { in: ["footwear_id"] } },
        store: expect.objectContaining({
          status: SellerStatus.APPROVED,
          slug: "seller-store",
          sellerProfile: { status: SellerStatus.APPROVED }
        }),
        OR: expect.arrayContaining([
          { title: { contains: "Shoes", mode: "insensitive" } },
          { tags: { has: "shoes" } }
        ])
      })
    });
    expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ createdAt: "desc" }],
      skip: 6,
      take: 6
    }));
    expect(result).toMatchObject({
      items: [{
        id: "product_1",
        averageRating: 4.5,
        hasSeveralPrices: false,
        image: { id: "image_1", url: "https://example.com/product.jpg" },
        counts: { variants: 2, reviews: 3 }
      }],
      meta: {
        page: 2,
        limit: 6,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: true,
        sort: "newest"
      }
    });
  });

  describe("filtering by category", () => {
    const fashion = { id: "fashion_id", parentId: null, slug: "fashion" };
    const shoes = { id: "shoes_id", parentId: "fashion_id", slug: "shoes" };
    const sneakers = { id: "sneakers_id", parentId: "shoes_id", slug: "sneakers" };
    const home = { id: "home_id", parentId: null, slug: "home" };

    async function filterFor(query: { categoryId?: string; categorySlug?: string }, categories: object[]) {
      const prisma = {
        category: { findMany: jest.fn().mockResolvedValue(categories) },
        product: { count: jest.fn(), findMany: jest.fn() },
        $transaction: jest.fn().mockResolvedValue([0, []])
      };

      await new ProductsService(prisma as never).getAll({ ...query, sort: "newest", page: 1, limit: 12 });

      const { category } = prisma.product.findMany.mock.calls[0][0].where;
      expect(prisma.product.count.mock.calls[0][0].where.category).toEqual(category);

      return { category, lookUps: prisma.category.findMany.mock.calls };
    }

    it("includes every active category beneath the chosen one, with a single look-up", async () => {
      const bySlug = await filterFor({ categorySlug: "fashion" }, [sneakers, home, shoes, fashion]);
      const byId = await filterFor({ categoryId: "shoes_id" }, [sneakers, home, shoes, fashion]);

      expect(bySlug.category).toEqual({ isActive: true, id: { in: ["fashion_id", "shoes_id", "sneakers_id"] } });
      expect(byId.category).toEqual({ isActive: true, id: { in: ["shoes_id", "sneakers_id"] } });
      expect(bySlug.lookUps).toEqual([[expect.objectContaining({ where: { isActive: true } })]]);
    });

    it("stops when categories point at each other", async () => {
      const { category } = await filterFor({ categorySlug: "fashion" }, [{ ...fashion, parentId: "sneakers_id" }, shoes, sneakers]);

      expect(category.id).toEqual({ in: ["fashion_id", "shoes_id", "sneakers_id"] });
    });

    it("finds nothing when the category is unknown, inactive or doesn't match both filters", async () => {
      expect((await filterFor({ categorySlug: "missing" }, [fashion, shoes])).category.id).toEqual({ in: [] });
      expect((await filterFor({ categoryId: "home_id", categorySlug: "fashion" }, [fashion, home])).category.id).toEqual({ in: [] });
    });

    it("skips the look-up when no category is chosen", async () => {
      const { category, lookUps } = await filterFor({}, [fashion]);

      expect(category).toEqual({ isActive: true });
      expect(lookUps).toHaveLength(0);
    });
  });

  describe("searching", () => {
    const light = (id: string, title: string, tags: string[] = []) => ({ id, title, tags, category: { name: "Home" }, store: { name: "Fern & Clay" } });

    function setUp(totals: number[], known: object[]) {
      const pages = totals.map((total) => [total, total ? [buildProduct()] : []]);
      const prisma = {
        product: { count: jest.fn(), findMany: jest.fn().mockResolvedValue(known) },
        $transaction: jest.fn().mockImplementation(async () => pages.shift())
      };

      return { prisma, service: new ProductsService(prisma as never) };
    }

    const search = (service: ProductsService, q: string) => service.getAll({ q, sort: "newest", page: 1, limit: 12 });

    it("needs every word, wherever each of them is", async () => {
      const { prisma, service } = setUp([1], []);
      const result = await search(service, "Clay mugs");
      const everyWord = prisma.product.count.mock.calls[0][0].where.OR.at(-1).AND;

      expect(everyWord).toHaveLength(2);
      expect(everyWord[0].OR).toContainEqual({ store: { name: { contains: "clay", mode: "insensitive" } } });
      expect(everyWord[1].OR).toEqual(expect.arrayContaining([
        { title: { contains: "mug", mode: "insensitive" } },
        { tags: { hasSome: ["mug", "mugs", "muges"] } }
      ]));
      expect(result.meta.correctedSearch).toBeNull();
    });

    it("looks again with the right spelling only when nothing was found", async () => {
      const { prisma, service } = setUp([0, 1], [light("1", "Hand-thrown Tumbler")]);
      const result = await search(service, "tumblr");

      expect(prisma.product.count).toHaveBeenCalledTimes(2);
      expect(prisma.product.count.mock.calls[1][0].where.OR[0]).toEqual({ title: { contains: "tumbler", mode: "insensitive" } });
      expect(result.meta).toMatchObject({ total: 1, correctedSearch: "tumbler" });
    });

    it("keeps the shopper's own words when the right spelling finds nothing either", async () => {
      const { prisma, service } = setUp([0, 0], [light("1", "Hand-thrown Tumbler")]);

      expect((await search(service, "tumblr")).meta).toMatchObject({ total: 0, correctedSearch: null });
      expect((await search(setUp([0], [light("1", "Tumbler")]).service, "bicycle")).meta.correctedSearch).toBeNull();
      expect(prisma.product.count).toHaveBeenCalledTimes(2);
    });

    it("looks for signs as they are written", async () => {
      const { prisma, service } = setUp([1], []);

      await search(service, "50%_\\");
      expect(prisma.product.count.mock.calls[0][0].where.OR[0]).toEqual({ title: { contains: "50\\%\\_\\\\", mode: "insensitive" } });
    });

    it("reads the shop's words only from products on sale", async () => {
      const { prisma, service } = setUp([0], []);

      await search(service, "tumblr");
      expect(prisma.product.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
        where: expect.objectContaining({ status: ProductStatus.APPROVED, category: { isActive: true } }),
        take: 5000
      }));
    });

    it("lists the best matches first and pages through them", async () => {
      const matches = [light("tagged", "Bowl", ["vase"]), light("mentioned", "Shelf"), light("newer", "Blue Vase"), light("older", "Vase")];
      const findMany = jest.fn().mockImplementation(async ({ where, take }) =>
        take ? matches : [...where.id.in].sort().map((id: string) => ({ ...buildProduct(), id })));
      const service = new ProductsService({ product: { findMany } } as never);
      const page = (number: number) => service.getAll({ q: "vases", sort: "relevance", page: number, limit: 2 });
      const [first, second] = [await page(1), await page(2)];

      expect(first.items.map(({ id }) => id)).toEqual(["newer", "older"]);
      expect(second.items.map(({ id }) => id)).toEqual(["tagged", "mentioned"]);
      expect(second.meta).toMatchObject({ total: 4, totalPages: 2, hasNextPage: false, sort: "relevance" });
    });
  });

  it("filters by options as sellers spell them, and needs one option to be all of it", async () => {
    const prisma = {
      product: { count: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([{ spelling: "Blue" }, { spelling: "BLUE" }, { spelling: "m" }]),
      $transaction: jest.fn().mockResolvedValue([0, []])
    };
    const service = new ProductsService(prisma as never);
    const whereFor = async (query: object) => {
      await service.getAll({ sort: "newest", page: 1, limit: 12, ...query });
      return prisma.product.count.mock.lastCall[0].where;
    };

    const where = await whereFor({ colours: ["blue"], sizes: ["M"], stalls: ["ada", "bea"], inStock: true });
    expect(where.variants).toEqual({
      some: { AND: [{ optionValues: { hasSome: ["Blue", "BLUE"] } }, { optionValues: { hasSome: ["m"] } }], stockQuantity: { gt: 0 } }
    });
    expect(where.store.AND).toEqual({ slug: { in: ["ada", "bea"] } });

    // A colour nobody sells finds nothing, instead of everything.
    expect((await whereFor({ colours: ["Purple"] })).variants).toEqual({ some: { AND: [{ optionValues: { hasSome: [] } }] } });
    expect(await whereFor({})).not.toHaveProperty("variants");
  });

  it("shows the photo of the colour that was chosen", async () => {
    const image = (id: string) => ({ id, url: id + ".jpg", altText: null, sortOrder: 0 });
    const prisma = {
      product: { count: jest.fn(), findMany: jest.fn() },
      productVariant: {
        findMany: jest.fn().mockResolvedValue([
          { productId: "product_1", stockQuantity: 0, image: image("sold_out") },
          { productId: "product_1", stockQuantity: 2, image: image("later") },
          { productId: "product_1", stockQuantity: 2, image: image("first") },
          { productId: "product_1", stockQuantity: 0, image: image("also_sold_out") }
        ])
      },
      $queryRaw: jest.fn().mockResolvedValue([{ spelling: "Blue" }]),
      $transaction: jest.fn().mockResolvedValue([2, [buildProduct(), { ...buildProduct(), id: "product_2" }]])
    };
    const service = new ProductsService(prisma as never);
    const photosFor = async (query: object) =>
      (await service.getAll({ sort: "newest", page: 1, limit: 12, ...query })).items.map(({ image: shown }) => shown?.id);

    expect(await photosFor({ colours: ["blue"] })).toEqual(["first", "image_1"]);
    expect(prisma.productVariant.findMany.mock.calls[0][0].where).toEqual({
      productId: { in: ["product_1", "product_2"] }, optionValues: { hasSome: ["Blue"] }, imageId: { not: null }
    });
    expect(await photosFor({ sizes: ["M"] })).toEqual(["image_1", "image_1"]);
    expect(prisma.productVariant.findMany).toHaveBeenCalledTimes(1);
  });

  describe("suggesting", () => {
    function setUp(titles: string[]) {
      const matches = (where: { AND?: { AND: { OR: { title?: { contains: string } }[] }[] }[] }) =>
        titles.filter((title) => (where.AND?.[0].AND ?? []).every(({ OR }) => title.toLowerCase().includes(OR[0].title?.contains ?? "")));
      const prisma = {
        product: {
          findMany: jest.fn().mockImplementation(async ({ where }) =>
            matches(where).map((title) => ({ ...buildProduct(), id: title, title, category: { name: "Home" }, store: { name: "Stall" } })))
        },
        store: { findMany: jest.fn().mockResolvedValue([]) },
        category: { findMany: jest.fn().mockResolvedValue([]) }
      };

      return { prisma, service: new ProductsService(prisma as never) };
    }

    it("offers products, stalls and categories that are on sale, without reading descriptions", async () => {
      const { prisma, service } = setUp(["Hand-thrown Tumbler", "Ink Glaze Vase"]);
      prisma.store.findMany.mockResolvedValue([{ name: "Tumble & Co", slug: "tumble-co" }]);
      const result = await service.suggest(" Tumb");
      const [{ where }] = prisma.product.findMany.mock.calls[0];

      expect(result).toMatchObject({ correctedSearch: null, products: [{ title: "Hand-thrown Tumbler" }], stalls: [{ slug: "tumble-co" }], categories: [] });
      expect(where).toMatchObject({ status: ProductStatus.APPROVED });
      expect(JSON.stringify(where)).not.toContain("description");
      expect(prisma.store.findMany.mock.calls[0][0].where).toMatchObject({
        AND: [{ name: { contains: "tumb", mode: "insensitive" } }],
        products: { some: { status: ProductStatus.APPROVED, store: { status: SellerStatus.APPROVED } } }
      });
      expect(prisma.category.findMany.mock.calls[0][0].where).toEqual({
        AND: [{ name: { contains: "tumb", mode: "insensitive" } }],
        isActive: true
      });
    });

    it("corrects a word before it is finished", async () => {
      expect(await setUp(["Marigold Notebook"]).service.suggest("notbo")).toMatchObject({
        correctedSearch: "notebook",
        products: [{ title: "Marigold Notebook" }]
      });
    });

    it("asks the database for nothing until there are two letters", async () => {
      const { prisma, service } = setUp([]);

      expect(await service.suggest("t")).toEqual({ products: [], stalls: [], categories: [], correctedSearch: null });
      expect(prisma.store.findMany).not.toHaveBeenCalled();
      expect(prisma.product.findMany).not.toHaveBeenCalled();
    });
  });

  it("rejects an invalid price range", async () => {
    const service = new ProductsService({} as never);

    await expect(service.getAll({
      minPriceCents: 5000,
      maxPriceCents: 1000,
      sort: "newest",
      page: 1,
      limit: 12
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("loads a public product detail by slug", async () => {
    const deliveryRates = [{ place: "africa", priceCents: 600, freeFromCents: 2500, minDays: 1, maxDays: 3 }];
    const product = { ...buildProduct(), store: { ...buildProduct().store, dispatchDays: 1, deliveryRates }, optionNames: ["Size"], variants: [
      { id: "variant_1", optionValues: ["42"], priceDeltaCents: 0, stockQuantity: 2 },
      { id: "variant_2", optionValues: ["43"], priceDeltaCents: 300, stockQuantity: 3 }
    ] };
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(product)
      }
    };
    const service = new ProductsService(prisma as never);

    const result = await service.getOneBySlug("test-shoes");

    expect(prisma.product.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ slug: "test-shoes", status: ProductStatus.APPROVED })
    }));
    expect(result).toMatchObject({
      id: "product_1",
      images: [{ id: "image_1", url: "https://example.com/product.jpg" }],
      hasSeveralPrices: true,
      optionNames: ["Size"],
      variants: [{ id: "variant_1", optionValues: ["42"], priceCents: 2500 }, { id: "variant_2", priceCents: 2800 }],
      delivery: null
    });
    // The product alone reaches the amount from which delivery is free.
    expect((await service.getOneBySlug("test-shoes", "ET")).delivery).toMatchObject({ delivers: true, priceCents: 0, freeFromCents: 2500 });
    expect((await service.getOneBySlug("test-shoes", "FR")).delivery).toMatchObject({ delivers: false });
    expect(result.store).not.toHaveProperty("deliveryRates");
  });

  it("throws when a product slug is not publicly visible", async () => {
    const service = new ProductsService({ product: { findFirst: jest.fn().mockResolvedValue(null) } } as never);

    await expect(service.getOneBySlug("missing-product")).rejects.toBeInstanceOf(NotFoundException);
  });
});

function buildProduct() {
  return {
    id: "product_1",
    title: "Test Shoes",
    slug: "test-shoes",
    description: "Comfortable shoes",
    priceCents: 2500,
    sales: [],
    currency: "USD",
    stockQuantity: 5,
    tags: ["shoes"],
    averageRating: 4.5,
    reviewCount: 3,
    createdAt: new Date("2026-07-01T10:00:00.000Z"),
    updatedAt: new Date("2026-07-01T10:00:00.000Z"),
    category: { id: "category_1", name: "Footwear", slug: "footwear" },
    store: { id: "store_1", name: "Seller Store", slug: "seller-store", logoUrl: null },
    images: [{ id: "image_1", url: "https://example.com/product.jpg", altText: null, sortOrder: 0 }],
    variants: [],
    _count: { variants: 2, reviews: 3 }
  };
}
