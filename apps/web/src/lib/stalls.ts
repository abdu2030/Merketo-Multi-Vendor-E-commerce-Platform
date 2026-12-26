import { apiRequest, orNull } from "./api";
import type { DeliveryQuote } from "./delivery";
import type { HomeStall } from "./home-page";
import type { NamedStall, StallPause } from "./named-stall";

export type StallDetail = NamedStall & {
  id: string;
  pause: StallPause | null;
  description: string;
  /** Null until the seller writes more than the description. */
  story: string | null;
  photoUrl: string | null;
  deliveryNote: string | null;
  returnsNote: string | null;
  /** Working days until an order leaves the stall. Null until the seller sets delivery prices. */
  dispatchDays: number | null;
  delivery: DeliveryQuote;
  openedAt: string;
  averageRating: number;
  reviewCount: number;
  /** The categories this stall has something in. */
  categories: { name: string; slug: string }[];
};

/** Null when there is no such stall, or it isn't open. */
export function getStall(slug: string, deliverTo: string) {
  return orNull(apiRequest<StallDetail>(`/stalls/${encodeURIComponent(slug)}?deliverTo=${deliverTo}`));
}

export function getStalls(page = 1) {
  return apiRequest<{ items: HomeStall[]; meta: { page: number; total: number; totalPages: number } }>(`/stalls?page=${page}`);
}
