import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, ProductStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { assertNoneSold, lockProducts } from "../products/product-stock";
import type { StockChangeDto } from "./dto/change-stock.dto";

/** What a stall has left of everything, and new numbers for many things at once. */
@Injectable()
export class SellerStockService {
  constructor(private readonly prisma: PrismaService) {}

  getAll(userId: string) {
    return this.findStock(this.prisma, { store: { sellerProfile: { userId } }, status: { not: ProductStatus.ARCHIVED } });
  }

  /** All of the numbers are saved, or none. A number that was typed next to an old one doesn't count, or it would bring back what was sold. */
  async change(userId: string, changes: StockChangeDto[]) {
    const keys = changes.map(({ productId, variantId }) => `${productId} ${variantId ?? ""}`);
    const productIds = [...new Set(changes.map(({ productId }) => productId))];

    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException("Send one number for each thing.");
    }

    const theirs = { id: { in: productIds }, store: { sellerProfile: { userId } } };

    if ((await this.prisma.product.count({ where: theirs })) !== productIds.length) {
      throw new NotFoundException("Product was not found.");
    }

    return this.prisma.$transaction(
      async (tx) => {
        await lockProducts(tx, productIds);
        const products = new Map((await this.findStock(tx, theirs)).map((product) => [product.id, product]));

        for (const { productId, seen, stockQuantity, variantId } of changes) {
          const product = products.get(productId);

          if (!product) {
            // It was deleted a moment ago.
            throw new NotFoundException("Product was not found.");
          }

          const variant = product.variants.find(({ id }) => id === variantId);

          if (product.optionNames.length ? !variant : variantId) {
            throw new ConflictException(`The sizes, colours or other options of ${product.title} have changed. Look at the numbers again.`);
          }

          const { stockQuantity: now } = variant ?? product;
          const change = stockQuantity - now;
          assertNoneSold({ now, seen, wanted: stockQuantity });

          if (!change) {
            continue;
          }

          // A product with options has as many as all of its choices together.
          await tx.product.update({ where: { id: productId }, data: { stockQuantity: { increment: change } } });

          if (variant) {
            await tx.productVariant.update({ where: { id: variant.id }, data: { stockQuantity } });
          }

          await tx.inventoryLog.create({ data: { productId, variantId, change, reason: "Seller stock list", actorUserId: userId } });
        }

        return this.findStock(tx, theirs);
      },
      { timeout: 20_000 }
    );
  }

  private findStock(db: Prisma.TransactionClient, where: Prisma.ProductWhereInput) {
    return db.product.findMany({
      where,
      orderBy: [{ title: "asc" }, { id: "asc" }],
      select: {
        id: true,
        title: true,
        status: true,
        stockQuantity: true,
        optionNames: true,
        images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } },
        variants: { orderBy: { sortOrder: "asc" }, select: { id: true, optionValues: true, stockQuantity: true } }
      }
    });
  }
}
