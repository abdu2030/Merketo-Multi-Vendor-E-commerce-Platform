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

/** A review of something from your own stall. */
export type SellerReview = Review & { product: { title: string } };

export type SellerReviewPage = ReviewPage<SellerReview> & {
  /** How many wait for a reply. */
  unanswered: number;
};

export type ReportReason = "FAKE" | "RUDE" | "PRIVATE_DETAILS" | "NOT_ABOUT_IT" | "OTHER";

export const reportReasons: Record<ReportReason, string> = {
  FAKE: "It’s fake, or someone paid for it",
  RUDE: "It’s rude or hateful",
  PRIVATE_DETAILS: "It has someone’s private details",
  NOT_ABOUT_IT: "It’s not about this product",
  OTHER: "Another reason"
};

/** A review for an administrator, with the reports that nobody decided about yet. */
export type AdminReview = Review & {
  /** Null for reviews from before they belonged to an order. */
  orderId: string | null;
  product: { title: string };
  store: { name: string; slug: string };
  reports: { reason: ReportReason; note: string | null; createdAt: string }[];
  /** Null while everyone can read it. */
  takenDownFor: string | null;
};

export type ReviewDecision = "KEEP" | "TAKE_DOWN" | "REMOVE_REPLY" | "PUT_BACK";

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

export function getSellerReviews(token: string | null, page: number, onlyUnanswered: boolean) {
  return apiRequest<SellerReviewPage>(`/seller/reviews?page=${page}${onlyUnanswered ? "&show=unanswered" : ""}`, { token });
}

export const replyToReview = (token: string, reviewId: string, text: string) =>
  apiRequest<void>(`/seller/reviews/${reviewId}/reply`, { method: "POST", token, body: JSON.stringify({ text }) });

export const removeReply = (token: string, reviewId: string) => apiRequest<void>(`/seller/reviews/${reviewId}/reply`, { method: "DELETE", token });

/** Someone without an account can report one too. */
export const reportReview = (token: string | null, reviewId: string, report: { reason: ReportReason; note?: string }) =>
  apiRequest<void>(`/reviews/${reviewId}/reports`, { method: "POST", token, body: JSON.stringify(report) });

/** With `only`, the one review with that id. */
export function getAdminReviews(token: string | null, page: number, takenDown: boolean, only?: string) {
  return apiRequest<ReviewPage<AdminReview>>(`/admin/reviews?page=${page}${takenDown ? "&show=taken-down" : ""}${only ? `&id=${encodeURIComponent(only)}` : ""}`, { token });
}

export const decideReview = (token: string, reviewId: string, decision: ReviewDecision, reason?: string) =>
  apiRequest<void>(`/admin/reviews/${reviewId}/decision`, { method: "POST", token, body: JSON.stringify({ decision, reason }) });

export function deleteReview({ path, token }: OrderAccess, reviewId: string) {
  return apiRequest<BuyerOrderDetail>(`${path}/reviews/${reviewId}`, { method: "DELETE", token });
}
