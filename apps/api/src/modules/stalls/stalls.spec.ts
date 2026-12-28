import { NotFoundException } from "@nestjs/common";
import { ProductStatus, ReviewStatus, SellerStatus } from "@prisma/client";
import { StallsService } from "./stalls.service";

const openedAt = new Date("2026-03-01T00:00:00.000Z");
const store = {
  id: "cstore0001",
  name: "Fern & Clay",
  slug: "fern-clay",
  description: "Tableware fired in small runs.",
  bannerUrl: "https://photos.example/stall.jpg",
  deliveryNote: "We fire on Tuesdays.",
  returnsNote: null,
  dispatchDays: 2,
  deliveryRates: [{ place: "ET", priceCents: 300, freeFromCents: 5000, minDays: 1, maxDays: 3 }],
  pausedAt: null,
  reopensOn: null,
  openedAt,
  sellerProfile: { bio: "Two potters sharing one studio." }
};

function setUp(found: object | null = store) {
  const prisma = {
    store: { count: jest.fn(), findFirst: jest.fn().mockResolvedValue(found), findMany: jest.fn() },
    review: {
      aggregate: jest.fn().mockResolvedValue({ _avg: { rating: 4.6666 }, _count: { rating: 3 } }),
      findMany: jest.fn().mockResolvedValue([])
    },
    category: { findMany: jest.fn().mockResolvedValue([{ name: "Tableware", slug: "tableware" }]) },
    $transaction: jest.fn().mockResolvedValue([13, [{ id: "cstore0002" }, { id: "cstore0001" }]])
  };
  const products = { getStalls: jest.fn(async (ids: string[]) => ids.map((id) => ({ id }))) };

  return { prisma, products, stalls: new StallsService(prisma as never, products as never) };
}

function review(id: number, product: object = {}) {
  return {
    id: `creview${id}`,
    rating: 5,
    comment: "Lovely glaze.",
    fit: null,
    usualSize: null,
    images: [],
    photos: [],
    reply: null,
    repliedAt: null,
    orderItem: null,
    createdAt: openedAt,
    buyer: { fullName: "Hana Buyer" },
    product: { title: "Tumbler", slug: "tumbler", status: ProductStatus.APPROVED, category: { isActive: true }, ...product }
  };
}

describe("a stall's own page", () => {
  it("shows the seller's words, photo, rating and categories, and nothing private", async () => {
    const { prisma, stalls } = setUp();

    expect(await stalls.getOne("fern-clay")).toEqual({
      id: store.id,
      name: "Fern & Clay",
      slug: "fern-clay",
      description: store.description,
      story: "Two potters sharing one studio.",
      photoUrl: store.bannerUrl,
      deliveryNote: "We fire on Tuesdays.",
      returnsNote: null,
      dispatchDays: 2,
      delivery: null,
      openedAt,
      pause: null,
      averageRating: 4.67,
      reviewCount: 3,
      categories: [{ name: "Tableware", slug: "tableware" }]
    });
    expect(prisma.store.findFirst.mock.calls[0][0].select.sellerProfile).toEqual({ select: { bio: true } });
  });

  it("says what delivery costs in the shopper's country", async () => {
    const { stalls } = setUp();

    expect((await stalls.getOne("fern-clay", "ET")).delivery).toMatchObject({ delivers: true, priceCents: 300, freeFromCents: 5000 });
    expect((await stalls.getOne("fern-clay", "FR")).delivery).toMatchObject({ delivers: false });
  });

  it("doesn't tell the same story twice", async () => {
    expect((await setUp({ ...store, sellerProfile: { bio: ` ${store.description}` } }).stalls.getOne("fern-clay")).story).toBeNull();
    expect((await setUp({ ...store, sellerProfile: { bio: null } }).stalls.getOne("fern-clay")).story).toBeNull();
  });

  it("only opens while the stall and its seller are approved", async () => {
    const { prisma, stalls } = setUp(null);

    await expect(stalls.getOne("closed")).rejects.toBeInstanceOf(NotFoundException);
    await expect(stalls.getReviews("closed")).rejects.toBeInstanceOf(NotFoundException);
    for (const [{ where }] of prisma.store.findFirst.mock.calls) {
      expect(where).toEqual({ slug: "closed", openedAt: { not: null }, status: SellerStatus.APPROVED, sellerProfile: { status: SellerStatus.APPROVED } });
    }
    expect(prisma.review.findMany).not.toHaveBeenCalled();
  });

  it("counts every approved review, also when the product is gone", async () => {
    const { prisma, stalls } = setUp();
    prisma.review.findMany.mockResolvedValue([review(1), review(2, { status: ProductStatus.ARCHIVED }), review(3, { category: { isActive: false } })]);

    const { hasMore, items } = await stalls.getReviews("fern-clay");

    expect(items[0].name).toBe("Hana B.");
    expect(items.map(({ product }) => product)).toEqual([{ title: "Tumbler", slug: "tumbler" }, null, null]);
    expect(hasMore).toBe(false);
    await stalls.getOne("fern-clay");
    const where = { status: ReviewStatus.APPROVED, product: { storeId: store.id } };
    expect(prisma.review.findMany.mock.calls[0][0].where).toEqual(where);
    expect(prisma.review.aggregate.mock.calls[0][0].where).toEqual(where);
  });

  it("hands out reviews six at a time", async () => {
    const { prisma, stalls } = setUp();
    prisma.review.findMany.mockResolvedValue([1, 2, 3, 4, 5, 6, 7].map((id) => review(id)));

    const page = await stalls.getReviews("fern-clay", 3);

    expect(prisma.review.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 12, take: 7 }));
    expect(page.items).toHaveLength(6);
    expect(page.hasMore).toBe(true);
  });
});

describe("the list of stalls", () => {
  it("keeps the order, a page at a time, and never fills up with other stalls", async () => {
    const { prisma, products, stalls } = setUp();

    expect(await stalls.getAll(2)).toEqual({ items: [{ id: "cstore0002" }, { id: "cstore0001" }], meta: { page: 2, total: 13, totalPages: 2 } });
    expect(prisma.store.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 12, take: 12 }));
    expect(products.getStalls).toHaveBeenCalledWith(["cstore0002", "cstore0001"], 0);
  });
});
