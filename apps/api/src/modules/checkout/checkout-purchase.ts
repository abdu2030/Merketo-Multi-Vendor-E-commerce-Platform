import { Prisma, StockHoldStatus } from "@prisma/client";
import { returnStock, StockItem } from "../products/product-stock";

// Stripe requires a payment page to stay open for at least 30 minutes. The extra minute keeps the
// request valid when our clock and Stripe's differ slightly.
export const CHECKOUT_HOLD_MS = 31 * 60_000;

export type PurchasedItem = StockItem & {
  storeId: string;
  title: string;
  /** What the buyer chose, in words. Missing from checkouts saved before products had options. */
  optionLabel?: string | null;
  image: string | null;
  unitPriceCents: number;
};

/** What we know about someone who pays without an account. */
export type VisitorContact = { email: string; fullName: string };

/** Exactly what a buyer agreed to pay for. Orders are built from this, never from the live cart. */
export type CheckoutSnapshot = {
  cartId: string;
  currency: string;
  items: PurchasedItem[];
  shippingAddress: Prisma.InputJsonObject;
  contact?: VisitorContact;
};

export function readCheckoutSnapshot(value: Prisma.JsonValue): CheckoutSnapshot | null {
  return value as CheckoutSnapshot | null;
}

export function totalCentsOf(items: PurchasedItem[]) {
  return items.reduce((total, item) => total + item.unitPriceCents * item.quantity, 0);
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

  if (released.count === 1) {
    await returnStock(tx, readCheckoutSnapshot(payment.checkoutSnapshot)?.items ?? []);
  }
}
