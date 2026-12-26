/** What something costs now. Without a sale, there is no old price. */
export type Reduced = {
  priceCents: number;
  /** What it cost before the sale. Also null for a size or colour that is newer than that. */
  oldPriceCents: number | null;
  /** The last day of the sale, such as "2027-01-03". */
  saleEndsOn: string | null;
};

/** "20% off", never rounded up. With several prices, the cheapest choice has the most off. */
export function describeSaving({ oldPriceCents, priceCents }: Pick<Reduced, "oldPriceCents" | "priceCents">, hasSeveralPrices = false) {
  const percent = oldPriceCents ? Math.floor(((oldPriceCents - priceCents) * 100) / oldPriceCents) : 0;

  return percent ? `${hasSeveralPrices ? "Up to " : ""}${percent}% off` : null;
}

/** What a seller has planned, or what goes on now. Days look like "2027-01-03". */
export type OwnSale = { priceCents: number; startsOn: string; endsOn: string; isOn: boolean };
