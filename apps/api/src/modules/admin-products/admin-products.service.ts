import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { ProductStatus } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { PrismaService } from "../prisma/prisma.service";
import { enterShop } from "../sale-prices/price-history";
import { StallOpeningService } from "../stalls/stall-opening.service";

@Injectable()
export class AdminProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly opening: StallOpeningService
  ) {}

  getPending() {
    return this.prisma.product.findMany({
      where: { status: ProductStatus.PENDING_REVIEW },
      orderBy: { updatedAt: "asc" },
      select: adminProductListSelect
    });
  }

  async getOne(productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: adminProductDetailSelect
    });

    if (!product) {
      throw new NotFoundException("Product was not found.");
    }

    return product;
  }

  /** Only what the administrator has seen goes on sale. The seller can still change it while they look. */
  async approve(productId: string, adminUserId: string, seenAt?: string) {
    const product = await this.findProductOrThrow(productId);

    if (product.status !== ProductStatus.PENDING_REVIEW) {
      throw new ConflictException("Only pending review products can be approved.");
    }

    return this.opening.change(product.storeId, async (tx, isOpen) => {
      const { count } = await tx.product.updateMany({
        where: { id: product.id, status: ProductStatus.PENDING_REVIEW, updatedAt: seenAt ? new Date(seenAt) : undefined },
        data: { status: ProductStatus.APPROVED }
      });

      if (!count) {
        throw new ConflictException("The stall has changed this product since you opened it. Look at it again first.");
      }

      // In a stall that isn't open yet, it waits for the day that shoppers can see it.
      if (isOpen) {
        await enterShop(tx, product.id);
      }

      await this.auditLogs.create(
        {
          actorUserId: adminUserId,
          action: "PRODUCT_APPROVED",
          entity: "Product",
          entityId: product.id,
          metadata: {
            previousStatus: product.status,
            newStatus: ProductStatus.APPROVED,
            storeId: product.storeId,
            sellerUserId: product.store.sellerProfile.userId
          }
        },
        tx
      );

      return tx.product.findUniqueOrThrow({ where: { id: product.id }, select: adminProductDetailSelect });
    });
  }

  async reject(productId: string, adminUserId: string, reason: string) {
    const product = await this.findProductOrThrow(productId);

    if (product.status !== ProductStatus.PENDING_REVIEW) {
      throw new ConflictException("Only pending review products can be rejected.");
    }

    const cleanReason = reason.trim();

    const [rejectedProduct] = await this.prisma.$transaction([
      this.prisma.product.update({
        where: { id: product.id },
        data: { status: ProductStatus.REJECTED },
        select: adminProductDetailSelect
      }),
      this.auditLogs.create({
        actorUserId: adminUserId,
        action: "PRODUCT_REJECTED",
        entity: "Product",
        entityId: product.id,
        metadata: {
          previousStatus: product.status,
          newStatus: ProductStatus.REJECTED,
          reason: cleanReason,
          // Older reasons were written before sellers could read them.
          isForSeller: true,
          storeId: product.storeId,
          sellerUserId: product.store.sellerProfile.userId
        }
      })
    ]);

    return rejectedProduct;
  }

  private async findProductOrThrow(productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        storeId: true,
        status: true,
        store: {
          select: {
            sellerProfile: {
              select: {
                userId: true
              }
            }
          }
        }
      }
    });

    if (!product) {
      throw new NotFoundException("Product was not found.");
    }

    return product;
  }
}

const adminProductListSelect = {
  id: true,
  title: true,
  slug: true,
  description: true,
  priceCents: true,
  currency: true,
  stockQuantity: true,
  status: true,
  tags: true,
  averageRating: true,
  reviewCount: true,
  createdAt: true,
  updatedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true
    }
  },
  store: {
    select: {
      id: true,
      name: true,
      slug: true,
      openedAt: true,
      sellerProfile: {
        select: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true
            }
          }
        }
      }
    }
  },
  images: {
    orderBy: { sortOrder: "asc" },
    take: 1,
    select: {
      id: true,
      url: true,
      altText: true,
      sortOrder: true
    }
  }
} as const;

const adminProductDetailSelect = {
  ...adminProductListSelect,
  optionNames: true,
  images: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      url: true,
      publicId: true,
      altText: true,
      sortOrder: true,
      createdAt: true
    }
  },
  variants: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      optionValues: true,
      priceDeltaCents: true,
      stockQuantity: true
    }
  }
} as const;
