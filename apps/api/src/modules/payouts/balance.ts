import { OrderStatus, Prisma } from "@prisma/client";
import { isClosed } from "../orders/order-status";
import { leftWithStall, RefundableOrder, refundableSelect } from "../refunds/what-is-left";

/** What is needed to work out what a stall keeps of an order. */
export const keepableSelect = {
  deliveries: { select: { ...refundableSelect.deliveries.select, earnedCents: true } },
  items: { select: { ...refundableSelect.items.select, soldCents: true, feeCents: true } },
  refunds: refundableSelect.refunds
} as const satisfies Prisma.OrderSelect;

export type KeepableOrder = {
  deliveries: (RefundableOrder["deliveries"][number] & { earnedCents: number | null })[];
  items: (RefundableOrder["items"][number] & { soldCents: number | null; feeCents: number | null })[];
  refunds: RefundableOrder["refunds"];
};

/** The fee comes off the rest. In a line about money that went back, all three are below zero. */
export type Earned = { itemsCents: number; deliveryCents: number; feeCents: number };

const sum = (amounts: number[]) => amounts.reduce((total, cents) => total + cents, 0);

export const amountOf = ({ deliveryCents, feeCents, itemsCents }: Earned) => itemsCents + deliveryCents - feeCents;

export function addUp(lines: Earned[]): Earned {
  return {
    itemsCents: sum(lines.map(({ itemsCents }) => itemsCents)),
    deliveryCents: sum(lines.map(({ deliveryCents }) => deliveryCents)),
    feeCents: sum(lines.map(({ feeCents }) => feeCents))
  };
}

/**
 * What a stall keeps of an order after what went back to the buyer. When the buyer gets a part of their money back,
 * the stall gives up the same part of what it sold the thing for, and we give up that part of our fee.
 */
export function keptBy(order: KeepableOrder, storeId: string): Earned {
  const left = leftWithStall(order, storeId);
  const things = order.items.filter((item) => item.storeId === storeId);
  const delivery = order.deliveries.find((one) => one.storeId === storeId);
  // The buyer may have paid nothing for it, because the marketplace did.
  const part = (leftCents: number, paidCents: number) => (paidCents ? leftCents / paidCents : 1);
  const items = things.map(({ feeCents, id, paidCents, sellerFulfillmentStatus, soldCents, totalCents }) => {
    const { leftCents } = left.items.find((item) => item.id === id)!;
    const kept = isClosed(sellerFulfillmentStatus) ? 0 : part(leftCents, paidCents ?? totalCents);

    // Orders from before we saved what a stall sold it for had no discount, so there the price says it.
    return { itemsCents: Math.round((soldCents ?? totalCents) * kept), feeCents: Math.round((feeCents ?? 0) * kept), deliveryCents: 0 };
  });
  const sendsNothing = things.every(({ sellerFulfillmentStatus }) => sellerFulfillmentStatus === OrderStatus.CANCELLED);

  return {
    ...addUp(items),
    deliveryCents: delivery && !sendsNothing ? Math.round((delivery.earnedCents ?? 0) * part(left.deliveryLeftCents, delivery.paidCents ?? delivery.priceCents)) : 0
  };
}

/**
 * Writes down how much more or less each stall is owed for an order: after a sale all of it, and after a refund what it lost.
 * Lines are never changed, so what was in a payout stays as it was. The order has to be locked, or two changes at once would count double.
 */
export async function keepBalance(tx: Prisma.TransactionClient, orderId: string) {
  const { balanceLines, ...order } = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { ...keepableSelect, balanceLines: { select: { storeId: true, itemsCents: true, deliveryCents: true, feeCents: true } } }
  });

  // Nobody agreed on a fee for orders from before payouts. Those stay as they were arranged.
  if (order.items.some(({ soldCents }) => soldCents === null)) {
    return;
  }

  for (const storeId of new Set(order.items.map((item) => item.storeId))) {
    const kept = keptBy(order, storeId);
    const before = addUp(balanceLines.filter((line) => line.storeId === storeId));
    const change = { itemsCents: kept.itemsCents - before.itemsCents, deliveryCents: kept.deliveryCents - before.deliveryCents, feeCents: kept.feeCents - before.feeCents };

    if (Object.values(change).some((cents) => cents !== 0)) {
      await tx.balanceLine.create({ data: { storeId, orderId, ...change } });
    }
  }
}
