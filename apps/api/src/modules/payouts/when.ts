import { OrderStatus, Prisma, RefundDecider, ReturnStatus } from "@prisma/client";
import { toDay } from "../delivery/delivery";
import { expectArrival } from "../delivery/expect-arrival";
import { isClosed } from "../orders/order-status";
import { hasLeftStall } from "../orders/parcel-steps";
import { isWaiting } from "../returns/what-can-come-back";

const DAY = 86_400_000;
const FRIDAY = 5;
/** Time for the buyer to look at it. What goes back later comes off the next payout. The web app says the same number in lib/payouts.ts. */
export const DAYS_AFTER_ARRIVAL = 7;

/** The first Friday from this day on, both such as "2027-01-01". Every day here is counted in UTC, so that all servers agree. */
export function fridayFrom(day: string) {
  const date = new Date(day);

  return toDay(new Date(date.getTime() + ((FRIDAY - date.getUTCDay() + 7) % 7) * DAY));
}

export const nextFriday = (now: Date) => fridayFrom(toDay(new Date(now.getTime() + DAY)));
/** Today, when it is Friday. */
export const lastFriday = (now: Date) => fridayFrom(toDay(new Date(now.getTime() - 6 * DAY)));

/** What is needed to work out when a stall gets its money for an order. */
export const waitingSelect = (storeId: string) =>
  ({
    placedAt: true,
    items: { where: { storeId }, select: { sellerFulfillmentStatus: true, sentAt: true, deliveredAt: true, buyerGotItAt: true } },
    deliveries: { where: { storeId }, select: { sendBy: true, arrivesFrom: true, arrivesTo: true } },
    returns: { where: { storeId }, select: { answeredBy: true, helpAskedAt: true, status: true } },
    balanceLines: { where: { storeId }, orderBy: { createdAt: "asc" }, select: { id: true, itemsCents: true, deliveryCents: true, feeCents: true, payoutId: true } }
  }) as const satisfies Prisma.OrderSelect;

type WaitingOrder = Prisma.OrderGetPayload<{ select: ReturnType<typeof waitingSelect> }>;

/** What has to happen before anyone knows on which day the money comes. */
export type WaitsFor = "SENDING" | "RETURN";

/** From which day the money for an order can be paid out. It is all one stall's part of the order, because it sends one parcel. */
export function readyFrom({ balanceLines, deliveries: [delivery], items, placedAt, returns }: WaitingOrder): { day: string } | { waitsFor: WaitsFor } {
  const open = items.filter(({ sellerFulfillmentStatus }) => !isClosed(sellerFulfillmentStatus));

  // The stall has the money for this already, so a refund comes off the first payout after it. And without anything left, nothing changes any more.
  if (!open.length || balanceLines.some(({ payoutId }) => payoutId)) {
    return { day: toDay(placedAt) };
  }

  if (returns.some(isUndecided)) {
    return { waitsFor: "RETURN" };
  }

  if (!open.every(({ sellerFulfillmentStatus }) => hasLeftStall(sellerFulfillmentStatus))) {
    return { waitsFor: "SENDING" };
  }

  const arrivals = open.map(({ buyerGotItAt, deliveredAt, sellerFulfillmentStatus, sentAt }) => {
    const { from, to } = expectArrival(sentAt ?? placedAt, delivery);
    const isThere = sellerFulfillmentStatus === OrderStatus.DELIVERED && deliveredAt;

    // The stall itself says when it arrived, so that can't be before the first day that it can be there.
    // When nobody told us that it arrived, the buyer can say after the last day that it never came.
    const arrivedBy = isThere ? Math.max(deliveredAt.getTime(), from.getTime()) : to.getTime();

    // The buyer missed it, and then had it. They have as long as anyone else to say that something is wrong with it.
    return Math.max(arrivedBy, buyerGotItAt?.getTime() ?? 0);
  });

  return { day: toDay(new Date(Math.max(...arrivals) + DAYS_AFTER_ARRIVAL * DAY)) };
}

/** The buyer may still get money back: the stall hasn't answered, or the buyer asked us to look at its answer. */
export function isUndecided({ answeredBy, helpAskedAt, status }: WaitingOrder["returns"][number]) {
  return isWaiting(status) || (helpAskedAt !== null && answeredBy === RefundDecider.SELLER && status !== ReturnStatus.WITHDRAWN);
}
