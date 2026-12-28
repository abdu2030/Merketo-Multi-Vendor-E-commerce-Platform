import { apiRequest } from "./api";
import { requestAsCartOwner } from "./cart-owner";
import { formatMoney } from "./format";

export type DiscountKind = "PERCENT" | "AMOUNT" | "FREE_DELIVERY";

/** What a code takes off the cart. */
export type CartDiscount = {
  code: string;
  kind: DiscountKind;
  /** The percentage, or the amount in cents. */
  amount: number;
  /** The stall whose things it counts for. Null when it counts for everything. */
  storeName: string | null;
  /** 0 for free delivery, as long as we don't know where the order goes. */
  cents: number;
  /** What the tax becomes with this code. */
  tax: { basisPoints: number; cents: number } | null;
};

/** Fails with a reason to show when the code can't be used. Like `getCartDelivery`, this never merges a visitor's cart. */
export function getCartDiscount(accessToken: string | null, code: string, country: string | null) {
  const path = `/cart/discount?${new URLSearchParams({ code, ...(country ? { deliverTo: country } : {}) })}`;

  return accessToken ? apiRequest<CartDiscount>(path, { token: accessToken }) : requestAsCartOwner<CartDiscount>(null, path);
}

/** "10% off", "$5.00 off" or "Free delivery" */
export function describeDiscount({ amount, kind }: { amount: number; kind: DiscountKind }) {
  if (kind === "FREE_DELIVERY") {
    return "Free delivery";
  }

  return `${kind === "PERCENT" ? `${amount}%` : formatMoney(amount, "USD")} off`;
}

/** People type codes with small letters and spaces too. */
export function tidyCode(typed: string) {
  return typed.replace(/\s/g, "").toUpperCase();
}
