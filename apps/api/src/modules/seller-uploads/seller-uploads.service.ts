import { ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from "@nestjs/common";
import { ProductStatus, SellerStatus } from "@prisma/client";
import { SecurityLoggerService } from "../../common/logging/security-logger.service";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { PrismaService } from "../prisma/prisma.service";
import { lockProducts } from "../products/product-stock";
import { assertSameStatus } from "../seller-products/product-check";
import { MOST_PHOTOS } from "../seller-products/product-photos";
import { StallOpeningService } from "../stalls/stall-opening.service";
import { UploadImageDto, UploadProductImageDto } from "./dto/upload-image.dto";

const uploadRateLimitWindowMs = 60_000;
const maxUploadsPerWindow = 20;

type UploadRateBucket = {
  count: number;
  resetAt: number;
};

@Injectable()
export class SellerUploadsService {
  private readonly uploadRateBuckets = new Map<string, UploadRateBucket>();

  constructor(
    private readonly cloudinary: CloudinaryService,
    private readonly prisma: PrismaService,
    private readonly opening: StallOpeningService,
    private readonly securityLogger: SecurityLoggerService = new SecurityLoggerService()
  ) {}

  async uploadStoreLogo(userId: string, dto: UploadImageDto) {
    this.assertUploadRateLimit(userId);
    const store = await this.findApprovedStore(userId);
    const uploaded = await this.cloudinary.uploadImage(dto.file, `stores/${store.id}/logo`);
    const updatedStore = await this.prisma.store.update({
      where: { id: store.id },
      data: { logoUrl: uploaded.url },
      select: storeUploadSelect
    });

    await this.prisma.auditLog.create({
      data: {
        actorUserId: userId,
        action: "STORE_LOGO_UPLOADED",
        entity: "Store",
        entityId: store.id,
        metadata: {
          publicId: uploaded.publicId,
          url: uploaded.url
        }
      }
    });

    return {
      upload: uploaded,
      store: updatedStore
    };
  }

  async uploadStoreBanner(userId: string, dto: UploadImageDto) {
    this.assertUploadRateLimit(userId);
    const store = await this.findApprovedStore(userId);
    const uploaded = await this.cloudinary.uploadImage(dto.file, `stores/${store.id}/banner`);
    const updatedStore = await this.opening.change(store.id, async (tx) => {
      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: "STORE_BANNER_UPLOADED",
          entity: "Store",
          entityId: store.id,
          metadata: {
            publicId: uploaded.publicId,
            url: uploaded.url
          }
        }
      });

      return tx.store.update({ where: { id: store.id }, data: { bannerUrl: uploaded.url }, select: storeUploadSelect });
    });

    return {
      upload: uploaded,
      store: updatedStore
    };
  }

  async uploadProductImage(userId: string, productId: string, dto: UploadProductImageDto) {
    this.assertUploadRateLimit(userId);
    const product = await this.findOwnedProduct(userId, productId);
    assertSameStatus(product.status, dto.statusSeen);
    assertRoomForPhoto(product._count.images);
    const uploaded = await this.cloudinary.uploadImage(
      dto.file,
      `stores/${product.storeId}/products/${product.id}`
    );
    const { image, status } = await this.prisma.$transaction(async (tx) => {
      await lockProducts(tx, [productId]);
      const { images, status: before } = await tx.product.findUniqueOrThrow({
        where: { id: productId },
        select: { images: { orderBy: { sortOrder: "desc" }, select: { sortOrder: true } }, status: true }
      });
      assertSameStatus(before, dto.statusSeen);
      assertRoomForPhoto(images.length);
      // Shoppers only see photos that we have checked. The time tells an administrator that something changed while they looked.
      const { status } = await tx.product.update({
        where: { id: productId },
        data: { ...(before === ProductStatus.APPROVED ? { status: ProductStatus.PENDING_REVIEW, leftShopAt: new Date() } : {}), updatedAt: new Date() },
        select: { status: true }
      });
      const image = await tx.productImage.create({
        data: {
          productId,
          url: uploaded.url,
          publicId: uploaded.publicId,
          // Without its own words, pages use the product's name, which can still change.
          altText: dto.altText?.trim() || null,
          sortOrder: dto.sortOrder ?? (images[0]?.sortOrder ?? -1) + 1
        },
        select: productImageSelect
      });

      return { image, status };
    });

    await this.prisma.auditLog.create({
      data: {
        actorUserId: userId,
        action: "PRODUCT_IMAGE_UPLOADED",
        entity: "Product",
        entityId: product.id,
        metadata: {
          imageId: image.id,
          publicId: uploaded.publicId,
          url: uploaded.url
        }
      }
    });

    return {
      upload: uploaded,
      image,
      /** Of the product, because a new photo can take it off sale. */
      status
    };
  }

  private assertUploadRateLimit(userId: string) {
    const now = Date.now();
    const bucket = this.uploadRateBuckets.get(userId);

    if (!bucket || bucket.resetAt <= now) {
      this.uploadRateBuckets.set(userId, {
        count: 1,
        resetAt: now + uploadRateLimitWindowMs
      });
      return;
    }

    if (bucket.count >= maxUploadsPerWindow) {
      this.securityLogger.log("REPEATED_UPLOAD_FAILURES", {
        userId,
        count: bucket.count,
        maxUploadsPerWindow,
        resetAt: new Date(bucket.resetAt).toISOString()
      });
      throw new HttpException("Too many uploads. Please wait before uploading more files.", HttpStatus.TOO_MANY_REQUESTS);
    }

    bucket.count += 1;
  }

  private async findApprovedStore(userId: string) {
    const sellerProfile = await this.prisma.sellerProfile.findUnique({
      where: { userId },
      include: { store: true }
    });

    if (!sellerProfile || !sellerProfile.store) {
      throw new NotFoundException("Store was not found for this seller account.");
    }

    if (
      sellerProfile.status !== SellerStatus.APPROVED ||
      sellerProfile.store.status !== SellerStatus.APPROVED
    ) {
      throw new ForbiddenException("Seller store must be approved before uploading media.");
    }

    return sellerProfile.store;
  }

  private async findOwnedProduct(userId: string, productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        storeId: true,
        status: true,
        _count: { select: { images: true } },
        store: {
          select: {
            sellerProfile: {
              select: {
                userId: true,
                status: true
              }
            },
            status: true
          }
        }
      }
    });

    if (!product || product.store.sellerProfile.userId !== userId) {
      throw new NotFoundException("Product was not found.");
    }

    if (
      product.store.sellerProfile.status !== SellerStatus.APPROVED ||
      product.store.status !== SellerStatus.APPROVED
    ) {
      throw new ForbiddenException("Seller store must be approved before uploading media.");
    }

    return product;
  }
}

function assertRoomForPhoto(count: number) {
  if (count >= MOST_PHOTOS) {
    throw new ConflictException(`A product can have ${MOST_PHOTOS} photos. Remove one first.`);
  }
}

const storeUploadSelect = {
  id: true,
  name: true,
  slug: true,
  logoUrl: true,
  bannerUrl: true,
  updatedAt: true
} as const;

const productImageSelect = {
  id: true,
  productId: true,
  url: true,
  publicId: true,
  altText: true,
  sortOrder: true,
  createdAt: true
} as const;
