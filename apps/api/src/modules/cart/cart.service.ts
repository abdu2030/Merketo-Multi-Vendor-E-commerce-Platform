import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { CartStatus, ProductStatus, SellerStatus, StockHoldStatus } from "@prisma/client";
import { readCheckoutSnapshot } from "../checkout/checkout-purchase";
import { PrismaService } from "../prisma/prisma.service";
import { chosenVariantSelect, withChosenVariant } from "../products/product-options";
import { CartCacheService } from "./cart-cache.service";
import { AddCartItemDto } from "./dto/add-cart-item.dto";
import { UpdateCartItemDto } from "./dto/update-cart-item.dto";

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CartCacheService
  ) {}

  async getCart(userId: string) {
    const cart = await this.getOrCreateActiveCart(userId);

    return this.findCartById(cart.id);
  }

  async getCartSummary(userId: string) {
    const cachedSummary = await this.cache.getSummary<FormattedCart>(userId);

    if (cachedSummary) {
      return cachedSummary;
    }

    const cart = await this.getOrCreateActiveCart(userId);
    const summary = await this.findCartById(cart.id);

    await Promise.all([
      this.cache.setSummary(userId, summary),
      this.cache.setCount(userId, summary.totals.totalQuantity)
    ]);

    return summary;
  }

  async getCartCount(userId: string) {
    const cachedCount = await this.cache.getCount(userId);

    if (cachedCount !== null) {
      return { totalQuantity: cachedCount };
    }

    const cart = await this.getOrCreateActiveCart(userId);
    const count = await this.calculateCartCount(cart.id);

    await this.cache.setCount(userId, count);

    return { totalQuantity: count };
  }

  async addItem(userId: string, dto: AddCartItemDto) {
    const held = await this.getHeldQuantities(userId);
    const [cart, { product, variantId }] = await Promise.all([
      this.getOrCreateActiveCart(userId),
      this.findPurchasableProduct(dto, held)
    ]);

    await this.prisma.$transaction(async (tx) => {
      // This makes others wait their turn, so adding a thing twice at once can't make two lines of it.
      await tx.cart.update({ where: { id: cart.id }, data: { updatedAt: new Date() } });

      const existingItem = await tx.cartItem.findFirst({
        where: { cartId: cart.id, productId: product.id, variantId },
        select: { id: true, quantity: true }
      });
      const nextQuantity = (existingItem?.quantity ?? 0) + dto.quantity;

      assertStockAvailable(product.stockQuantity, nextQuantity);

      if (existingItem) {
        await tx.cartItem.update({ where: { id: existingItem.id }, data: { quantity: nextQuantity } });
      } else {
        await tx.cartItem.create({ data: { cartId: cart.id, productId: product.id, variantId, quantity: dto.quantity } });
      }
    });

    await this.cache.invalidate(userId);

    return this.findCartById(cart.id);
  }

  async updateItem(userId: string, itemId: string, dto: UpdateCartItemDto) {
    const cart = await this.getActiveCartOrThrow(userId);
    const [item, held] = await Promise.all([
      this.findOwnedCartItem(cart.id, itemId),
      this.getHeldQuantities(userId)
    ]);
    const { needsChoice, product } = withHeldStock(withChosenVariant(item), held);

    if (needsChoice) {
      throw new ConflictException("That option is no longer available. Remove it and choose again.");
    }

    assertCartItemStillPurchasable(product);
    assertStockAvailable(product.stockQuantity, dto.quantity);

    await this.prisma.cartItem.update({
      where: { id: item.id },
      data: { quantity: dto.quantity }
    });
    await this.cache.invalidate(userId);

    return this.findCartById(cart.id);
  }

  async removeItem(userId: string, itemId: string) {
    const cart = await this.getActiveCartOrThrow(userId);
    const result = await this.prisma.cartItem.deleteMany({
      where: {
        id: itemId,
        cartId: cart.id
      }
    });

    if (result.count === 0) {
      throw new NotFoundException("Cart item was not found.");
    }

    await this.cache.invalidate(userId);

    return this.findCartById(cart.id);
  }

  async clearCart(userId: string) {
    const cart = await this.getActiveCartOrThrow(userId);

    await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    await this.cache.invalidate(userId);

    return this.findCartById(cart.id);
  }

  private getOrCreateActiveCart(userId: string) {
    return this.prisma.cart.upsert({
      where: { userId },
      create: {
        userId,
        status: CartStatus.ACTIVE
      },
      update: {
        status: CartStatus.ACTIVE
      },
      select: { id: true }
    });
  }

  private async getActiveCartOrThrow(userId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      select: { id: true, status: true }
    });

    if (!cart || cart.status !== CartStatus.ACTIVE) {
      throw new NotFoundException("Active cart was not found.");
    }

    return cart;
  }

  private calculateCartCount(cartId: string) {
    return this.prisma.cartItem
      .aggregate({
        where: { cartId },
        _sum: { quantity: true }
      })
      .then((result) => result._sum.quantity ?? 0);
  }

  /**
   * Starting a checkout takes its items out of stock. For the buyer who holds them they are still
   * available, so a buyer who comes back from the payment page doesn't find their own cart sold out.
   */
  private async getHeldQuantities(userId: string) {
    const payments = await this.prisma.payment.findMany({
      where: { buyerId: userId, orderId: null, holdStatus: StockHoldStatus.HELD },
      select: { checkoutSnapshot: true }
    });
    const held: HeldQuantities = new Map();

    for (const payment of payments) {
      for (const item of readCheckoutSnapshot(payment.checkoutSnapshot)?.items ?? []) {
        const id = item.variantId ?? item.productId;
        held.set(id, (held.get(id) ?? 0) + item.quantity);
      }
    }

    return held;
  }

  private async findPurchasableProduct({ productId, variantId }: AddCartItemDto, held: HeldQuantities) {
    const found = await this.prisma.product.findFirst({
      where: {
        id: productId,
        status: ProductStatus.APPROVED,
        category: { isActive: true },
        store: {
          status: SellerStatus.APPROVED,
          sellerProfile: { status: SellerStatus.APPROVED }
        }
      },
      select: {
        id: true,
        priceCents: true,
        stockQuantity: true,
        optionNames: true,
        variants: { where: { id: variantId ?? "" }, select: chosenVariantSelect }
      }
    });

    if (!found) {
      throw new NotFoundException("Product was not found or is not available for purchase.");
    }

    const [variant = null] = found.variants;

    if (variantId && !variant) {
      throw new NotFoundException("That option is no longer available. Choose another one.");
    }

    const chosen = withHeldStock(withChosenVariant({ product: found, variant }), held);

    if (chosen.needsChoice) {
      throw new BadRequestException("Choose an option first.");
    }

    if (chosen.product.stockQuantity < 1) {
      throw new ConflictException("Product is out of stock.");
    }

    return chosen;
  }

  private async findOwnedCartItem(cartId: string, itemId: string) {
    const item = await this.prisma.cartItem.findFirst({
      where: {
        id: itemId,
        cartId
      },
      select: {
        id: true,
        variant: { select: chosenVariantSelect },
        product: {
          select: {
            id: true,
            status: true,
            priceCents: true,
            stockQuantity: true,
            optionNames: true,
            category: {
              select: { isActive: true }
            },
            store: {
              select: {
                status: true,
                sellerProfile: {
                  select: { status: true }
                }
              }
            }
          }
        }
      }
    });

    if (!item) {
      throw new NotFoundException("Cart item was not found.");
    }

    return item;
  }

  private async findCartById(cartId: string) {
    const cart = await this.prisma.cart.findUniqueOrThrow({
      where: { id: cartId },
      select: cartSelect
    });
    const held = await this.getHeldQuantities(cart.userId);

    return formatCart({
      ...cart,
      items: cart.items.map((item) => withHeldStock(withChosenVariant(item), held))
    });
  }
}

const cartSelect = {
  id: true,
  userId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  items: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      quantity: true,
      createdAt: true,
      updatedAt: true,
      variant: { select: chosenVariantSelect },
      product: {
        select: {
          id: true,
          title: true,
          slug: true,
          priceCents: true,
          currency: true,
          stockQuantity: true,
          optionNames: true,
          status: true,
          category: {
            select: {
              id: true,
              name: true,
              slug: true,
              isActive: true
            }
          },
          store: {
            select: {
              id: true,
              name: true,
              slug: true,
              status: true,
              sellerProfile: {
                select: {
                  status: true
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
        }
      }
    }
  }
} as const;

type SelectedCart = {
  id: string;
  userId: string;
  status: CartStatus;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    id: string;
    quantity: number;
    createdAt: Date;
    updatedAt: Date;
    variantId: string | null;
    optionLabel: string | null;
    needsChoice: boolean;
    product: {
      id: string;
      title: string;
      slug: string;
      priceCents: number;
      currency: string;
      stockQuantity: number;
      status: ProductStatus;
      category: { id: string; name: string; slug: string; isActive: boolean };
      store: {
        id: string;
        name: string;
        slug: string;
        status: SellerStatus;
        sellerProfile: { status: SellerStatus };
      };
      images: Array<{ id: string; url: string; altText: string | null; sortOrder: number }>;
    };
  }>;
};

/** How many the buyer already holds of each variant, or of each product without options. */
type HeldQuantities = Map<string, number>;
type FormattedCart = ReturnType<typeof formatCart>;

function formatCart(cart: SelectedCart) {
  const recalculatedAt = new Date();
  const items = cart.items.map((item) => {
    const validation = getCartItemValidation(item);
    const unitPriceCents = item.product.priceCents;
    const lineTotalCents = item.quantity * unitPriceCents;

    return {
      id: item.id,
      quantity: item.quantity,
      variantId: item.variantId,
      optionLabel: item.optionLabel,
      lineTotalCents,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      product: {
        id: item.product.id,
        title: item.product.title,
        slug: item.product.slug,
        priceCents: unitPriceCents,
        currency: item.product.currency,
        stockQuantity: item.product.stockQuantity,
        status: item.product.status,
        category: {
          id: item.product.category.id,
          name: item.product.category.name,
          slug: item.product.category.slug
        },
        store: {
          id: item.product.store.id,
          name: item.product.store.name,
          slug: item.product.store.slug
        },
        image: item.product.images[0] ?? null
      },
      pricing: {
        unitPriceCents,
        lineTotalCents,
        currency: item.product.currency,
        recalculatedAt
      },
      stock: {
        requestedQuantity: item.quantity,
        availableQuantity: item.product.stockQuantity,
        isInStock: item.product.stockQuantity > 0,
        hasEnoughStock: item.quantity <= item.product.stockQuantity
      },
      validation
    };
  });
  const subtotalCents = items.reduce((total, item) => total + item.lineTotalCents, 0);
  const totalQuantity = items.reduce((total, item) => total + item.quantity, 0);
  const invalidItemCount = items.filter((item) => !item.validation.isPurchasable).length;
  const hasStockIssues = items.some((item) =>
    item.validation.issues.some((issue) => issue.code === "INSUFFICIENT_STOCK" || issue.code === "OUT_OF_STOCK")
  );

  return {
    id: cart.id,
    userId: cart.userId,
    status: cart.status,
    createdAt: cart.createdAt,
    updatedAt: cart.updatedAt,
    items,
    totals: {
      subtotalCents,
      itemCount: items.length,
      totalQuantity,
      invalidItemCount,
      hasStockIssues,
      currency: items[0]?.product.currency ?? null,
      recalculatedAt
    }
  };
}

function getCartItemValidation(item: SelectedCart["items"][number]) {
  const issues: Array<{ code: string; message: string }> = [];

  if (item.product.status !== ProductStatus.APPROVED) {
    issues.push({
      code: "PRODUCT_UNAVAILABLE",
      message: "Product is no longer approved for purchase."
    });
  }

  if (!item.product.category.isActive) {
    issues.push({
      code: "CATEGORY_INACTIVE",
      message: "Product category is currently inactive."
    });
  }

  if (item.product.store.status !== SellerStatus.APPROVED) {
    issues.push({
      code: "STORE_UNAVAILABLE",
      message: "Store is no longer approved for selling."
    });
  }

  if (item.product.store.sellerProfile.status !== SellerStatus.APPROVED) {
    issues.push({
      code: "SELLER_UNAVAILABLE",
      message: "Seller account is no longer approved."
    });
  }

  if (item.needsChoice) {
    issues.push({
      code: "OPTION_UNAVAILABLE",
      message: "That option is no longer available. Remove it and choose again."
    });
  } else if (item.product.stockQuantity < 1) {
    issues.push({
      code: "OUT_OF_STOCK",
      message: "Product is out of stock."
    });
  } else if (item.quantity > item.product.stockQuantity) {
    issues.push({
      code: "INSUFFICIENT_STOCK",
      message: "Requested quantity exceeds available stock."
    });
  }

  return {
    isPurchasable: issues.length === 0,
    issues
  };
}

function withHeldStock<Line extends { variantId: string | null; product: { id: string; stockQuantity: number } }>(
  line: Line,
  held: HeldQuantities
): Line {
  const { product, variantId } = line;

  return { ...line, product: { ...product, stockQuantity: product.stockQuantity + (held.get(variantId ?? product.id) ?? 0) } };
}

function assertStockAvailable(stockQuantity: number, requestedQuantity: number) {
  if (requestedQuantity < 1) {
    throw new BadRequestException("Quantity must be at least one.");
  }

  if (requestedQuantity > stockQuantity) {
    throw new ConflictException("Requested quantity exceeds available stock.");
  }
}

function assertCartItemStillPurchasable(product: {
  status: ProductStatus;
  stockQuantity: number;
  category: { isActive: boolean };
  store: { status: SellerStatus; sellerProfile: { status: SellerStatus } };
}) {
  if (
    product.status !== ProductStatus.APPROVED ||
    !product.category.isActive ||
    product.store.status !== SellerStatus.APPROVED ||
    product.store.sellerProfile.status !== SellerStatus.APPROVED
  ) {
    throw new ConflictException("Product is no longer available for purchase.");
  }
}
