import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException
} from "@nestjs/common";
import { Prisma, ProductStatus, SellerStatus, StockHoldStatus } from "@prisma/client";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { PrismaService } from "../prisma/prisma.service";
import { assertNoneSold, lockProducts } from "../products/product-stock";
import { keepPriceChanges } from "../sale-prices/price-history";
import { findOwnSale, salesSelect } from "../sale-prices/sale-price";
import { CreateSellerProductDto } from "./dto/create-seller-product.dto";
import { StartDraftDto } from "./dto/start-draft.dto";
import { UpdateSellerProductDto } from "./dto/update-seller-product.dto";
import { optionKey, readOptions, SellerOptions } from "./option-input";
import { assertFinished, assertSameStatus, hasNewWords, isOutOfDraft } from "./product-check";
import { arrangePhotos } from "./product-photos";

const sellerEditableStatuses = new Set<ProductStatus>([
  ProductStatus.DRAFT,
  ProductStatus.PENDING_REVIEW,
  ProductStatus.ARCHIVED
]);

type ProductFilters = {
  status?: ProductStatus;
  categoryId?: string;
};

@Injectable()
export class SellerProductsService {
  private readonly logger = new Logger(SellerProductsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService
  ) {}

  async getAll(userId: string, filters: ProductFilters) {
    const store = await this.findApprovedStore(userId);
    const status = normalizeOptionalStatus(filters.status);

    const products = await this.prisma.product.findMany({
      where: {
        storeId: store.id,
        ...(status ? { status } : {}),
        ...(filters.categoryId ? { categoryId: filters.categoryId } : {})
      },
      orderBy: { updatedAt: "desc" },
      select: productListSelect
    });

    return products.map(({ sales, ...product }) => ({ ...product, sale: findOwnSale({ sales }) }));
  }

  async getOne(userId: string, productId: string) {
    const product = await this.findOwnedProduct(userId, productId);

    return { ...formatSellerProduct(product), turnedDownBecause: product.status === ProductStatus.REJECTED ? await this.findReason(productId) : null };
  }

  /** A name and a category are enough to begin. Asking twice, after a bad connection, gives the same draft. */
  async startDraft(userId: string, { categoryId, title }: StartDraftDto) {
    const store = await this.findApprovedStore(userId);
    const begun = await this.prisma.product.findFirst({
      where: { storeId: store.id, categoryId, title, description: "", priceCents: 0, status: ProductStatus.DRAFT, images: { none: {} } },
      orderBy: { createdAt: "desc" },
      select: productDetailSelect
    });

    return begun ? formatSellerProduct(begun) : this.create(userId, { categoryId, title, description: "", priceCents: 0, stockQuantity: 0 });
  }

  async create(userId: string, dto: CreateSellerProductDto) {
    const [store] = await Promise.all([
      this.findApprovedStore(userId),
      this.findActiveCategory(dto.categoryId)
    ]);
    const title = dto.title.trim();
    const slug = await this.createUniqueProductSlug(dto.slug?.trim() || title);
    const options = readOptions(dto);
    const stockQuantity = options?.variants.length ? 0 : dto.stockQuantity;
    const status = dto.status ?? ProductStatus.DRAFT;

    if (!sellerEditableStatuses.has(status)) {
      throw new ForbiddenException("Sellers can only create draft, pending review, or archived products.");
    }

    if (isOutOfDraft(status)) {
      // Photos can only be sent once there is a product, so an administrator may still be the one to miss them.
      assertFinished({ title, description: dto.description.trim(), priceCents: options?.priceCents ?? dto.priceCents });
    }

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          storeId: store.id,
          categoryId: dto.categoryId,
          title,
          slug,
          description: dto.description.trim(),
          priceCents: options?.priceCents ?? dto.priceCents,
          currency: normalizeCurrency(dto.currency),
          stockQuantity,
          optionNames: options?.optionNames,
          status,
          tags: normalizeTags(dto.tags)
        },
        select: productDetailSelect
      });

      if (stockQuantity > 0) {
        await tx.inventoryLog.create({
          data: {
            productId: product.id,
            change: stockQuantity,
            reason: "Initial product stock",
            actorUserId: userId
          }
        });
      }

      if (options) {
        await saveVariants(tx, product.id, options, userId);
      }

      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: "SELLER_PRODUCT_CREATED",
          entity: "Product",
          entityId: product.id,
          metadata: {
            storeId: store.id,
            title: product.title,
            status: product.status
          }
        }
      });

      return tx.product.findUniqueOrThrow({
        where: { id: product.id },
        select: productDetailSelect
      });
    }).then(formatSellerProduct);
  }

  async update(userId: string, productId: string, dto: UpdateSellerProductDto) {
    const product = await this.findOwnedProduct(userId, productId);

    if (dto.categoryId) {
      await this.findActiveCategory(dto.categoryId);
    }

    if (dto.status && !sellerEditableStatuses.has(dto.status)) {
      throw new ForbiddenException("Sellers can only set draft, pending review, or archived status.");
    }

    const options = readOptions(dto);
    const slug = dto.slug === undefined ? await this.findNewSlug(product, dto) : await this.createUniqueProductSlug(dto.slug.trim(), productId);

    const { removed, saved } = await this.prisma.$transaction(async (tx) => {
      await lockProducts(tx, [productId]);
      // An administrator or a buyer may have changed it a moment ago, so read it again now that nobody else can.
      const before = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: productDetailSelect });
      const read = () => tx.product.findUniqueOrThrow({ where: { id: productId }, select: productDetailSelect });
      assertSameStatus(before.status, dto.statusSeen);
      const hasOptions = (options ? options.optionNames : before.optionNames).length > 0;

      if (hasOptions && !options && (dto.priceCents !== undefined || dto.stockQuantity !== undefined)) {
        throw new BadRequestException("This product comes in options. Set the price and stock of each choice.");
      }

      const stockQuantity = hasOptions ? undefined : dto.stockQuantity;

      // Options that come or go take the number with them, so then this is about all of the choices together.
      const wanted = stockQuantity ?? options?.variants.reduce((total, variant) => total + (variant.stockQuantity ?? 0), 0);

      if (wanted !== undefined) {
        assertNoneSold({ now: before.stockQuantity, seen: dto.stockSeen, wanted });
      }

      const data = {
        categoryId: dto.categoryId,
        title: dto.title?.trim(),
        slug,
        description: dto.description?.trim(),
        priceCents: options?.priceCents ?? dto.priceCents,
        currency: dto.currency === undefined ? undefined : normalizeCurrency(dto.currency),
        stockQuantity,
        optionNames: options?.optionNames,
        status: dto.status,
        tags: dto.tags === undefined ? undefined : normalizeTags(dto.tags)
      };

      await tx.product.update({ where: { id: productId }, data: { ...data, updatedAt: new Date() } });
      const { keptCount, removed } = await arrangePhotos(tx, productId, dto);

      if (options) {
        await saveVariants(tx, productId, options, userId);
      }

      if (stockQuantity !== undefined && stockQuantity !== before.stockQuantity) {
        await tx.inventoryLog.create({
          data: { productId, change: stockQuantity - before.stockQuantity, reason: "Seller product stock update", actorUserId: userId }
        });
      }

      let saved = await read();

      await keepPriceChanges(tx, before, saved);

      if (before.status === ProductStatus.APPROVED && (dto.status || hasNewWords(before, saved))) {
        await tx.product.update({ where: { id: productId }, data: { status: dto.status ?? ProductStatus.PENDING_REVIEW, leftShopAt: new Date() } });
        saved = await read();
      }

      if (isOutOfDraft(saved.status)) {
        // Something older may miss what we ask for today. That is no reason to refuse a new price for it.
        const isNew = !isOutOfDraft(before.status);

        assertFinished({
          title: isNew || saved.title !== before.title ? saved.title : undefined,
          description: isNew || saved.description !== before.description ? saved.description : undefined,
          priceCents: isNew || saved.priceCents !== before.priceCents ? saved.priceCents : undefined,
          photoCount: isNew || removed.length ? keptCount : undefined
        });
      }

      // Drafts are saved every few words, and nobody else sees them.
      if (isOutOfDraft(before.status) || saved.status !== before.status) {
        await tx.auditLog.create({
          data: {
            actorUserId: userId,
            action: "SELLER_PRODUCT_UPDATED",
            entity: "Product",
            entityId: productId,
            metadata: { changes: listChanges(before, saved) }
          }
        });
      }

      return { removed, saved };
    });

    await this.deletePhotoFiles(product, removed);

    return formatSellerProduct(saved);
  }

  /** Takes a product away for good, with its photos. Something that was sold stays, because orders point at it. */
  async deleteDraft(userId: string, productId: string) {
    const product = await this.findOwnedProduct(userId, productId);

    const images = await this.prisma.$transaction(async (tx) => {
      // Unlike other changes, this one also has to wait for orders and carts that are about to point at it.
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId} FOR UPDATE`;
      const { _count, images, status, storeId, title } = await tx.product.findUniqueOrThrow({
        where: { id: productId },
        select: { _count: { select: { orderItems: true } }, images: { select: { publicId: true, url: true } }, status: true, storeId: true, title: true }
      });

      if (isOutOfDraft(status)) {
        throw new ConflictException("Take it out of the shop before you delete it.");
      }

      if (_count.orderItems) {
        throw new ConflictException("Someone has bought this, so it can’t be deleted. You can archive it instead.");
      }

      const isBeingPaid = await tx.payment.count({
        where: { holdStatus: StockHoldStatus.HELD, checkoutSnapshot: { path: ["items"], array_contains: [{ productId }] } }
      });

      if (isBeingPaid) {
        throw new ConflictException("Someone is paying for this right now, so it can’t be deleted. You can archive it instead.");
      }

      await tx.cartItem.deleteMany({ where: { productId } });
      await tx.product.delete({ where: { id: productId } });
      await tx.auditLog.create({
        data: { actorUserId: userId, action: "SELLER_PRODUCT_DELETED", entity: "Product", entityId: productId, metadata: { status, storeId, title } }
      });

      return images;
    });

    await this.deletePhotoFiles(product, images);

    return { id: productId };
  }

  async archive(userId: string, productId: string) {
    await this.findOwnedProduct(userId, productId);

    return this.prisma.$transaction(async (tx) => {
      await tx.product.updateMany({ where: { id: productId, status: ProductStatus.APPROVED }, data: { leftShopAt: new Date() } });
      const product = await tx.product.update({
        where: { id: productId },
        data: { status: ProductStatus.ARCHIVED },
        select: productDetailSelect
      });

      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: "SELLER_PRODUCT_ARCHIVED",
          entity: "Product",
          entityId: productId,
          metadata: {
            status: ProductStatus.ARCHIVED
          }
        }
      });

      return formatSellerProduct(product);
    });
  }

  /**
   * Orders, and people who are paying right now, keep the address of a photo. So the files of something that has been on sale stay.
   * The seller's product is saved already, so a problem at Cloudinary only leaves a file behind.
   */
  private async deletePhotoFiles({ id, status, store }: SavedProduct, photos: { publicId: string | null }[]) {
    // Older photos have an id that the seller could choose, so it may be somebody else's.
    const own = photos.flatMap(({ publicId }) => (publicId?.includes(`stores/${store.id}/products/${id}/`) ? [publicId] : []));

    if (!own.length || status === ProductStatus.APPROVED || (await this.wasOnSale(id))) {
      return;
    }

    for (const { status: result } of await Promise.allSettled(own.map((publicId) => this.cloudinary.deleteImage(publicId)))) {
      if (result === "rejected") {
        this.logger.warn(`A photo that was removed from product ${id} is still at Cloudinary.`);
      }
    }
  }

  private async wasOnSale(productId: string) {
    const approval = await this.prisma.auditLog.findFirst({ where: { entity: "Product", entityId: productId, action: "PRODUCT_APPROVED" }, select: { id: true } });

    return Boolean(approval ?? (await this.prisma.orderItem.findFirst({ where: { productId }, select: { id: true } })));
  }

  /** A draft may get another name before anyone sees it. Once it has been on sale, people may have its web address. */
  private async findNewSlug({ id, slug, status, title }: SavedProduct, dto: UpdateSellerProductDto) {
    const wanted = slugify(dto.title?.trim() ?? title);
    const isSent = dto.status === ProductStatus.PENDING_REVIEW && !isOutOfDraft(status);

    if (!isSent || slug === wanted || slug.replace(/-\d+$/, "") === wanted) {
      return undefined;
    }

    return (await this.wasOnSale(id)) ? undefined : this.createUniqueProductSlug(wanted, id);
  }

  /** Why an administrator turned it down. Reasons from before sellers could see them aren't shown. */
  private async findReason(productId: string) {
    const decision = await this.prisma.auditLog.findFirst({
      where: { entity: "Product", entityId: productId, action: "PRODUCT_REJECTED" },
      orderBy: { createdAt: "desc" },
      select: { metadata: true }
    });
    const { isForSeller, reason } = (decision?.metadata ?? {}) as { isForSeller?: boolean; reason?: string };

    return (isForSeller && reason) || null;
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
      throw new ForbiddenException("Seller store must be approved before managing products.");
    }

    return sellerProfile.store;
  }

  private async findOwnedProduct(userId: string, productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: productDetailSelect
    });

    if (!product) {
      throw new NotFoundException("Product was not found.");
    }

    if (product.store.sellerProfile.userId !== userId) {
      throw new NotFoundException("Product was not found.");
    }

    return product;
  }

  private async findActiveCategory(categoryId: string) {
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true, isActive: true }
    });

    if (!category) {
      throw new NotFoundException("Category was not found.");
    }

    if (!category.isActive) {
      throw new ConflictException("Products can only be assigned to active categories.");
    }

    return category;
  }

  private async createUniqueProductSlug(value: string, excludeId?: string) {
    const baseSlug = slugify(value);
    let slug = baseSlug;
    let suffix = 2;

    while (
      await this.prisma.product.findFirst({
        where: {
          slug,
          ...(excludeId ? { id: { not: excludeId } } : {})
        },
        select: { id: true }
      })
    ) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }

    return slug;
  }
}

/** Changes a product's variants in place, because carts and orders point at them. Save the product first, which locks it. */
async function saveVariants(tx: Prisma.TransactionClient, productId: string, { priceCents = 0, variants }: SellerOptions, actorUserId: string) {
  const existing = await tx.productVariant.findMany({ where: { productId } });
  const existingByKey = new Map(existing.map((variant) => [optionKey(variant.optionValues), variant]));
  const imageIds = [...new Set(variants.flatMap(({ imageId }) => imageId ?? []))];
  const kept = new Set<string>();
  const added: Prisma.ProductVariantCreateManyInput[] = [];
  const stockChanges: Prisma.InventoryLogCreateManyInput[] = [];
  const recordStock = (variantId: string, change: number) => {
    if (change) {
      stockChanges.push({ productId, variantId, change, reason: "Seller option stock update", actorUserId });
    }
  };

  if (imageIds.length && (await tx.productImage.count({ where: { productId, id: { in: imageIds } } })) !== imageIds.length) {
    throw new BadRequestException("Choose one of this product's own photos.");
  }

  for (const [sortOrder, variant] of variants.entries()) {
    const old = existingByKey.get(optionKey(variant.optionValues));
    const next = {
      optionValues: variant.optionValues,
      sku: typeof variant.sku === "undefined" ? old?.sku ?? null : variant.sku,
      imageId: typeof variant.imageId === "undefined" ? old?.imageId ?? null : variant.imageId,
      sortOrder,
      priceDeltaCents: variant.priceCents - priceCents,
      stockQuantity: variant.stockQuantity ?? old?.stockQuantity ?? 0
    };

    assertNoneSold({ now: old?.stockQuantity ?? 0, seen: variant.stockSeen, wanted: next.stockQuantity });

    if (!old) {
      added.push({ ...next, productId });
      continue;
    }

    kept.add(old.id);
    recordStock(old.id, next.stockQuantity - old.stockQuantity);

    if (Object.entries(next).some(([field, value]) => String(value) !== String(old[field as keyof typeof next]))) {
      await tx.productVariant.update({ where: { id: old.id }, data: next });
    }
  }

  await tx.productVariant.deleteMany({ where: { productId, id: { notIn: [...kept] } } });

  for (const variant of await tx.productVariant.createManyAndReturn({ data: added })) {
    recordStock(variant.id, variant.stockQuantity);
  }

  await tx.inventoryLog.createMany({ data: stockChanges });

  if (variants.length) {
    const { _sum } = await tx.productVariant.aggregate({ where: { productId }, _sum: { stockQuantity: true } });

    await tx.product.update({ where: { id: productId }, data: { stockQuantity: _sum.stockQuantity ?? 0 } });
  }
}

const productListSelect = {
  id: true,
  title: true,
  slug: true,
  priceCents: true,
  sales: salesSelect,
  currency: true,
  stockQuantity: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true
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
  },
  _count: {
    select: {
      variants: true,
      orderItems: true,
      reviews: true
    }
  }
} as const;

const productDetailSelect = {
  id: true,
  storeId: true,
  categoryId: true,
  title: true,
  slug: true,
  description: true,
  priceCents: true,
  inShopSince: true,
  sales: salesSelect,
  currency: true,
  stockQuantity: true,
  optionNames: true,
  status: true,
  tags: true,
  averageRating: true,
  reviewCount: true,
  createdAt: true,
  updatedAt: true,
  store: {
    select: {
      id: true,
      name: true,
      sellerProfile: {
        select: {
          userId: true
        }
      }
    }
  },
  category: {
    select: {
      id: true,
      name: true,
      slug: true
    }
  },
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
      sku: true,
      imageId: true,
      priceDeltaCents: true,
      pricedSince: true,
      stockQuantity: true
    }
  }
} as const;

type SavedProduct = Prisma.ProductGetPayload<{ select: typeof productDetailSelect }>;

function formatSellerProduct({ inShopSince: _inShopSince, sales, ...product }: SavedProduct) {
  return {
    ...product,
    sale: findOwnSale({ sales }),
    variants: product.variants.map(({ priceDeltaCents, pricedSince: _pricedSince, ...variant }) => ({
      ...variant,
      priceCents: product.priceCents + priceDeltaCents
    }))
  };
}

const recordedFields = ["categoryId", "title", "slug", "description", "priceCents", "currency", "stockQuantity", "optionNames", "status", "tags"] as const;

function listChanges(before: SavedProduct, saved: SavedProduct) {
  return Object.fromEntries(
    recordedFields.filter((field) => String(before[field]) !== String(saved[field])).map((field) => [field, { from: before[field], to: saved[field] }])
  );
}

function normalizeTags(tags?: string[]) {
  return Array.from(
    new Set(
      (tags ?? [])
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

function normalizeCurrency(currency?: string) {
  return (currency?.trim() || "USD").toUpperCase();
}

function normalizeOptionalStatus(status?: ProductStatus) {
  if (!status) {
    return undefined;
  }

  if (!Object.values(ProductStatus).includes(status)) {
    throw new BadRequestException("Invalid product status filter.");
  }

  return status;
}

function slugify(value: string) {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return slug || "product";
}
