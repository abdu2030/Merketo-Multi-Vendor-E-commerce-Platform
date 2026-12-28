import { apiRequest } from "./api";

export type DeliveryRate = {
  /** A country's code, a continent or "everywhere-else". The closest one counts. */
  place: string;
  priceCents: number;
  /** Null when delivery there is never free. */
  freeFromCents: number | null;
  /** Working days on the way. */
  minDays: number;
  maxDays: number;
};

export type SellerDelivery = {
  /** Working days until an order leaves the stall. Null until the first save. */
  dispatchDays: number | null;
  rates: DeliveryRate[];
};

export function getSellerDelivery(accessToken: string) {
  return apiRequest<SellerDelivery>("/seller/store/delivery", { token: accessToken });
}

export function saveSellerDelivery(accessToken: string, delivery: SellerDelivery) {
  return apiRequest<SellerDelivery>("/seller/store/delivery", { method: "PUT", token: accessToken, body: JSON.stringify(delivery) });
}
