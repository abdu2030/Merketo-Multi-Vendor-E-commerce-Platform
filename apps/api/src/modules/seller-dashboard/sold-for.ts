import { isClosed } from "../orders/order-status";
import { KeepableOrder, keptBy } from "../payouts/balance";

/** What one stall sold in an order, less what went back: without delivery and tax, and before our fee. Null when nothing of it is still sold. */
export function soldFor(order: KeepableOrder, storeId: string) {
  const isStillSold = order.items.some((item) => item.storeId === storeId && !isClosed(item.sellerFulfillmentStatus));

  return isStillSold ? keptBy(order, storeId).itemsCents : null;
}
