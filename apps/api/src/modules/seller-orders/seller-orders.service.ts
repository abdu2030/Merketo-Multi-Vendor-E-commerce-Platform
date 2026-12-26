import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { OrderStatus, SellerStatus } from "@prisma/client";
import { createHash } from "node:crypto";
import { toDay } from "../delivery/delivery";
import { EmailQueueService } from "../jobs/email-queue.service";
import { courierNames, readCourier, trackingPage } from "../orders/couriers";
import { buyerOf, contactSelect } from "../orders/order-buyer";
import { isClosed, lockOrder, statusOfOrder } from "../orders/order-status";
import { hasLeftStall, moveParcel, StepDates, stepDatesSelect } from "../orders/parcel-steps";
import { checkStaysSent } from "../returns/stays-sent";
import { PrismaService } from "../prisma/prisma.service";
import { nameWithOption } from "../products/product-options";
import { describeLeft, RefundableOrder, refundableSelect, RefundRecord } from "../refunds/what-is-left";
import { UpdateSellerOrderFulfillmentDto } from "./dto/update-seller-order-fulfillment.dto";

type SellerOrderFilters = {
  status?: OrderStatus;
};

const sellerManagedStatuses = new Set<OrderStatus>([
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED
]);

const movingItemSelect = {
  id: true,
  orderId: true,
  productId: true,
  variantId: true,
  quantity: true,
  sellerFulfillmentStatus: true,
  courier: true,
  trackingNumber: true,
  ...stepDatesSelect
} as const;

@Injectable()
export class SellerOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailQueue: EmailQueueService
  ) {}

  async getAll(userId: string, filters: SellerOrderFilters) {
    const store = await this.findApprovedStore(userId);
    const status = normalizeOptionalStatus(filters.status);
    const items = await this.prisma.orderItem.findMany({
      where: {
        storeId: store.id,
        ...(status ? { sellerFulfillmentStatus: status } : {})
      },
      orderBy: [{ order: { placedAt: "desc" } }, { createdAt: "desc" }, { id: "asc" }],
      select: sellerOrderItemListSelect
    });
    const totalCents = items.reduce((sum, item) => sum + item.totalCents, 0);
    const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
    const orderIds = new Set(items.map((item) => item.order.id));

    return {
      store: {
        id: store.id,
        name: store.name,
        slug: store.slug
      },
      items: items.map(formatSellerOrderItem),
      /** The couriers whose parcels a buyer can follow from the order. */
      couriers: courierNames,
      metrics: {
        orderItems: items.length,
        orders: orderIds.size,
        totalQuantity,
        totalCents,
        currency: items[0]?.order.payment?.currency ?? "USD"
      }
    };
  }

  async getOne(userId: string, itemId: string) {
    const store = await this.findApprovedStore(userId);
    const item = await this.prisma.orderItem.findFirst({
      where: {
        id: itemId,
        storeId: store.id
      },
      select: sellerOrderItemDetailSelect
    });

    if (!item) {
      throw new NotFoundException("Seller order item was not found.");
    }

    return formatSellerOrderItemDetail(item);
  }

  async updateFulfillment(userId: string, itemId: string, dto: UpdateSellerOrderFulfillmentDto) {
    if (!sellerManagedStatuses.has(dto.status)) {
      throw new BadRequestException("Sellers can set paid, processing, shipped or delivered. To cancel something, give the buyer their money back.");
    }

    // Something that is still at the stall has no courier yet.
    const trackingNumber = hasLeftStall(dto.status) ? normalizeTrackingNumber(dto.trackingNumber) : null;
    const courier = hasLeftStall(dto.status) ? readCourier(dto.courier) : null;

    if (dto.status === OrderStatus.SHIPPED && !trackingNumber) {
      throw new BadRequestException("Tracking number is required when marking an item as shipped.");
    }

    const store = await this.findApprovedStore(userId);
    const found = await this.prisma.orderItem.findFirst({
      where: {
        id: itemId,
        storeId: store.id
      },
      select: movingItemSelect
    });

    if (!found) {
      throw new NotFoundException("Seller order item was not found.");
    }

    const { deliverTo, existingItem, linkKey, updatedItem } = await this.prisma.$transaction(async (tx) => {
      // The buyer can cancel at this very moment, so look again once nobody else can change it.
      await lockOrder(tx, found.orderId);
      const existingItem = await tx.orderItem.findUniqueOrThrow({ where: { id: itemId }, select: movingItemSelect });

      if (isClosed(existingItem.sellerFulfillmentStatus)) {
        throw new ConflictException("This was cancelled or refunded, so please don’t send it.");
      }

      await checkStaysSent(tx, [itemId], dto.status);
      await tx.orderItem.update({
        where: { id: itemId },
        data: {
          ...moveParcel(existingItem.sellerFulfillmentStatus, dto.status, existingItem),
          sellerFulfillmentStatus: dto.status,
          courier,
          trackingNumber
        }
      });

      const items = await tx.orderItem.findMany({ where: { orderId: existingItem.orderId }, select: { sellerFulfillmentStatus: true } });
      const nextOrderStatus = statusOfOrder(items.map(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus));

      await tx.order.update({
        where: { id: existingItem.orderId },
        data: { status: nextOrderStatus }
      });

      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: "SELLER_ORDER_FULFILLMENT_UPDATED",
          entity: "OrderItem",
          entityId: itemId,
          metadata: {
            orderId: existingItem.orderId,
            storeId: store.id,
            status: {
              from: existingItem.sellerFulfillmentStatus,
              to: dto.status
            },
            courier: {
              from: existingItem.courier,
              to: courier
            },
            trackingNumber: {
              from: existingItem.trackingNumber,
              to: trackingNumber
            }
          }
        }
      });

      const updatedItem = await tx.orderItem.findUniqueOrThrow({
        where: { id: itemId },
        select: sellerOrderItemDetailSelect
      });

      return { deliverTo: readDeliveryAddress(updatedItem.order.shippingAddress).country, existingItem, linkKey: updatedItem.order.linkKey, updatedItem: formatSellerOrderItemDetail(updatedItem) };
    });

    const shippingDetailsChanged =
      existingItem.sellerFulfillmentStatus !== dto.status ||
      existingItem.courier !== courier ||
      existingItem.trackingNumber !== trackingNumber;

    if (
      shippingDetailsChanged &&
      (dto.status === OrderStatus.SHIPPED || dto.status === OrderStatus.DELIVERED)
    ) {
      // The queue drops an id it has already seen. With the time in it, changing something back sends an email too.
      const changeDigest = createHash("sha256")
        .update(`${dto.status}|${trackingNumber ?? ""}|${courier ?? ""}|${updatedItem.updatedAt.toISOString()}`)
        .digest("hex")
        .slice(0, 16);

      await this.emailQueue.enqueue(`shipping-update-${itemId}-${changeDigest}`, {
        kind: "shipping-update",
        to: updatedItem.buyer.email,
        recipientName: updatedItem.buyer.fullName,
        orderId: updatedItem.order.id,
        linkKey: linkKey ?? undefined,
        orderNumber: updatedItem.order.orderNumber,
        productTitle: nameWithOption(updatedItem.productTitle, updatedItem.optionLabel),
        status: dto.status,
        courier: courier ?? undefined,
        trackingNumber: trackingNumber ?? undefined,
        trackingPage: trackingPage(courier, trackingNumber, deliverTo) ?? undefined
      });
    }

    return updatedItem;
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
      throw new ForbiddenException("Seller store must be approved before viewing orders.");
    }

    return sellerProfile.store;
  }
}

const statusesOnTheWay = new Set<OrderStatus>([OrderStatus.PAID, OrderStatus.PROCESSING, OrderStatus.SHIPPED]);

/** What the whole order has once, however many of its things come from this stall. */
const oncePerOrderSelect = {
  chats: { select: { id: true, storeId: true } },
  deliveries: { select: { ...refundableSelect.deliveries.select, sendBy: true } },
  items: refundableSelect.items,
  refunds: refundableSelect.refunds,
  discountCents: true,
  discountCode: true,
  discountStoreId: true
} as const;

const sellerOrderItemListSelect = {
  id: true,
  storeId: true,
  productId: true,
  productTitle: true,
  optionLabel: true,
  productImage: true,
  unitPriceCents: true,
  quantity: true,
  totalCents: true,
  sellerFulfillmentStatus: true,
  courier: true,
  trackingNumber: true,
  ...stepDatesSelect,
  createdAt: true,
  updatedAt: true,
  product: {
    select: {
      id: true,
      slug: true,
      status: true
    }
  },
  order: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
      shippingAddress: true,
      placedAt: true,
      ...oncePerOrderSelect,
      ...contactSelect,
      buyer: {
        select: {
          id: true,
          fullName: true,
          email: true
        }
      },
      payment: {
        select: {
          id: true,
          status: true,
          amountCents: true,
          currency: true,
          provider: true
        }
      }
    }
  }
} as const;

const sellerOrderItemDetailSelect = {
  ...sellerOrderItemListSelect,
  store: {
    select: {
      id: true,
      name: true,
      slug: true
    }
  },
  order: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
      shippingAddress: true,
      placedAt: true,
      ...oncePerOrderSelect,
      linkKey: true,
      ...contactSelect,
      buyer: {
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true
        }
      },
      payment: {
        select: {
          id: true,
          status: true,
          amountCents: true,
          currency: true,
          provider: true,
          createdAt: true
        }
      }
    }
  }
} as const;

type SellerOrderItemListRecord = StepDates & {
  id: string;
  storeId: string;
  productId: string;
  productTitle: string;
  optionLabel: string | null;
  productImage: string | null;
  unitPriceCents: number;
  quantity: number;
  totalCents: number;
  sellerFulfillmentStatus: OrderStatus;
  courier: string | null;
  trackingNumber: string | null;
  createdAt: Date;
  updatedAt: Date;
  product: { id: string; slug: string; status: string };
  order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    shippingAddress: unknown;
    placedAt: Date;
    chats: { id: string; storeId: string }[];
    deliveries: { storeId: string; priceCents: number; paidCents: number | null; sendBy: Date }[];
    items: RefundableOrder["items"];
    refunds: (RefundRecord & RefundableOrder["refunds"][number])[];
    discountCents: number;
    discountCode: string | null;
    discountStoreId: string | null;
    contactName: string | null;
    contactEmail: string | null;
    buyer: { id: string; fullName: string; email: string } | null;
    payment: {
      id: string;
      status: string;
      amountCents: number;
      currency: string;
      provider: string;
    } | null;
  };
};

type SellerOrderItemDetailRecord = SellerOrderItemListRecord & {
  store: { id: string; name: string; slug: string };
  order: SellerOrderItemListRecord["order"] & {
    linkKey: string | null;
    buyer: { id: string; fullName: string; email: string; phone: string | null } | null;
    payment: (NonNullable<SellerOrderItemListRecord["order"]["payment"]> & {
      createdAt: Date;
    }) | null;
  };
};

function formatSellerOrderItem(item: SellerOrderItemListRecord) {
  // An order can have things from other stalls, and what those charge is not this seller's business.
  const delivery = item.order.deliveries.find(({ storeId }) => storeId === item.storeId);
  const { discountCents, discountCode, discountStoreId } = item.order;

  return {
    id: item.id,
    productId: item.productId,
    productTitle: item.productTitle,
    optionLabel: item.optionLabel,
    productImage: item.productImage,
    unitPriceCents: item.unitPriceCents,
    quantity: item.quantity,
    totalCents: item.totalCents,
    sellerFulfillmentStatus: item.sellerFulfillmentStatus,
    courier: item.courier,
    trackingNumber: item.trackingNumber,
    packingAt: item.packingAt,
    sentAt: item.sentAt,
    deliveredAt: item.deliveredAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    product: item.product,
    order: {
      id: item.order.id,
      orderNumber: item.order.orderNumber,
      status: item.order.status,
      placedAt: item.order.placedAt
    },
    /** Paid once for everything this stall sends with the order. Null when the stall had no delivery prices yet. */
    delivery: delivery ? { priceCents: delivery.priceCents, sendBy: toDay(delivery.sendBy) } : null,
    /** What the buyer paid this stall and still can get back, with their discount and tax counted in. */
    left: describeLeft(item.order, item.storeId),
    /** What this stall's buyer already got back, or is owed. */
    refunds: item.order.refunds.filter(({ storeId }) => storeId === item.storeId).map(({ lines: _lines, storeId: _storeId, ...refund }) => refund),
    /** What the stall's own code took off the order, once for all of it. */
    discount: discountCode && discountStoreId === item.storeId ? { cents: discountCents, code: discountCode } : null,
    buyer: buyerOf(item.order),
    /** What they wrote to each other about the order. */
    chatId: item.order.chats.find(({ storeId }) => storeId === item.storeId)?.id ?? null,
    /** Only until the parcel has arrived. After that, a list of old orders has no use for where people live. */
    shippingAddress: statusesOnTheWay.has(item.sellerFulfillmentStatus) ? readDeliveryAddress(item.order.shippingAddress) : null,
    payment: item.order.payment
  };
}

/** What a courier needs. What the buyer calls the address is left out. */
function readDeliveryAddress(saved: unknown) {
  const { city, country, line1, line2, phone, postalCode, state } = (saved ?? {}) as Partial<Record<string, string | null>>;

  return { line1: line1 ?? null, line2: line2 ?? null, city: city ?? null, state: state ?? null, postalCode: postalCode ?? null, country: country ?? null, phone: phone ?? null };
}

function formatSellerOrderItemDetail(item: SellerOrderItemDetailRecord) {
  return {
    ...formatSellerOrderItem(item),
    store: item.store,
    buyer: buyerOf(item.order),
    payment: item.order.payment
  };
}

function normalizeOptionalStatus(status?: OrderStatus) {
  if (!status) {
    return undefined;
  }

  if (!Object.values(OrderStatus).includes(status)) {
    throw new BadRequestException("Invalid fulfillment status filter.");
  }

  return status;
}

function normalizeTrackingNumber(value?: string) {
  const normalized = value?.trim() ?? "";

  return normalized || null;
}
