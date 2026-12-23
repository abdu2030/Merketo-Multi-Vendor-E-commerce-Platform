"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Field } from "@/components/ui/field";
import { Star } from "@/components/ui/icons";
import { Photo } from "@/components/ui/photo";
import { Notice } from "@/components/ui/states";
import { formatCount, formatDate, messageFrom, plural } from "@/lib/format";
import { createProductReview, getProductReviews, ProductReview } from "@/lib/reviews";

type ProductReviewsPanelProps = {
  productId: string;
  productTitle: string;
  compact?: boolean;
  showList?: boolean;
};

type FormState = {
  rating: number;
  comment: string;
  imageUrls: string;
};

const initialForm: FormState = {
  rating: 5,
  comment: "",
  imageUrls: ""
};

export function ProductReviewsPanel({
  productId,
  productTitle,
  compact = false,
  showList = true
}: ProductReviewsPanelProps) {
  const { accessToken, isLoading: authLoading, isSessionUnknown, retrySession } = useAuth();
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [averageRating, setAverageRating] = useState(0);
  const [reviewCount, setReviewCount] = useState(0);
  const [isLoading, setIsLoading] = useState(showList);
  const [loadError, setLoadError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [form, setForm] = useState<FormState>(initialForm);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    if (!showList) {
      return;
    }

    setIsLoading(true);
    setLoadError("");

    try {
      const response = await getProductReviews(productId);
      setReviews(response.reviews);
      setAverageRating(response.product.averageRating);
      setReviewCount(response.product.reviewCount);
    } catch (caught) {
      setLoadError(messageFrom(caught, "We couldn’t load the reviews."));
    } finally {
      setIsLoading(false);
    }
  }, [productId, showList]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const imageUrls = useMemo(() => parseImageUrls(form.imageUrls), [form.imageUrls]);
  const validationError = validateReviewForm(form.comment, imageUrls);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!accessToken || isSubmitting) {
      return;
    }

    if (validationError) {
      setMessage(null);
      setError(validationError);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setMessage(null);

    try {
      const created = await createProductReview(accessToken, productId, {
        rating: form.rating,
        comment: form.comment.trim(),
        images: imageUrls
      });

      setForm(initialForm);
      setMessage("Thanks. Your review is posted.");

      if (showList) {
        setReviews((current) => [created, ...current.filter((review) => review.id !== created.id)]);
        setReviewCount((current) => current + 1);
        setAverageRating((current) => {
          const total = current * reviewCount + created.rating;
          return Number((total / (reviewCount + 1)).toFixed(2));
        });
      }
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t post your review. Please try again."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const reviewForm = (
    <ReviewForm
      authLoading={authLoading}
      error={error}
      form={form}
      hasSession={Boolean(accessToken)}
      isSessionUnknown={isSessionUnknown}
      isSubmitting={isSubmitting}
      message={message}
      onChange={setForm}
      onRetrySession={retrySession}
      onSubmit={(event) => void handleSubmit(event)}
    />
  );

  if (compact) {
    return (
      <details className="border-t border-line pt-3">
        <summary className="link w-fit cursor-pointer text-sm">Review {productTitle}</summary>
        <div className="mt-4 max-w-xl">{reviewForm}</div>
      </details>
    );
  }

  return (
    <section className="grid gap-10 lg:grid-cols-[300px_1fr] lg:gap-14">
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
        {showList ? (
          isLoading ? (
            <p className="text-muted" role="status">
              Loading reviews...
            </p>
          ) : loadError ? (
            <Notice>
              {loadError}{" "}
              <button className="link" onClick={() => void loadReviews()} type="button">
                Load the reviews again
              </button>
            </Notice>
          ) : reviews.length ? (
            <div className="grid gap-x-9 gap-y-8 sm:grid-cols-2">
              {reviews.map((review) => (
                <ReviewCard key={review.id} review={review} />
              ))}
            </div>
          ) : (
            <p className="text-lg">No reviews yet. If you buy this, yours could be the first.</p>
          )
        ) : null}
        <div className="mt-10 max-w-xl border-t border-line pt-6">
          <h3 className="mb-3 text-xl">Write a review</h3>
          {reviewForm}
        </div>
      </div>
    </section>
  );
}

function ReviewForm({
  authLoading,
  error,
  form,
  hasSession,
  isSessionUnknown,
  isSubmitting,
  message,
  onChange,
  onRetrySession,
  onSubmit
}: {
  authLoading: boolean;
  error: string | null;
  form: FormState;
  hasSession: boolean;
  isSessionUnknown: boolean;
  isSubmitting: boolean;
  message: string | null;
  onChange: (form: FormState) => void;
  onRetrySession: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  if (authLoading) {
    return <p className="text-muted">One moment...</p>;
  }

  if (isSessionUnknown) {
    return (
      <>
        <p>We couldn’t check whether you’re signed in, so you can’t write a review yet.</p>
        <button className="btn btn-outline btn-small mt-4" onClick={onRetrySession} type="button">
          Try again
        </button>
      </>
    );
  }

  if (!hasSession) {
    return (
      <p>
        Only people who bought this can review it.{" "}
        <Link className="link" href="/login">
          Sign in
        </Link>{" "}
        with the account you used to buy it.
      </p>
    );
  }

  return (
    <form className="grid gap-4" noValidate onSubmit={onSubmit}>
      <StarRatingInput value={form.rating} onChange={(rating) => onChange({ ...form, rating })} />
      <Field hint="Only people who bought this can post a review." label="Your review">
        <textarea
          className="field"
          maxLength={1000}
          onChange={(event) => onChange({ ...form, comment: event.target.value })}
          placeholder="What should other buyers know?"
          rows={4}
          value={form.comment}
        />
      </Field>
      <Field hint="Separate several with commas." label="Links to your photos (optional)">
        <input
          className="field"
          onChange={(event) => onChange({ ...form, imageUrls: event.target.value })}
          placeholder="https://"
          value={form.imageUrls}
        />
      </Field>
      {error ? <Notice>{error}</Notice> : null}
      {message ? <Notice tone="good">{message}</Notice> : null}
      <button className="btn w-fit" disabled={isSubmitting} type="submit">
        {isSubmitting ? "Posting..." : "Post review"}
      </button>
    </form>
  );
}

function StarRatingInput({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">Your rating</legend>
      <div className="-ml-1.5 flex">
        {[1, 2, 3, 4, 5].map((rating) => (
          <label className="cursor-pointer p-1.5 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink" key={rating}>
            <input checked={value === rating} className="sr-only" name="rating" onChange={() => onChange(rating)} type="radio" value={rating} />
            <Star filled={rating <= value} size={28} />
            <span className="sr-only">{plural(rating, "star")}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ReviewCard({ review }: { review: ProductReview }) {
  return (
    <article className="min-w-0">
      <p className="flex items-center gap-1.5">
        <Star size={16} />
        <span className="font-semibold">{review.rating}</span>
        <span className="sr-only">out of 5</span>
      </p>
      <p className="mt-2 break-words">{review.comment}</p>
      {review.images.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {review.images.map((image) => (
            <Photo alt="A photo from this buyer" className="h-20 w-20" key={image} src={image} />
          ))}
        </div>
      ) : null}
      <p className="mt-2 text-sm text-muted">
        {review.buyer.fullName}, {formatDate(review.createdAt)}
        {review.verifiedPurchase ? ", bought this" : null}
      </p>
    </article>
  );
}

function parseImageUrls(value: string) {
  return value
    .split(/[,\n]/)
    .map((image) => image.trim())
    .filter(Boolean)
    .slice(0, 5);
}

function validateReviewForm(comment: string, imageUrls: string[]) {
  const trimmed = comment.trim();

  if (trimmed.length < 10) {
    return "Write at least 10 characters about it.";
  }

  if (trimmed.length > 1000) {
    return "Shorten your review to 1,000 characters or fewer.";
  }

  const invalidUrl = imageUrls.find((image) => !isValidUrl(image));

  if (invalidUrl) {
    return `This isn’t a web address: ${invalidUrl}`;
  }

  return null;
}

function isValidUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
