"use client";

import Link from "@/components/ui/link";
import { useState } from "react";
import { ReviewCard } from "@/components/reviews/review-card";
import { Notice } from "@/components/ui/states";
import { formatCount, messageFrom } from "@/lib/format";
import { getStallReviews, StallReviewPage } from "@/lib/stalls";

/** The newest reviews of everything the stall has sold. `first` is null when they couldn't be loaded. */
export function StallReviews({
  averageRating,
  first,
  reviewCount,
  slug
}: {
  averageRating: number;
  first: StallReviewPage | null;
  reviewCount: number;
  slug: string;
}) {
  const [reviews, setReviews] = useState(first?.items ?? []);
  const [pagesShown, setPagesShown] = useState(first ? 1 : 0);
  const [hasMore, setHasMore] = useState(first?.hasMore ?? true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(first ? "" : "We couldn’t load the reviews.");

  async function showMore() {
    setIsLoading(true);
    setError("");

    try {
      const next = await getStallReviews(slug, pagesShown + 1);

      // A review posted in the meantime pushes the others along, so one can come back a second time.
      setReviews((current) => [...current, ...next.items.filter(({ id }) => !current.some((review) => review.id === id))]);
      setPagesShown((current) => current + 1);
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
      </div>
      <div>
        {reviews.length ? (
          <div className="grid gap-x-9 gap-y-8 sm:grid-cols-2">
            {reviews.map(({ product, ...review }) => (
              <ReviewCard
                bought={
                  product ? (
                    <Link className="text-ink underline underline-offset-4" href={`/products/${product.slug}`}>
                      {product.title}
                    </Link>
                  ) : (
                    "something that’s no longer on sale"
                  )
                }
                key={review.id}
                review={review}
              />
            ))}
          </div>
        ) : first ? (
          <p className="text-lg">No reviews yet. If you buy something here, yours could be the first.</p>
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
