import { apiRequest, orNull } from "./api";
import type { HomeStall } from "./home-page";

export type StallDetail = {
  id: string;
  name: string;
  slug: string;
  description: string;
  /** Null until the seller writes more than the description. */
  story: string | null;
  photoUrl: string | null;
  deliveryNote: string | null;
  returnsNote: string | null;
  openedAt: string;
  averageRating: number;
  reviewCount: number;
  /** The categories this stall has something in. */
  categories: { name: string; slug: string }[];
};

export type StallReview = {
  id: string;
  rating: number;
  comment: string;
  images: string[];
  createdAt: string;
  buyer: { fullName: string };
  /** Null once the product is no longer on sale. */
  product: { title: string; slug: string } | null;
};

export type StallReviewPage = { items: StallReview[]; hasMore: boolean };

/** Null when there is no such stall, or it isn't open. */
export function getStall(slug: string) {
  return orNull(apiRequest<StallDetail>(`/stalls/${encodeURIComponent(slug)}`));
}

export function getStallReviews(slug: string, page = 1) {
  return apiRequest<StallReviewPage>(`/stalls/${encodeURIComponent(slug)}/reviews?page=${page}`);
}

export function getStalls(page = 1) {
  return apiRequest<{ items: HomeStall[]; meta: { page: number; total: number; totalPages: number } }>(`/stalls?page=${page}`);
}
