"use client";

import { type ReactNode, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { ReportReview } from "@/components/reviews/report-review";
import { ReviewCard } from "@/components/reviews/review-card";
import Link from "@/components/ui/link";
import { Notice } from "@/components/ui/states";
import { useFirstNew } from "@/components/ui/use-first-new";
import { formatCount, messageFrom } from "@/lib/format";
import { getProductReviews, getStallReviews, Review, ReviewPage, StallReview } from "@/lib/reviews";

/** The newest reviews of a product, or of everything a stall has sold. `first` is null when they couldn't be loaded. */
export function WhatBuyersSay({
  about,
  averageRating,
  children,
  empty,
  first,
  reviewCount,
  stall
}: {
  about: { productId: string } | { stallSlug: string };
  averageRating: number;
  /** Under the number of stars. */
  children?: ReactNode;
  empty: string;
  first: ReviewPage<Review | StallReview> | null;
  reviewCount: number;
  stall: string;
}) {
  const { user } = useAuth();
  const [reviews, setReviews] = useState(first?.items ?? []);
  const [pagesShown, setPagesShown] = useState(first ? 1 : 0);
  const [hasMore, setHasMore] = useState(first?.hasMore ?? true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(first ? "" : "We couldn’t load the reviews.");
  const { expectMore, list } = useFirstNew<HTMLDivElement>(reviews.length);

  async function showMore() {
    expectMore();
    setIsLoading(true);
    setError("");

    try {
      const page = pagesShown + 1;
      const next: ReviewPage<Review | StallReview> = await ("productId" in about ? getProductReviews(about.productId, page) : getStallReviews(about.stallSlug, page));

      // A review posted in the meantime pushes the others along, so one can come back a second time.
      setReviews((current) => [...current, ...next.items.filter(({ id }) => !current.some((review) => review.id === id))]);
      setPagesShown(page);
      setHasMore(next.hasMore);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load the reviews. Please try again."));
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[300px_1fr] lg:gap-14">
      <div>
        <h2 className="text-4xl">What buyers say</h2>
        {reviewCount ? (
          <div className="mt-3.5 flex items-center gap-3">
            <p className="figure text-6xl">{averageRating.toFixed(1)}</p>
            <p className="text-muted">
              from {formatCount(reviewCount)} verified
              <br />
              {reviewCount === 1 ? "purchase" : "purchases"}
            </p>
          </div>
        ) : null}
        {children}
        <p className="mt-4 text-sm text-muted">
          Only people who bought {"productId" in about ? "this" : "something here"} can review it.{" "}
          <Link className="link text-ink" href={user ? "/dashboard/orders" : "/track"}>
            Review it from your order
          </Link>
        </p>
      </div>
      <div>
        {reviews.length ? (
          <div className="grid gap-x-9 gap-y-8 sm:grid-cols-2" ref={list}>
            {reviews.map((review) => (
              <ReviewCard key={review.id} review={review} stall={stall} thing={"product" in review ? <Thing product={review.product} /> : undefined}>
                <ReportReview name={review.name} reviewId={review.id} />
              </ReviewCard>
            ))}
          </div>
        ) : first ? (
          <p className="text-lg">{empty}</p>
        ) : null}
        {error ? <Notice className={reviews.length ? "mt-8" : ""}>{error}</Notice> : null}
        {hasMore ? (
          <button className="btn btn-outline btn-small mt-8" disabled={isLoading} onClick={() => void showMore()} type="button">
            {isLoading ? "Loading..." : reviews.length ? "Show more reviews" : "Try again"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Thing({ product }: { product: StallReview["product"] }) {
  return product ? (
    <Link className="underline underline-offset-4" href={`/products/${product.slug}`}>
      {product.title}
    </Link>
  ) : (
    "something that’s no longer on sale"
  );
}
