import { BadRequestException, ConflictException, NotFoundException, ValidationPipe } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Prisma, Role } from "@prisma/client";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AdminHomePageController } from "./admin-home-page.controller";
import { AdminHomePageService } from "./admin-home-page.service";
import { SaveHomeDraftDto } from "./dto/home-content.dto";
import { HomeContent, toHomeContent, usualHome } from "./home-content";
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
    getStalls: jest.fn(async (ids: string[]) => ids.map((id) => ({ id }))),
    listStalls: jest.fn().mockResolvedValue([])
  };
  const prisma = {
    homePage: {
      findUnique: jest.fn(async ({ select }: { select: object }) => Object.fromEntries(Object.keys(select).map((key) => [key, row[key as keyof typeof row]]))),
      findUniqueOrThrow: jest.fn(async () => row),
      updateMany: jest.fn(async ({ where }: { where: { revision: number } }) => ({ count: where.revision === row.revision ? 1 : 0 }))
    },
    sitePhoto: { findMany: jest.fn().mockResolvedValue([photo]), count: jest.fn(async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.length), create: jest.fn().mockResolvedValue(photo) },
    product: { findMany: jest.fn().mockResolvedValue([{ id: mug, title: "Mug", images: [{ url: photo.url }] }, { id: hidden, title: "Hidden", images: [] }]) },
    $transaction: jest.fn((work: (tx: unknown) => unknown): unknown => work(prisma))
  };
  const cloudinary = { uploadImage: jest.fn() };
  const auditLogs = { create: jest.fn() };
  const shop = new HomePageService(prisma as never, products as never);

  return { admin: new AdminHomePageService(prisma as never, shop, products as never, cloudinary as never, auditLogs as never), auditLogs, cloudinary, prisma, shop };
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

describe("changing the home page", () => {
  it("is only for admins", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminHomePageController)).toEqual([JwtAuthGuard, RolesGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, AdminHomePageController)).toEqual([Role.ADMIN]);
  });

  it("saves a draft without touching what shoppers see", async () => {
    const { admin, prisma } = setUp({ published: chosen });

    await admin.saveDraft(usualHome, 3);
    expect(prisma.homePage.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.homePage.updateMany).toHaveBeenCalledWith({ where: { id: "home", revision: 3 }, data: { draft: usualHome, revision: { increment: 1 } } });
  });

  it("publishes the draft and remembers what it replaced", async () => {
    const { admin, auditLogs, prisma } = setUp({ draft: chosen, published: usualHome });

    await admin.publish(3, "admin");
    expect(prisma.homePage.updateMany.mock.calls[0][0]).toMatchObject({ data: { published: chosen, draft: Prisma.DbNull, publishedAt: expect.any(Date) } });
    expect(auditLogs.create).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: "admin", action: "HOME_PAGE_PUBLISHED", metadata: { before: usualHome, after: chosen } }), prisma);
    await expect(setUp({}).admin.publish(3, "admin")).rejects.toBeInstanceOf(ConflictException);
  });

  it("refuses to overwrite someone else's changes", async () => {
    const { admin, auditLogs } = setUp({ draft: chosen });

    for (const change of [() => admin.saveDraft(usualHome, 2), () => admin.publish(2, "admin"), () => admin.discardDraft(2)]) {
      await expect(change()).rejects.toBeInstanceOf(ConflictException);
    }
    expect(auditLogs.create).not.toHaveBeenCalled();
  });

  it("refuses a photo that isn't there, or that has no size", async () => {
    const { admin, cloudinary, prisma } = setUp({});
    prisma.sitePhoto.count.mockResolvedValue(0);
    cloudinary.uploadImage.mockResolvedValue({ publicId: "home/2", url: "https://photos.example/2.jpg" });

    await expect(admin.saveDraft(chosen, 3)).rejects.toBeInstanceOf(BadRequestException);
    await expect(admin.addPhoto("data:image/png;base64,AAAA", "admin")).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.homePage.updateMany).not.toHaveBeenCalled();
    expect(prisma.sitePhoto.create).not.toHaveBeenCalled();
  });

  it("previews a collection that shoppers can't open yet", async () => {
    const { admin, shop } = setUp({ draft: chosen });

    expect(await admin.getCollectionPreview("gifts")).toMatchObject({ title: "Gifts" });
    await expect(shop.getCollection("gifts")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("tells the editor which products have gone off sale", async () => {
    const editor = await setUp({ draft: chosen, published: usualHome }).admin.getEditor();

    expect(editor).toMatchObject({ content: chosen, hasDraft: true, revision: 3, products: [{ id: mug, imageUrl: photo.url, isOnSale: true }, { id: hidden, imageUrl: null, isOnSale: false }] });
    expect(await setUp({}).admin.getEditor()).toMatchObject({ content: usualHome, hasDraft: false });
  });
});

describe("what an admin may send", () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const check = (content: unknown) => pipe.transform({ revision: 0, content }, { type: "body", metatype: SaveHomeDraftDto });
  const { collections: [gifts], scene } = chosen;

  it("accepts the usual page and a full one", async () => {
    await expect(check(usualHome)).resolves.toBeDefined();
    await expect(check({ ...chosen, collections: [{ ...gifts, slug: undefined }] })).resolves.toBeDefined();
  });

  it.each([
    ["nothing", undefined],
    ["no scene", { storeIds: [], collections: [] }],
    ["a photo without a description", { ...chosen, scene: { ...scene, photoAlt: "" } }],
    ["a tag outside the photo", { ...chosen, scene: { ...scene, tags: [{ productId: mug, x: 101, y: 0 }] } }],
    ["the same product tagged twice", { ...chosen, scene: { ...scene, tags: [scene.tags[0], scene.tags[0]] } }],
    ["four stalls", { ...chosen, storeIds: ["cstore0001", "cstore0002", "cstore0003", "cstore0004"] }],
    ["an empty collection", { ...chosen, collections: [{ ...gifts, productIds: [] }] }],
    ["an address with a path in it", { ...chosen, collections: [{ ...gifts, slug: "../admin" }] }],
    ["a web address instead of a photo", { ...chosen, scene: { ...scene, photoId: "https://elsewhere.example/a.jpg" } }]
  ])("refuses %s", async (_, content) => {
    await expect(check(content)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("gives every collection its own address, and never changes one", () => {
    const slugs = (...collections: { slug?: string; title: string }[]) =>
      toHomeContent({ ...usualHome, collections: collections.map((collection) => ({ ...gifts, slug: undefined, ...collection })) }).collections.map(({ slug }) => slug);

    expect(slugs({ title: "Mother’s Day" }, { title: "Mother's day!" }, { title: "ስጦታዎች" })).toEqual(["mothers-day", "mothers-day-2", "collection"]);
    expect(slugs({ title: "Gifts" }, { slug: "gifts", title: "Something new" }, { slug: "gifts", title: "Copy" })).toEqual(["gifts-2", "gifts", "copy"]);
  });
});
