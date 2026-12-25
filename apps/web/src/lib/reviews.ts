import { apiRequest } from "./api";
import { type BuyerOrderDetail, changeOrder, type OrderAccess } from "./orders";

export type ReviewFit = "SMALL" | "AS_EXPECTED" | "LARGE";

export const fitWords: Record<ReviewFit, string> = { SMALL: "Runs small", AS_EXPECTED: "True to size", LARGE: "Runs large" };

export type Review = {
  id: string;
  rating: number;
  comment: string;
  photos: string[];
  fit: ReviewFit | null;
  /** The size that this person usually wears, in their own words. */
  usualSize: string | null;
  /** The option they chose, such as "Blue, EU 42". */
  bought: string | null;
  /** A first name and an initial. */
  name: string;
  createdAt: string;
  /** What the stall says to it. */
  reply: { text: string; writtenAt: string } | null;
};

/** The product is null once it is no longer on sale. */
export type StallReview = Review & { product: { title: string; slug: string } | null };

export type ReviewPage<One extends Review = Review> = { items: One[]; hasMore: boolean };

/** How it fits most people. Null when they don't agree, or when only a few said so. */
export type ProductReviewPage = ReviewPage & { fit: ReviewFit | null };

/** What a buyer wrote, in the order that has the thing. */
export type OwnReview = Review & {
  itemId: string;
  /** Why we took it down. Null while everyone can read it. */
  takenDownFor: string | null;
};

export type NewReview = {
  itemId: string;
  rating: number;
  comment: string;
  fit?: ReviewFit;
  usualSize?: string;
  photoIds: string[];
};

export function getProductReviews(productId: string, page = 1) {
  return apiRequest<ProductReviewPage>(`/products/${encodeURIComponent(productId)}/reviews?page=${page}`);
}

export function getStallReviews(slug: string, page = 1) {
  return apiRequest<ReviewPage<StallReview>>(`/stalls/${encodeURIComponent(slug)}/reviews?page=${page}`);
}

export const addReviewPhoto = (access: OrderAccess, itemId: string, file: string) => changeOrder<{ id: string; url: string }>(access, "reviews/photos", { itemId, file });
export const postReview = (access: OrderAccess, review: NewReview) => changeOrder(access, "reviews", review);

export function deleteReview({ path, token }: OrderAccess, reviewId: string) {
  return apiRequest<BuyerOrderDetail>(`${path}/reviews/${reviewId}`, { method: "DELETE", token });
}
