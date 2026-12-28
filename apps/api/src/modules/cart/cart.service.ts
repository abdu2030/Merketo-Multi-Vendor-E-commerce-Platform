import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { CartStatus, Prisma, ProductStatus, SellerStatus, StockHoldStatus } from "@prisma/client";
import { readCheckoutSnapshot } from "../checkout/checkout-purchase";
import { deliveryTermsSelect, deliveryTotalOf, quoteEachStall } from "../delivery/delivery";
import { findCountry } from "../delivery/places";
import { findDiscount } from "../discounts/discount";
import type { Theirs } from "../orders/order-buyer";
import { PrismaService } from "../prisma/prisma.service";
import { chosenVariantSelect, priceSelect, withChosenVariant } from "../products/product-options";
import { buildPublicVisibilityWhere } from "../products/products.service";
import { StallName, stallNameSelect } from "../stalls/stall-name";
import { findPause, pauseSelect } from "../stalls/stall-pause";
import { findTaxRate, workOutTax } from "../tax/tax";
import { CartCacheService } from "./cart-cache.service";
import { CartOwner, createCartKey, hashCartKey } from "./cart-owner";
import { AddCartItemDto } from "./dto/add-cart-item.dto";
import { BuyAgainDto } from "./dto/buy-again.dto";
import { UpdateCartItemDto } from "./dto/update-cart-item.dto";

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CartCacheService
  ) {}

  async getCart(owner: CartOwner) {
    const cart = await this.findCart(owner);

    return cart ? this.findCartById(cart.id) : formatCart(noCartYet());
  }

  async getCartSummary(owner: CartOwner) {
    if (!("userId" in owner)) {
      return this.getCart(owner);
    }

    const { userId } = owner;
    const cachedSummary = await this.cache.getSummary<FormattedCart>(userId);

    if (cachedSummary) {
      return cachedSummary;
    }

    const summary = await this.getCart(owner);

    await Promise.all([
      this.cache.setSummary(userId, summary),
      this.cache.setCount(userId, summary.totals.totalQuantity)
    ]);

    return summary;
  }

  async getCartCount(owner: CartOwner) {
    const userId = "userId" in owner ? owner.userId : null;
    const cachedCount = userId && (await this.cache.getCount(userId));

    if (typeof cachedCount === "number") {
      return { totalQuantity: cachedCount };
    }

    const cart = await this.findCart(owner);
    const count = cart ? await this.calculateCartCount(cart.id) : 0;

    if (userId) {
      await this.cache.setCount(userId, count);
    }

    return { totalQuantity: count };
  }

  /** What each stall charges to send its part of the cart to a country, when that arrives, and the tax there. */
  async getDelivery(owner: CartOwner, deliverTo: string) {
    const country = findCountry(deliverTo);
    const [items, taxRate] = await Promise.all([
      this.findCart(owner).then((cart) => this.findDeliveredItems(cart)),
      findTaxRate(this.prisma, country)
    ]);
    const stalls = quoteEachStall(items, country);

    return {
      country: country?.name ?? deliverTo,
      stalls,
      totalCents: deliveryTotalOf(stalls),
      tax: workOutTax(taxRate, { items, deliveries: stalls }) ?? null
    };
  }

  /** What a discount code takes off the cart, or an error that says why it can't be used. */
  async getDiscount(owner: CartOwner, typed: string, deliverTo?: string) {
    const cart = await this.findCart(owner);
    const items = await this.findDeliveredItems(cart);
    const user = cart?.userId ? await this.prisma.user.findUnique({ where: { id: cart.userId }, select: { email: true } }) : null;
    const country = deliverTo ? findCountry(deliverTo) : null;
    const deliveries = deliverTo ? quoteEachStall(items, country) : null;
    const { agreed, terms } = await findDiscount(
      this.prisma,
      typed,
      { items, deliveries },
      { userId: cart?.userId, email: user?.email, openCartId: cart?.id }
    );
    const tax = workOutTax(await findTaxRate(this.prisma, country), { items, deliveries: deliveries ?? [], discount: agreed });

    return {
      code: agreed.code,
      kind: agreed.kind,
      amount: terms.amount,
      storeName: terms.store?.name ?? null,
      cents: agreed.cents,
      /** What the tax becomes with this code. */
      tax: tax ?? null
    };
  }

  /** A visitor without a cart gets one here, together with the key that opens it. We show that key only once. */
  async addItem(owner: CartOwner, dto: AddCartItemDto) {
    const ownCart = await this.findCart(owner);
    const { product, variantId } = await this.findPurchasableProduct(dto, await this.getHeldQuantities(ownCart));
    assertStockAvailable(product.stockQuantity, dto.quantity);

    const visitorKey = ownCart ? undefined : createCartKey();
    const cart = ownCart ?? (await this.createVisitorCart(visitorKey!));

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

    await this.forgetCached(cart);

    return { ...(await this.findCartById(cart.id)), visitorKey };
  }

  /**
   * Puts what an order had into the cart, as far as it is still for sale. Whoever does it twice doesn't get
   * everything twice, because this only fills up what the cart has less of.
   */
  async buyAgain(owner: CartOwner, dto: BuyAgainDto) {
    const order = await this.findTheirOrder(owner, dto);
    const ownCart = await this.findCart(owner);
    const { lines, missing } = pickWhatIsLeft(order.items, await this.findForSale(order.items), await this.getHeldQuantities(ownCart));

    if (!lines.length) {
      return { ...(await this.getCart(owner)), visitorKey: undefined, missing };
    }

    const visitorKey = ownCart ? undefined : createCartKey();
    const cart = ownCart ?? (await this.createVisitorCart(visitorKey!));

    await this.prisma.$transaction(async (tx) => {
      // This makes others who change this cart wait their turn.
      await tx.cart.update({ where: { id: cart.id }, data: { updatedAt: new Date() } });

      for (const { productId, quantity, variantId } of lines) {
        const inCart = await tx.cartItem.findFirst({ where: { cartId: cart.id, productId, variantId }, select: { id: true, quantity: true } });

        if (!inCart) {
          await tx.cartItem.create({ data: { cartId: cart.id, productId, variantId, quantity } });
        } else if (inCart.quantity < quantity) {
          await tx.cartItem.update({ where: { id: inCart.id }, data: { quantity } });
        }
      }
    });

    await this.forgetCached(cart);

    return { ...(await this.findCartById(cart.id)), visitorKey, missing };
  }

  async updateItem(owner: CartOwner, itemId: string, dto: UpdateCartItemDto) {
    const cart = await this.getActiveCartOrThrow(owner);
    const [item, held] = await Promise.all([
      this.findOwnedCartItem(cart.id, itemId),
      this.getHeldQuantities(cart)
    ]);
    const { needsChoice, product } = withHeldStock(withChosenVariant(item), held);

    if (needsChoice) {
      throw new ConflictException("That option is no longer available. Remove it and choose again.");
    }

    assertCartItemStillPurchasable(product);

    if (dto.quantity > item.quantity) {
      assertNotPaused(product.store);
    }

    assertStockAvailable(product.stockQuantity, dto.quantity);

    await this.prisma.cartItem.update({
      where: { id: item.id },
      data: { quantity: dto.quantity }
    });
    await this.forgetCached(cart);

    return this.findCartById(cart.id);
  }

  async removeItem(owner: CartOwner, itemId: string) {
    const cart = await this.getActiveCartOrThrow(owner);
    const result = await this.prisma.cartItem.deleteMany({
      where: {
        id: itemId,
        cartId: cart.id
      }
    });

    if (result.count === 0) {
      throw new NotFoundException("Cart item was not found.");
    }

    await this.forgetCached(cart);

    return this.findCartById(cart.id);
  }

  /**
   * For someone who filled a cart and then signed in: everything in it moves to their account's cart.
   * Safe to repeat, because the visitor's cart is gone after the first time.
   */
  async mergeVisitorCart(userId: string, visitorKey: string | null) {
    const owner = { userId };

    if (!visitorKey) {
      return this.getCart(owner);
    }

    const cart = await this.findAccountCart(userId);

    await this.prisma.$transaction(async (tx) => {
      // This makes anyone else who changes one of these carts wait their turn.
      await tx.cart.update({ where: { id: cart.id }, data: { updatedAt: new Date() } });
      const [visitorCart] = await tx.cart.updateManyAndReturn({
        where: { visitorKeyHash: hashCartKey(visitorKey) },
        data: { updatedAt: new Date() },
        select: { id: true }
      });

      if (!visitorCart) {
        return;
      }

      // A payment page that is still open keeps working, and paying takes the items out of the account's cart.
      // The order stays a visitor's, with emails to the address they gave: on a shared computer, someone else
      // may be the one who is paying.
      await tx.payment.updateMany({ where: { cartId: visitorCart.id, orderId: null }, data: { cartId: cart.id } });
      await moveItems(tx, visitorCart.id, cart.id, await this.getHeldQuantities(cart, tx));
      await tx.cart.delete({ where: { id: visitorCart.id } });
    });

    await this.forgetCached(cart);

    return this.getCart(owner);
  }

  async clearCart(owner: CartOwner) {
    const cart = await this.getActiveCartOrThrow(owner);

    await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    await this.forgetCached(cart);

    return this.findCartById(cart.id);
  }

  /** An account always has a cart. Visitors have none until they add something, so that looking around stores nothing. */
  private async findDeliveredItems(cart: CartRef | null) {
    const items = cart
      ? await this.prisma.cartItem.findMany({ where: { cartId: cart.id }, orderBy: { createdAt: "asc" }, select: deliveredItemSelect })
      : [];

    return items.map(withChosenVariant);
  }

  private async findCart(owner: CartOwner): Promise<CartRef | null> {
    if ("userId" in owner) {
      return this.findAccountCart(owner.userId);
    }

    return owner.visitorKey
      ? this.prisma.cart.findUnique({ where: { visitorKeyHash: hashCartKey(owner.visitorKey) }, select: cartRefSelect })
      : null;
  }

  private findAccountCart(userId: string): Promise<CartRef> {
    return this.prisma.cart.upsert({
      where: { userId },
      create: { userId, status: CartStatus.ACTIVE },
      update: { status: CartStatus.ACTIVE },
      select: cartRefSelect
    });
  }

  private createVisitorCart(key: string): Promise<CartRef> {
    return this.prisma.cart.create({ data: { visitorKeyHash: hashCartKey(key) }, select: cartRefSelect });
  }

  private async getActiveCartOrThrow(owner: CartOwner) {
    const cart = "userId" in owner
      ? await this.prisma.cart.findUnique({ where: { userId: owner.userId, status: CartStatus.ACTIVE }, select: cartRefSelect })
      : await this.findCart(owner);

    if (!cart) {
      throw new NotFoundException("Active cart was not found.");
    }

    return cart;
  }

  /** Only accounts' carts are cached. */
  private async forgetCached({ userId }: CartRef) {
    if (userId) {
      await this.cache.invalidate(userId);
    }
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
  private async getHeldQuantities(cart: CartRef | null, client: Prisma.TransactionClient = this.prisma) {
    const held: HeldQuantities = new Map();

    if (!cart) {
      return held;
    }

    const payments = await client.payment.findMany({
      where: {
        ...paymentsForCart(cart),
        orderId: null,
        holdStatus: StockHoldStatus.HELD
      },
      select: { checkoutSnapshot: true }
    });

    for (const payment of payments) {
      for (const item of readCheckoutSnapshot(payment.checkoutSnapshot)?.items ?? []) {
        const id = item.variantId ?? item.productId;
        held.set(id, (held.get(id) ?? 0) + item.quantity);
      }
    }

    return held;
  }

  private async findTheirOrder(owner: CartOwner, { linkKey, orderId }: BuyAgainDto) {
    const theirs: Theirs | null = orderId && "userId" in owner ? { id: orderId, buyerId: owner.userId } : linkKey ? { linkKey } : null;
    // Without this, asking for no order in particular would find anyone's.
    const order = theirs && (await this.prisma.order.findFirst({ where: theirs, select: { items: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: orderedItemSelect } } }));

    if (!order) {
      throw new NotFoundException("Order was not found.");
    }

    return order;
  }

  private async findForSale(items: { productId: string }[]) {
    const products = await this.prisma.product.findMany({
      where: { id: { in: items.map(({ productId }) => productId) }, ...forSale },
      select: { ...buyableSelect, variants: { select: chosenVariantSelect } }
    });

    return new Map(products.map((product) => [product.id, product]));
  }

  private async findPurchasableProduct({ productId, variantId }: AddCartItemDto, held: HeldQuantities) {
    const found = await this.prisma.product.findFirst({
      where: { id: productId, ...forSale },
      select: { ...buyableSelect, variants: { where: { id: variantId ?? "" }, select: chosenVariantSelect } }
    });

    if (!found) {
      throw new NotFoundException("Product was not found or is not available for purchase.");
    }

    assertNotPaused(found.store);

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
        quantity: true,
        variant: { select: chosenVariantSelect },
        product: {
          select: {
            id: true,
            status: true,
            ...priceSelect,
            stockQuantity: true,
            optionNames: true,
            category: {
              select: { isActive: true }
            },
            store: {
              select: {
                name: true,
                ...pauseSelect,
                openedAt: true,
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
    const held = await this.getHeldQuantities(cart);

    return formatCart({
      ...cart,
      items: cart.items.map((item) => withHeldStock(withChosenVariant(item), held))
    });
  }
}

const deliveredItemSelect = {
  quantity: true,
  variant: { select: chosenVariantSelect },
  product: {
    select: {
      ...priceSelect,
      stockQuantity: true,
      optionNames: true,
      store: { select: { id: true, name: true, ...deliveryTermsSelect } }
    }
  }
} as const;

const cartRefSelect = { id: true, userId: true } as const;

const forSale = buildPublicVisibilityWhere();

const buyableSelect = { id: true, ...priceSelect, stockQuantity: true, optionNames: true, store: { select: { name: true, ...pauseSelect } } } as const;

const orderedItemSelect = { id: true, productId: true, variantId: true, optionLabel: true, quantity: true } as const;

const cartSelect = {
  ...cartRefSelect,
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
          ...priceSelect,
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
              ...stallNameSelect,
              ...pauseSelect,
              openedAt: true,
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

type CartRef = { id: string; userId: string | null };

type SelectedCart = {
  id: string | null;
  userId: string | null;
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
      /** What it cost before the sale. */
      oldPriceCents: number | null;
      currency: string;
      stockQuantity: number;
      status: ProductStatus;
      category: { id: string; name: string; slug: string; isActive: boolean };
      store: StallName & {
        id: string;
        pausedAt: Date | null;
        reopensOn: Date | null;
        openedAt: Date | null;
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

type OrderedItem = Prisma.OrderItemGetPayload<{ select: typeof orderedItemSelect }>;
type Buyable = Prisma.ProductGetPayload<{ select: typeof buyableSelect }> & { variants: Prisma.ProductVariantGetPayload<{ select: typeof chosenVariantSelect }>[] };

/** Why something from an order isn't in the cart again, or not as many of it. CHOICE means that it has options now, and PAUSED that its stall is on a break. */
type Missing = { itemId: string; reason: "GONE" | "PAUSED" | "CHOICE" | "SOLD_OUT" | "FEWER"; available: number };

/** What can go into the cart again. The same thing twice in an old order becomes one line. */
function pickWhatIsLeft(items: OrderedItem[], products: Map<string, Buyable>, held: HeldQuantities) {
  const lines = new Map<string, { productId: string; variantId: string | null; quantity: number }>();
  const missing: Missing[] = [];

  for (const { id: itemId, optionLabel, productId, quantity, variantId } of items) {
    const product = products.get(productId);
    const variant = product?.variants.find(({ id }) => id === variantId) ?? null;

    // The seller took away the option they had, so no other one takes its place.
    if (!product || (optionLabel && !variant)) {
      missing.push({ itemId, reason: "GONE", available: 0 });
      continue;
    }

    if (findPause(product.store)) {
      missing.push({ itemId, reason: "PAUSED", available: 0 });
      continue;
    }

    const chosen = withHeldStock(withChosenVariant({ product, variant }), held);

    if (chosen.needsChoice) {
      missing.push({ itemId, reason: "CHOICE", available: 0 });
      continue;
    }

    const key = variant?.id ?? productId;
    const taken = lines.get(key)?.quantity ?? 0;
    const available = Math.max(0, Math.min(quantity, chosen.product.stockQuantity - taken));

    if (available < quantity) {
      missing.push({ itemId, reason: available ? "FEWER" : "SOLD_OUT", available });
    }

    if (available) {
      lines.set(key, { productId, variantId: chosen.variantId, quantity: taken + available });
    }
  }

  return { lines: [...lines.values()], missing };
}

/** Payments from before we wrote down their cart only say whose they are. */
function paymentsForCart({ id, userId }: { id: string; userId: string | null }): Prisma.PaymentWhereInput {
  return userId ? { OR: [{ cartId: id }, { buyerId: userId }] } : { cartId: id };
}

/** Adds up what is in both carts, but never to more than there is to buy. */
async function moveItems(tx: Prisma.TransactionClient, fromCartId: string, toCartId: string, held: HeldQuantities) {
  const items = await tx.cartItem.findMany({
    where: { cartId: fromCartId },
    select: {
      id: true,
      productId: true,
      variantId: true,
      quantity: true,
      product: { select: { stockQuantity: true } },
      variant: { select: { stockQuantity: true } }
    }
  });

  for (const { id, product, productId, quantity, variant, variantId } of items) {
    const same = await tx.cartItem.findFirst({
      where: { cartId: toCartId, productId, variantId },
      select: { id: true, quantity: true }
    });

    if (same) {
      const available = (variant ?? product).stockQuantity + (held.get(variantId ?? productId) ?? 0);
      const both = Math.min(same.quantity + quantity, available);

      await tx.cartItem.update({ where: { id: same.id }, data: { quantity: Math.max(same.quantity, both) } });
    } else {
      await tx.cartItem.update({ where: { id }, data: { cartId: toCartId } });
    }
  }
}

function noCartYet(): SelectedCart {
  const now = new Date();

  return { id: null, userId: null, status: CartStatus.ACTIVE, createdAt: now, updatedAt: now, items: [] };
}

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
          slug: item.product.store.slug,
          awningColor: item.product.store.awningColor,
          pause: findPause(item.product.store)
        },
        image: item.product.images[0] ?? null
      },
      pricing: {
        unitPriceCents,
        oldUnitPriceCents: item.product.oldPriceCents,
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

  if (item.product.store.status !== SellerStatus.APPROVED || item.product.store.openedAt === null) {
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

  if (findPause(item.product.store)) {
    issues.push({
      code: "STALL_PAUSED",
      message: "This stall is taking a break."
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

function assertNotPaused(store: Buyable["store"]) {
  if (findPause(store)) {
    throw new ConflictException(`${store.name} is taking a break, so you can’t buy this right now.`);
  }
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
  store: { openedAt: Date | null; status: SellerStatus; sellerProfile: { status: SellerStatus } };
}) {
  if (
    product.status !== ProductStatus.APPROVED ||
    !product.category.isActive ||
    product.store.status !== SellerStatus.APPROVED ||
    product.store.openedAt === null ||
    product.store.sellerProfile.status !== SellerStatus.APPROVED
  ) {
    throw new ConflictException("Product is no longer available for purchase.");
  }
}
