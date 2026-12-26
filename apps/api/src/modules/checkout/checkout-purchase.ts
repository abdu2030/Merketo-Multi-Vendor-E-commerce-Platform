import { DiscountKind, Prisma, StockHoldStatus } from "@prisma/client";
import { addWorkingDays, countWorkingDays, deliveryTotalOf, StallDelivery } from "../delivery/delivery";
import { AgreedDiscount } from "../discounts/discount";
import { returnStock, StockItem } from "../products/product-stock";
import { AgreedTax } from "../tax/tax";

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

/** What a buyer was promised about one stall's parcel. Days look like "2026-12-28". */
export type AgreedDelivery = { storeId: string; priceCents: number; sendBy: string; arrivesFrom: string; arrivesTo: string };

/** Exactly what a buyer agreed to pay for. Orders are built from this, never from the live cart. */
export type CheckoutSnapshot = {
  cartId: string;
  currency: string;
  items: PurchasedItem[];
  /** Without the stalls that hadn't set delivery prices. Missing from checkouts saved before any could. */
  deliveries?: AgreedDelivery[];
  discount?: AgreedDiscount;
  tax?: AgreedTax & { onDelivery?: boolean };
  shippingAddress: Prisma.InputJsonObject;
  contact?: VisitorContact;
};

export function readCheckoutSnapshot(value: Prisma.JsonValue): CheckoutSnapshot | null {
  return value as CheckoutSnapshot | null;
}

/** What is asked for when checkout starts, and what the order says after paying. */
export function priceOf({ deliveries = [], discount, items, tax }: CheckoutSnapshot) {
  const subtotalCents = items.reduce((total, item) => total + item.unitPriceCents * item.quantity, 0);
  const shippingCents = deliveryTotalOf(deliveries);
  const discountCents = discount?.cents ?? 0;
  const taxCents = tax?.cents ?? 0;

  return { subtotalCents, shippingCents, discountCents, taxCents, totalCents: subtotalCents + shippingCents - discountCents + taxCents };
}

/** What is left of the price of each item and each delivery once the discount is taken off. */
function lessDiscount({ deliveries = [], discount, items }: Pick<CheckoutSnapshot, "deliveries" | "discount" | "items">) {
  const isOffDelivery = discount?.kind === DiscountKind.FREE_DELIVERY;
  const takeOff = (things: { cents: number; storeId: string }[], isDiscounted: boolean) => {
    const off = shareOut(isDiscounted ? (discount?.cents ?? 0) : 0, things.map(({ cents, storeId }) => (!discount?.storeId || discount.storeId === storeId ? cents : 0)));

    return things.map(({ cents }, index) => cents - off[index]);
  };

  return {
    items: takeOff(items.map(({ quantity, storeId, unitPriceCents }) => ({ cents: unitPriceCents * quantity, storeId })), !isOffDelivery),
    deliveries: takeOff(deliveries.map(({ priceCents, storeId }) => ({ cents: priceCents, storeId })), isOffDelivery)
  };
}

/**
 * What the buyer pays for each item and each delivery: after a discount, and with tax. Together they are the total, to the cent.
 * This is what someone gets back for it.
 */
export function paidForEach(purchase: CheckoutSnapshot) {
  const { deliveries, items } = lessDiscount(purchase);
  const taxCents = shareOut(purchase.tax?.cents ?? 0, [...items, ...(purchase.tax?.onDelivery ? deliveries : [])]);

  return {
    items: items.map((cents, index) => cents + taxCents[index]),
    deliveries: deliveries.map((cents, index) => cents + (taxCents[items.length + index] ?? 0))
  };
}

/** What a stall gets for each item and each delivery, before our fee. It pays for its own discount, and never for one of the marketplace. The tax isn't for the stall. */
export function soldForEach({ discount, ...purchase }: CheckoutSnapshot) {
  return lessDiscount({ ...purchase, discount: discount?.storeId ? discount : undefined });
}

/** Shares an amount in proportion. The cents that rounding leaves over go where it took the most, so nothing is lost. */
export function shareOut(cents: number, weights: number[]) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const exact = weights.map((weight) => (total ? (cents * weight) / total : 0));
  const shares = exact.map(Math.floor);
  const leftOver = total ? cents - shares.reduce((sum, share) => sum + share, 0) : 0;
  const byLoss = exact.map((_, index) => index).sort((a, b) => exact[b] - shares[b] - (exact[a] - shares[a]) || a - b);

  for (const index of byLoss.slice(0, leftOver)) {
    shares[index] += 1;
  }

  return shares;
}

/** Leaves out stalls that promise nothing and charge nothing, because they haven't set their delivery prices. */
export function agreeOnDeliveries(quotes: StallDelivery[]): AgreedDelivery[] {
  return quotes.flatMap(({ arrivesFrom, arrivesTo, priceCents, sendBy, storeId }) =>
    sendBy && arrivesFrom && arrivesTo ? [{ storeId, priceCents, sendBy, arrivesFrom, arrivesTo }] : []
  );
}

/**
 * A bank transfer can arrive days after the payment page was closed, and the stall only starts packing then.
 * Its days move along, and its price stays as agreed.
 */
export function promiseFromPayment(deliveries: AgreedDelivery[], openedAt: Date, paidAt = new Date()) {
  const isLate = paidAt.getTime() - openedAt.getTime() > CHECKOUT_HOLD_MS;
  const wait = isLate ? countWorkingDays(openedAt, paidAt) : 0;
  const move = (day: string) => addWorkingDays(new Date(day), wait);

  return deliveries.map(({ arrivesFrom, arrivesTo, priceCents, sendBy, storeId }) => ({
    storeId,
    priceCents,
    sendBy: move(sendBy),
    arrivesFrom: move(arrivesFrom),
    arrivesTo: move(arrivesTo)
  }));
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
