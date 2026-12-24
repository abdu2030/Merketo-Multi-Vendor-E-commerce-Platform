import { apiRequest } from "./api";
import { requestAsCartOwner } from "./cart-owner";

/** What it costs to have one stall's things sent to a country, and when they arrive. */
export type DeliveryQuote = {
  delivers: boolean;
  priceCents: number;
  /** Spend this much at the stall and delivery is free. */
  freeFromCents: number | null;
  /** Days such as "2026-12-28". They are null while the stall hasn't set its delivery prices. */
  sendBy: string | null;
  arrivesFrom: string | null;
  arrivesTo: string | null;
};

export type CartDelivery = {
  /** The name of the country, or what a saved address says when we don't know it. */
  country: string;
  stalls: (DeliveryQuote & { storeId: string; storeName: string })[];
  totalCents: number;
  /** Without any discount. Null when orders to this country aren't taxed. */
  tax: { basisPoints: number; cents: number } | null;
};

/**
 * For everything in the cart. The country is a code, or the name in a saved address.
 * Doesn't merge a visitor's cart first. That could price things the page doesn't show.
 */
export function getCartDelivery(accessToken: string | null, country: string) {
  const path = `/cart/delivery?deliverTo=${encodeURIComponent(country)}`;

  return accessToken ? apiRequest<CartDelivery>(path, { token: accessToken }) : requestAsCartOwner<CartDelivery>(null, path);
}
