import { shareOut } from "../checkout/checkout-purchase";
import { isClosed } from "../orders/order-status";
import { leftWithStall, RefundableOrder } from "../refunds/what-is-left";

type SoldOrder = RefundableOrder & { discountCents: number; discountStoreId: string | null; taxBasisPoints: number | null };

const sum = (amounts: number[]) => amounts.reduce((total, cents) => total + cents, 0);

/**
 * What one stall sold in an order: the prices of its things, less its own discount and what went back, without delivery and tax.
 * A discount that the marketplace pays for doesn't make a sale smaller. Null when nothing of it is still sold.
 */
export function soldFor({ discountCents, discountStoreId, taxBasisPoints, ...order }: SoldOrder, storeId: string) {
  const things = order.items.filter((item) => item.storeId === storeId);
  const left = leftWithStall(order, storeId).items;
  const prices = things.map(({ totalCents }) => totalCents);
  const paid = things.map(({ paidCents, totalCents }) => paidCents ?? totalCents);
  // An order doesn't say what its code was for. If it was for free delivery, the buyer still paid the whole price of the things.
  const paidLess = sum(prices) - sum(paid) / (1 + (taxBasisPoints ?? 0) / 10_000);
  const off = shareOut(discountStoreId === storeId && paidLess > discountCents / 2 ? discountCents : 0, prices);

  if (things.every(({ sellerFulfillmentStatus }) => isClosed(sellerFulfillmentStatus))) {
    return null;
  }

  return sum(
    things.map(({ sellerFulfillmentStatus }, index) =>
      isClosed(sellerFulfillmentStatus) ? 0 : Math.round((prices[index] - off[index]) * (paid[index] ? left[index].leftCents / paid[index] : 1))
    )
  );
}
