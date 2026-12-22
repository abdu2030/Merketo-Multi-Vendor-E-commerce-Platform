import { Prisma, StockHoldStatus } from "@prisma/client";

// Stripe requires a payment page to stay open for at least 30 minutes. The extra minute keeps the
// request valid when our clock and Stripe's differ slightly.
export const CHECKOUT_HOLD_MS = 31 * 60_000;

export type PurchasedItem = {
  productId: string;
  storeId: string;
  title: string;
  image: string | null;
  unitPriceCents: number;
  quantity: number;
};

/** Exactly what a buyer agreed to pay for. Orders are built from this, never from the live cart. */
export type CheckoutSnapshot = {
  cartId: string;
  currency: string;
  items: PurchasedItem[];
  shippingAddress: Prisma.InputJsonObject;
};

export function readCheckoutSnapshot(value: Prisma.JsonValue): CheckoutSnapshot | null {
  return value as CheckoutSnapshot | null;
}

export function totalCentsOf(items: PurchasedItem[]) {
  return items.reduce((total, item) => total + item.unitPriceCents * item.quantity, 0);
}

/** Takes every item out of stock and returns the first one that has run out, if any. Roll back when it does. */
export async function takeStock(tx: Prisma.TransactionClient, items: PurchasedItem[]) {
  for (const item of inLockOrder(items)) {
    const taken = await tx.product.updateMany({
      where: { id: item.productId, stockQuantity: { gte: item.quantity } },
      data: { stockQuantity: { decrement: item.quantity } }
    });

    if (taken.count !== 1) {
      return item;
    }
  }

  return null;
}

/** Puts held items back on sale. Safe to call repeatedly: only the call that ends the hold returns stock. */
export async function releaseHeldStock(
  tx: Prisma.TransactionClient,
  payment: { id: string; checkoutSnapshot: Prisma.JsonValue }
) {
  const released = await tx.payment.updateMany({
    where: { id: payment.id, holdStatus: StockHoldStatus.HELD },
    data: { holdStatus: StockHoldStatus.RELEASED }
  });

  if (released.count !== 1) {
    return;
  }

  for (const item of inLockOrder(readCheckoutSnapshot(payment.checkoutSnapshot)?.items ?? [])) {
    await tx.product.updateMany({
      where: { id: item.productId },
      data: { stockQuantity: { increment: item.quantity } }
    });
  }
}

// Updating products in the same order everywhere stops two checkouts from deadlocking each other.
function inLockOrder(items: PurchasedItem[]) {
  return [...items].sort((a, b) => (a.productId < b.productId ? -1 : 1));
}
