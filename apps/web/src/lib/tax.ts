import { apiRequest } from "./api";

export type TaxRate = {
  /** A country's code. */
  country: string;
  /** Hundredths of a percent: 1550 is 15.5%. */
  basisPoints: number;
  /** Whether the price of delivery is taxed as well. */
  onDelivery: boolean;
};

type TaxRates = { rates: TaxRate[] };

export function getTaxRates(accessToken: string) {
  return apiRequest<TaxRates>("/admin/tax", { token: accessToken });
}

/** Replaces the whole list. Refused when it isn't what it was in `from`, because someone else changed it. */
export function saveTaxRates(accessToken: string, from: TaxRate[], rates: TaxRate[]) {
  return apiRequest<TaxRates>("/admin/tax", { method: "PUT", token: accessToken, body: JSON.stringify({ from, rates }) });
}
