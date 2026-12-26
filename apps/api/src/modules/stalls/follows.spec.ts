import { NotFoundException } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { SellerStatus } from "@prisma/client";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { FollowsController } from "./follows.controller";
import { FollowsService } from "./follows.service";

const open = { openedAt: { not: null }, status: SellerStatus.APPROVED, sellerProfile: { status: SellerStatus.APPROVED } };
const stall = (id: string) => ({ id, name: id, slug: id, description: "Fixture", bannerUrl: null, pausedAt: null, reopensOn: null });

function setUp() {
  const prisma = {
    store: { findFirst: jest.fn().mockResolvedValue({ id: "cstall0001" }) },
    storeFollow: {
      createMany: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue([{ store: stall("cquiet0001") }, { store: stall("cbusy00001") }]),
      findUnique: jest.fn().mockResolvedValue(null)
    }
  };
  const busy = { id: "cbusy00001", products: [{ id: "cproduct01" }] };
  const products = { getStalls: jest.fn().mockResolvedValue([busy]) };

  return { busy, follows: new FollowsService(prisma as never, products as never), prisma, products };
}

describe("following stalls", () => {
  it("is only for people who are signed in, and only about themselves", async () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, FollowsController)).toEqual([JwtAuthGuard]);

    const service = { getAll: jest.fn(), getOne: jest.fn(), follow: jest.fn(), unfollow: jest.fn() };
    const controller = new FollowsController(service as never);
    const user = { id: "cuser00001" } as never;
    controller.getAll(user);
    controller.getOne(user, "cstall0001");
    controller.follow(user, "cstall0001");
    controller.unfollow(user, "cstall0001");

    for (const method of Object.values(service)) {
      expect(method.mock.calls[0][0]).toBe("cuser00001");
    }
  });

  it("follows an open stall, once", async () => {
    const { follows, prisma } = setUp();

    expect(await follows.follow("cuser00001", "cstall0001")).toEqual({ isFollowing: true });
    expect(prisma.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { ...open, id: "cstall0001" } }));
    expect(prisma.storeFollow.createMany).toHaveBeenCalledWith({ data: { userId: "cuser00001", storeId: "cstall0001" }, skipDuplicates: true });
  });

  it("can't follow a stall that isn't open", async () => {
    const { follows, prisma } = setUp();
    prisma.store.findFirst.mockResolvedValue(null);

    await expect(follows.follow("cuser00001", "cclosed001")).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.storeFollow.createMany).not.toHaveBeenCalled();
  });

  it("stops following only for that person", async () => {
    const { follows, prisma } = setUp();

    expect(await follows.unfollow("cuser00001", "cstall0001")).toEqual({ isFollowing: false });
    expect(prisma.storeFollow.deleteMany).toHaveBeenCalledWith({ where: { userId: "cuser00001", storeId: "cstall0001" } });
  });

  it("lists open stalls in the order they were followed, also when one has nothing on sale", async () => {
    const { busy, follows, prisma, products } = setUp();

    expect(await follows.getAll("cuser00001")).toEqual([
      { id: "cquiet0001", name: "cquiet0001", slug: "cquiet0001", description: "Fixture", pause: null, photoUrl: null, products: [] },
      busy
    ]);
    expect(prisma.storeFollow.findMany.mock.calls[0][0].where).toEqual({ userId: "cuser00001", store: open });
    expect(products.getStalls).toHaveBeenCalledWith(["cquiet0001", "cbusy00001"], 0);
  });
});
