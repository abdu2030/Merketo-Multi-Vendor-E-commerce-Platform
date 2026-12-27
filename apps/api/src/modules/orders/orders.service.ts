import { Injectable, NotFoundException } from "@nestjs/common";
import { OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { toDay } from "../delivery/delivery";
import { expectArrival } from "../delivery/expect-arrival";
import { PrismaService } from "../prisma/prisma.service";
import { cancellableAt, RefundableOrder, refundableSelect, RefundRecord } from "../refunds/what-is-left";
import { describeReturn } from "../returns/describe-return";
import { returnableAt, ReturnRecord, returnsSelect } from "../returns/what-can-come-back";
import { describeWriting, ownReviewSelect, stallOf, writtenBy } from "../reviews/what-to-review";
import { StallName, stallNameSelect } from "../stalls/stall-name";
import { trackingPage } from "./couriers";
import { contactSelect } from "./order-buyer";
import { hasLeftStall, StepDates, stepDatesSelect } from "./parcel-steps";

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async listBuyerOrders(buyerId: string) {
    const orders = await this.prisma.order.findMany({
      where: { buyerId },
      orderBy: { placedAt: "desc" },
      select: orderListSelect
    });

    return {
      orders: orders.map(formatOrderListItem),
      total: orders.length
    };
  }

  async getBuyerOrder(buyerId: string, id: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, buyerId },
      select: { ...orderDetailSelect, contactName: true, buyer: { select: { email: true, fullName: true } } }
    });

    if (!order) {
      throw new NotFoundException("Order was not found.");
    }

    // Older orders don't have the name they were placed under.
    return this.describeForBuyer(order, { email: order.buyer?.email ?? "", name: order.contactName ?? order.buyer?.fullName ?? null }, true);
  }

  /** For someone who bought without an account. The key comes from the link in their email. */
  async getVisitorOrder(linkKey: string) {
    const order = await this.prisma.order.findUnique({ where: { linkKey }, select: { ...orderDetailSelect, ...contactSelect } });

    if (!order) {
      throw new NotFoundException("Order was not found.");
    }

    return this.describeForBuyer(order, { email: order.contactEmail ?? "", name: order.contactName }, false);
  }

  /** Adds their name for the receipt, their conversations with the stalls, and what they wrote or can still write about these things. */
  private async describeForBuyer(order: OrderDetailRecord, { email, name }: { email: string; name: string | null }, hasAccount: boolean) {
    const [reviews, ownStall, chats] = await Promise.all([
      this.prisma.review.findMany({ where: { ...writtenBy(email), productId: { in: order.items.map(({ productId }) => productId) } }, select: ownReviewSelect }),
      this.prisma.store.findFirst({ where: stallOf(email), select: { id: true } }),
      this.prisma.chat.findMany({ where: { orderId: order.id }, select: { id: true, storeId: true } })
    ]);

    return { ...formatOrderDetail(order), buyerName: name, chats, ...describeWriting(order.items, reviews, { hasAccount, ownStoreId: ownStall?.id }) };
  }
}

/** Everything in an order is saved at the same moment, so the time alone doesn't keep things in their place. */
const inOrder: Prisma.OrderItemOrderByWithRelationInput[] = [{ createdAt: "asc" }, { id: "asc" }];

const orderListSelect = {
  id: true,
  orderNumber: true,
  status: true,
  subtotalCents: true,
  shippingCents: true,
  taxCents: true,
  discountCents: true,
  totalCents: true,
  placedAt: true,
  createdAt: true,
  items: {
    orderBy: inOrder,
    take: 3,
    select: {
      id: true,
      productTitle: true,
      productImage: true,
      quantity: true,
      totalCents: true,
      store: {
        select: {
          id: true,
          name: true,
          slug: true
        }
      }
    }
  },
  _count: {
    select: { items: true }
  },
  payment: {
    select: {
      id: true,
      provider: true,
      status: true,
      amountCents: true,
      currency: true,
      createdAt: true
    }
  }
} as const;

export const orderDetailSelect = {
  id: true,
  orderNumber: true,
  status: true,
  subtotalCents: true,
  shippingCents: true,
  taxCents: true,
  discountCents: true,
  discountCode: true,
  taxBasisPoints: true,
  totalCents: true,
  shippingAddress: true,
  deliveries: { select: { ...refundableSelect.deliveries.select, sendBy: true, arrivesFrom: true, arrivesTo: true } },
  refunds: refundableSelect.refunds,
  returns: returnsSelect,
  placedAt: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: { items: true }
  },
  items: {
    orderBy: inOrder,
    select: {
      ...refundableSelect.items.select,
      productId: true,
      productTitle: true,
      optionLabel: true,
      productImage: true,
      unitPriceCents: true,
      quantity: true,
      courier: true,
      trackingNumber: true,
      ...stepDatesSelect,
      buyerGotItAt: true,
      product: {
        select: {
          id: true,
          slug: true,
          status: true
        }
      },
      store: {
        select: {
          id: true,
          ...stallNameSelect
        }
      }
    }
  },
  payment: {
    select: {
      id: true,
      provider: true,
      amountCents: true,
      currency: true,
      status: true,
      createdAt: true,
      updatedAt: true
    }
  }
} as const;

type OrderListRecord = {
  id: string;
  orderNumber: string;
  status: string;
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  totalCents: number;
  placedAt: Date;
  createdAt: Date;
  items: Array<{
    id: string;
    productTitle: string;
    productImage: string | null;
    quantity: number;
    totalCents: number;
    store: { id: string; name: string; slug: string };
  }>;
  _count: { items: number };
  payment: {
    id: string;
    provider: string;
    status: string;
    amountCents: number;
    currency: string;
    createdAt: Date;
  } | null;
};

export type OrderDetailRecord = Omit<OrderListRecord, "items"> & {
  discountCode: string | null;
  taxBasisPoints: number | null;
  shippingAddress: unknown;
  refunds: (RefundRecord & RefundableOrder["refunds"][number])[];
  returns: ReturnRecord[];
  deliveries: { storeId: string; priceCents: number; paidCents: number | null; sendBy: Date; arrivesFrom: Date; arrivesTo: Date }[];
  updatedAt: Date;
  items: Array<StepDates & {
    buyerGotItAt: Date | null;
    id: string;
    productId: string;
    productTitle: string;
    optionLabel: string | null;
    productImage: string | null;
    unitPriceCents: number;
    quantity: number;
    storeId: string;
    totalCents: number;
    paidCents: number | null;
    sellerFulfillmentStatus: OrderStatus;
    courier: string | null;
    trackingNumber: string | null;
    product: { id: string; slug: string; status: string };
    store: StallName & { id: string };
  }>;
  payment: {
    id: string;
    provider: string;
    amountCents: number;
    currency: string;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  } | null;
};

function formatOrderListItem(order: OrderListRecord) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    totals: formatTotals(order),
    placedAt: order.placedAt,
    createdAt: order.createdAt,
    itemCount: order._count.items,
    previewItems: order.items,
    payment: order.payment
  };
}

export function formatOrderDetail(order: OrderDetailRecord) {
  const { country } = (order.shippingAddress ?? {}) as { country?: unknown };
  const isPaid = order.payment?.status === PaymentStatus.PAID;

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    totals: formatTotals(order),
    discountCode: order.discountCode,
    taxBasisPoints: order.taxBasisPoints,
    shippingAddress: order.shippingAddress,
    // Only from stalls that had set their delivery prices.
    deliveries: order.deliveries.map(({ arrivesFrom, arrivesTo, priceCents, sendBy, storeId }) => ({
      storeId,
      priceCents,
      sendBy: toDay(sendBy),
      arrivesFrom: toDay(arrivesFrom),
      arrivesTo: toDay(arrivesTo)
    })),
    placedAt: order.placedAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    /** Everything that goes back to the buyer, the oldest first. */
    refunds: order.refunds.map(({ lines: _lines, ...refund }) => refund),
    /** The stalls that haven't sent everything yet, and what the buyer gets back when they cancel there. */
    cancellable: isPaid ? listCancellable(order) : [],
    /** What the buyer gives back, or asked to. The oldest first. */
    returns: order.returns.map((one) => describeReturn(one, order, country)),
    /** What the buyer can still return to each stall, and what they get back for it. */
    returnable: isPaid ? listReturnable(order) : [],
    items: order.items.map(({ buyerGotItAt: _buyerGotItAt, paidCents: _paidCents, storeId, ...item }) => ({
      ...item,
      /** When it should be there, now that it has left. Later than promised when it left late. */
      expected: item.sentAt ? describeArrival(item.sentAt, order.deliveries.find((delivery) => delivery.storeId === storeId)) : null,
      trackingPage: hasLeftStall(item.sellerFulfillmentStatus) ? trackingPage(item.courier, item.trackingNumber, country) : null
    })),
    itemCount: order.items.length,
    payment: order.payment
  };
}

function describeArrival(sentAt: Date, promise?: OrderDetailRecord["deliveries"][number]) {
  const { from, to } = expectArrival(sentAt, promise);

  return promise ? { from: toDay(from), to: toDay(to), isLate: to > promise.arrivesTo } : null;
}

const listStalls = (order: OrderDetailRecord) => [...new Set(order.items.map(({ storeId }) => storeId))];

function listReturnable(order: OrderDetailRecord) {
  return listStalls(order).flatMap((storeId) => {
    const offer = returnableAt(order, storeId);

    return offer ? { storeId, ...offer } : [];
  });
}

function listCancellable(order: OrderDetailRecord) {
  return listStalls(order).flatMap((storeId) => {
    const choice = cancellableAt(order, storeId);

    return choice ? { storeId, amountCents: choice.amountCents, itemIds: choice.items.map(({ itemId }) => itemId) } : [];
  });
}

function formatTotals(order: {
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  totalCents: number;
  payment: { currency: string } | null;
}) {
  return {
    subtotalCents: order.subtotalCents,
    shippingCents: order.shippingCents,
    taxCents: order.taxCents,
    discountCents: order.discountCents,
    totalCents: order.totalCents,
    currency: order.payment?.currency ?? "USD"
  };
}
