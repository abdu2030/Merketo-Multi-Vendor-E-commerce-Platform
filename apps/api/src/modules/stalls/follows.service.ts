import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { ProductsService, openStallWhere } from "../products/products.service";
import { stallNameSelect } from "./stall-name";
import { pauseSelect, withPause } from "./stall-pause";

const MOST_SHOWN = 60;

@Injectable()
export class FollowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService
  ) {}

  /** The latest first, with each stall's newest products. A stall that an administrator suspended is left out until it may sell again. */
  async getAll(userId: string) {
    const follows = await this.prisma.storeFollow.findMany({
      where: { userId, store: openStallWhere },
      orderBy: { createdAt: "desc" },
      take: MOST_SHOWN,
      select: { store: { select: { id: true, ...stallNameSelect, ...pauseSelect, description: true, bannerUrl: true } } }
    });
    const stalls = await this.products.getStalls(follows.map(({ store }) => store.id), 0);

    // Stalls with nothing on sale aren't among those, but someone still has to be able to stop following them.
    return follows.map(({ store: { bannerUrl, ...store } }) => stalls.find(({ id }) => id === store.id) ?? { ...withPause(store), photoUrl: bannerUrl, products: [] });
  }

  async getOne(userId: string, storeId: string) {
    const follow = await this.prisma.storeFollow.findUnique({ where: { userId_storeId: { userId, storeId } }, select: { storeId: true } });

    return { isFollowing: Boolean(follow) };
  }

  async follow(userId: string, storeId: string) {
    const store = await this.prisma.store.findFirst({ where: { ...openStallWhere, id: storeId }, select: { id: true } });

    if (!store) {
      throw new NotFoundException("Stall was not found.");
    }

    // Following twice, or from two tabs at once, is the same as following once.
    await this.prisma.storeFollow.createMany({ data: { userId, storeId }, skipDuplicates: true });

    return { isFollowing: true };
  }

  async unfollow(userId: string, storeId: string) {
    await this.prisma.storeFollow.deleteMany({ where: { userId, storeId } });

    return { isFollowing: false };
  }
}
