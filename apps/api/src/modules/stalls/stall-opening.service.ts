import { Injectable } from "@nestjs/common";
import { Prisma, ProductStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { enterShop } from "../sale-prices/price-history";
import { findSetup, isReady } from "./stall-setup";

type Tx = Prisma.TransactionClient;

/** Opens a new stall as soon as it has everything it needs. It never closes again. */
@Injectable()
export class StallOpeningService {
  constructor(private readonly prisma: PrismaService) {}

  /** Changes something that a stall can't open without. If that was the last thing, the stall opens together with it. */
  change<Result>(storeId: string, work: (tx: Tx, isOpen: boolean) => Promise<Result>) {
    return this.prisma.$transaction(async (tx) => {
      // Two last things at the same moment would each find the other one missing. So the second waits, and then sees the first.
      const [store] = await tx.$queryRaw<{ openedAt: Date | null }[]>`SELECT "openedAt" FROM "stores" WHERE "id" = ${storeId} FOR NO KEY UPDATE`;
      const isOpen = store.openedAt !== null;

      if (!isOpen) {
        // The seller may be taking a product back right now. This is the order in which everyone locks products.
        await tx.$queryRaw`SELECT "id" FROM "products" WHERE "storeId" = ${storeId} ORDER BY "id" COLLATE "C" FOR NO KEY UPDATE`;
      }

      const result = await work(tx, isOpen);

      if (!isOpen) {
        await this.openIfReady(tx, storeId);
      }

      return result;
    });
  }

  private async openIfReady(tx: Tx, storeId: string) {
    if (!isReady(await findSetup(tx, storeId))) {
      return;
    }

    const { products } = await tx.store.update({
      where: { id: storeId },
      data: { openedAt: new Date() },
      select: {
        products: { where: { status: ProductStatus.APPROVED }, orderBy: { id: "asc" }, select: { id: true } }
      }
    });

    // Shoppers see these prices from now on, not from the day that we approved them.
    for (const { id } of products) {
      await enterShop(tx, id);
    }

    await tx.auditLog.create({ data: { action: "STORE_OPENED", entity: "Store", entityId: storeId } });
  }
}
