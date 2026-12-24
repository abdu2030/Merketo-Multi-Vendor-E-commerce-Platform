import { OrderStatus, Prisma, RefundStatus } from "@prisma/client";
import { isClosed } from "../orders/order-status";
import { hasLeftStall } from "../orders/parcel-steps";

/** What each side sees of a refund. */
export const refundSelect = {
  id: true,
  storeId: true,
  decidedBy: true,
  reason: true,
  amountCents: true,
  status: true,
  createdAt: true,
  sentAt: true
} as const;

export type RefundRecord = Prisma.RefundGetPayload<{ select: typeof refundSelect }>;

/** Stripe has said no a few times, so trying again most likely doesn't help. */
export const keepsFailing = { status: RefundStatus.OWED, attempts: { gte: 3 } } satisfies Prisma.RefundWhereInput;

/** Refunds that a person has to look at: a bank refused one, or Stripe keeps saying no. */
export const stuckRefund = {
  OR: [{ status: RefundStatus.FAILED }, keepsFailing]
} satisfies Prisma.RefundWhereInput;

/** What is needed to work out how much a buyer can still get back. */
export const refundableSelect = {
  deliveries: { select: { storeId: true, priceCents: true, paidCents: true } },
  items: { select: { id: true, storeId: true, totalCents: true, paidCents: true, sellerFulfillmentStatus: true } },
  payment: { select: { status: true, amountCents: true, currency: true } },
  refunds: { orderBy: { createdAt: "asc" }, select: { ...refundSelect, lines: { select: { orderItemId: true, amountCents: true } } } }
} as const;

export type RefundableOrder = {
  deliveries: { storeId: string; priceCents: number; paidCents: number | null }[];
  items: { id: string; storeId: string; totalCents: number; paidCents: number | null; sellerFulfillmentStatus: OrderStatus }[];
  refunds: { storeId: string; amountCents: number; lines: { orderItemId: string | null; amountCents: number }[] }[];
};

const sum = (amounts: number[]) => amounts.reduce((total, cents) => total + cents, 0);

/**
 * What the buyer paid one stall and didn't get back yet, for each thing and for its delivery.
 * A refund that the bank refused still counts, because the buyer gets that money another way.
 */
export function leftWithStall({ deliveries, items, refunds }: RefundableOrder, storeId: string) {
  const lines = refunds.filter((refund) => refund.storeId === storeId).flatMap((refund) => refund.lines);
  const givenBack = (itemId: string | null) => sum(lines.filter(({ orderItemId }) => orderItemId === itemId).map(({ amountCents }) => amountCents));
  const delivery = deliveries.find((one) => one.storeId === storeId);
  // Orders from before we kept what was paid had no discount and no tax, so there the price says it.
  const left = items
    .filter((item) => item.storeId === storeId)
    .map(({ id, paidCents, sellerFulfillmentStatus, totalCents }) => ({ id, status: sellerFulfillmentStatus, leftCents: (paidCents ?? totalCents) - givenBack(id) }));
  const deliveryLeftCents = delivery ? (delivery.paidCents ?? delivery.priceCents) - givenBack(null) : 0;

  return { items: left, deliveryLeftCents, leftCents: sum(left.map(({ leftCents }) => leftCents)) + deliveryLeftCents };
}

/** The same, for the page where a seller or an administrator chooses what to give back. */
export function describeLeft(order: RefundableOrder, storeId: string) {
  const { deliveryLeftCents, items, leftCents } = leftWithStall(order, storeId);

  return { totalCents: leftCents, deliveryCents: deliveryLeftCents, items: items.map(({ id, leftCents: amountCents }) => ({ itemId: id, amountCents })) };
}

/** What a buyer who changes their mind gets back from one stall: everything it hasn't sent. Null when it is too late. */
export function cancellableAt(order: RefundableOrder, storeId: string) {
  const { deliveryLeftCents, items } = leftWithStall(order, storeId);
  const unsent = items.filter(({ status }) => !isClosed(status) && !hasLeftStall(status));

  if (!unsent.length) {
    return null;
  }

  // The stall has paid for delivery once it has sent anything.
  const hasSent = items.some(({ status }) => hasLeftStall(status) || status === OrderStatus.REFUNDED);
  const deliveryCents = hasSent ? 0 : deliveryLeftCents;

  return {
    items: unsent.map(({ id, leftCents }) => ({ itemId: id, amountCents: leftCents })),
    deliveryCents,
    amountCents: sum(unsent.map(({ leftCents }) => leftCents)) + deliveryCents
  };
}
