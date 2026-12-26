import { apiRequest } from "./api";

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

/** Something that a seller can give a sale price, or that has one. */
export type SaleProduct = {
  id: string;
  title: string;
  imageUrl: string | null;
  isInShop: boolean;
  currency: string;
  /** What it costs without a sale. With options, the cheapest and the dearest choice. */
  priceCents: number;
  highestCents: number;
  sale: OwnSale | null;
  /** Until when a sale has to wait, because the old price next to it must be a real one. Null when it can start now. */
  wait: { until: string; why: string } | null;
};

export type SaleTerms = { priceCents: number; startsOn: string | null; endsOn: string };

const PATH = "/seller/store/sale-prices";

export function getSalePrices(accessToken: string) {
  return apiRequest<SaleProduct[]>(PATH, { token: accessToken });
}

/** Starts a sale, or changes the one there is. Answers with the whole list, like the others here. */
export function setSalePrice(accessToken: string, productId: string, terms: SaleTerms) {
  return apiRequest<SaleProduct[]>(`${PATH}/${productId}`, { method: "PUT", token: accessToken, body: JSON.stringify(terms) });
}

export function endSale(accessToken: string, productId: string) {
  return apiRequest<SaleProduct[]>(`${PATH}/${productId}`, { method: "DELETE", token: accessToken });
}
