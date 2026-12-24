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
