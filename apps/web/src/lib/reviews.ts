import { apiRequest } from "./api";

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

export type CreateReviewInput = {
  rating: number;
  comment: string;
  images?: string[];
};

export function getProductReviews(productId: string, page = 1) {
  return apiRequest<ProductReviewPage>(`/products/${encodeURIComponent(productId)}/reviews?page=${page}`);
}

export function getStallReviews(slug: string, page = 1) {
  return apiRequest<ReviewPage<StallReview>>(`/stalls/${encodeURIComponent(slug)}/reviews?page=${page}`);
}

export function createProductReview(accessToken: string, productId: string, input: CreateReviewInput) {
  return apiRequest<{ id: string }>(`/products/${encodeURIComponent(productId)}/reviews`, {
    method: "POST",
    token: accessToken,
    body: JSON.stringify(input)
  });
}
