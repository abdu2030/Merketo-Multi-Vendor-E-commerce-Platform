import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

const MOST_SAVED = 500;

@Injectable()
export class SavedService {
  constructor(private readonly prisma: PrismaService) {}

  /** The latest first. */
  async getAll(userId: string) {
    const saved = await this.prisma.savedProduct.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: MOST_SAVED,
      select: { productId: true }
    });

    return { productIds: saved.map(({ productId }) => productId) };
  }

  /**
   * One product, or everything a visitor saved before signing in. Saving something twice keeps its place in the list.
   * What doesn't exist or doesn't fit is left out, and the answer shows what is on the list now.
   */
  async add(userId: string, productIds: string[]) {
    const [{ productIds: known }, found] = await Promise.all([
      this.getAll(userId),
      this.prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true } })
    ]);
    // A visitor's list can be old, so it may hold products that have been removed since.
    const exists = new Set(found.map(({ id }) => id));
    const added = [...new Set(productIds)].filter((id) => exists.has(id) && !known.includes(id));
    const now = Date.now();

    await this.prisma.savedProduct.createMany({
      // Each a moment before the one ahead of it, which keeps them in order.
      data: added.slice(0, MOST_SAVED - known.length).map((productId, index) => ({ userId, productId, createdAt: new Date(now - index) })),
      skipDuplicates: true
    });

    return this.getAll(userId);
  }

  async remove(userId: string, productId: string) {
    await this.prisma.savedProduct.deleteMany({ where: { userId, productId } });

    return this.getAll(userId);
  }
}
