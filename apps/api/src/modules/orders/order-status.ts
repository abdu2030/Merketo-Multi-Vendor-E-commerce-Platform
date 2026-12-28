import { OrderStatus, Prisma } from "@prisma/client";
import { hasLeftStall } from "./parcel-steps";

/** Nothing more happens to it: it isn't sent, or the money went back. */
export function isClosed(status: OrderStatus) {
  return status === OrderStatus.CANCELLED || status === OrderStatus.REFUNDED;
}

/** What the whole order is, going by the things in it that are still on. */
export function statusOfOrder(statuses: OrderStatus[]) {
  const open = statuses.filter((status) => !isClosed(status));

  if (statuses.length > 0 && !open.length) {
    return statuses.every((status) => status === OrderStatus.CANCELLED) ? OrderStatus.CANCELLED : OrderStatus.REFUNDED;
  }

  if (open.length > 0 && open.every((status) => status === OrderStatus.DELIVERED)) {
    return OrderStatus.DELIVERED;
  }

  if (open.some((status) => status === OrderStatus.SHIPPED)) {
    return OrderStatus.SHIPPED;
  }

  return open.some((status) => status === OrderStatus.PROCESSING) ? OrderStatus.PROCESSING : OrderStatus.PAID;
}

/** What something becomes once all its money went back. What was never sent is cancelled. */
export function closedStatus(status: OrderStatus) {
  return hasLeftStall(status) ? OrderStatus.REFUNDED : OrderStatus.CANCELLED;
}

/** Makes everyone else who changes this order wait, so that nobody decides on something that just changed. */
export async function lockOrder(tx: Prisma.TransactionClient, orderId: string) {
  await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${orderId} FOR UPDATE`;
}
