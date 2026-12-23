import { NotFoundException } from "@nestjs/common";
import type { HomeContent } from "./home-content";
import { HomePageService } from "./home-page.service";

const [mug, vase, soldOut, hidden] = ["cproductmug", "cproductvase", "cproductgone", "cproducthidden"];
const photo = { id: "cphoto0001", url: "https://photos.example/1.jpg", width: 1500, height: 1000, publicId: "home/1", createdAt: new Date() };

const chosen: HomeContent = {
  scene: { photoId: photo.id, photoAlt: "A workbench", title: "Made here", text: "", tags: [{ productId: soldOut, x: 1, y: 2 }, { productId: mug, x: 40, y: 60 }] },
  storeIds: ["cstore0001"],
  collections: [
    { slug: "gifts", photoId: null, photoAlt: "", title: "Gifts", text: "Small things", productIds: [vase, hidden, mug] },
    { slug: "empty", photoId: null, photoAlt: "", title: "Empty", text: "", productIds: [hidden] }
  ]
};

function setUp(page: { draft?: unknown; published?: unknown; revision?: number }) {
  const row = { id: "home", draft: null, published: null, publishedAt: null, revision: 3, updatedAt: new Date(), ...page };
  const onSale = [{ id: mug, stockQuantity: 2 }, { id: vase, stockQuantity: 1 }, { id: soldOut, stockQuantity: 0 }];
  const products = {
    getManyById: jest.fn(async (ids: string[]) => ids.flatMap((id) => onSale.find((product) => product.id === id) ?? [])),
    getStalls: jest.fn(async (ids: string[]) => ids.map((id) => ({ id })))
  };
  const prisma = {
    homePage: {
      findUnique: jest.fn(async ({ select }: { select: object }) => Object.fromEntries(Object.keys(select).map((key) => [key, row[key as keyof typeof row]])))
    },
    sitePhoto: { findMany: jest.fn().mockResolvedValue([photo]) }
  };

  return { prisma, shop: new HomePageService(prisma as never, products as never) };
}

describe("the home page shoppers see", () => {
  it("keeps the usual page until something is published, and never reads a draft", async () => {
    const { prisma, shop } = setUp({ draft: chosen });

    expect(await shop.getPublished()).toBeNull();
    await expect(shop.getCollection("gifts")).rejects.toBeInstanceOf(NotFoundException);
    for (const [{ select }] of prisma.homePage.findUnique.mock.calls) {
      expect(select).toEqual({ published: true });
    }
  });

  it("leaves out what can't be bought any more", async () => {
    const home = await setUp({ published: chosen }).shop.getPublished();

    expect(home?.scene).toMatchObject({ title: "Made here", photo: { url: photo.url, width: 1500, height: 1000, alt: "A workbench" }, tags: [{ product: { id: mug }, x: 40, y: 60 }] });
    expect(home?.collections).toEqual([expect.objectContaining({ slug: "gifts", total: 2, products: [expect.objectContaining({ id: vase }), expect.objectContaining({ id: mug })] })]);
    expect(home?.stalls).toEqual([{ id: "cstore0001" }]);
  });

  it("opens a published collection", async () => {
    const { shop } = setUp({ published: chosen });

    expect(await shop.getCollection("gifts")).toMatchObject({ title: "Gifts", text: "Small things", photo: null, products: [{ id: vase }, { id: mug }] });
    await expect(shop.getCollection("nothing")).rejects.toBeInstanceOf(NotFoundException);
  });
});
