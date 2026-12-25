"use client";

import Link from "@/components/ui/link";
import { FormEvent, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Field } from "@/components/ui/field";
import { Star } from "@/components/ui/icons";
import { Notice } from "@/components/ui/states";
import { messageFrom, plural } from "@/lib/format";
import { createProductReview } from "@/lib/reviews";

type ProductReviewsPanelProps = {
  productId: string;
  productTitle: string;
  compact?: boolean;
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
  compact = false
}: ProductReviewsPanelProps) {
  const { accessToken, isLoading: authLoading, isSessionUnknown, retrySession } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [form, setForm] = useState<FormState>(initialForm);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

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
      await createProductReview(accessToken, productId, {
        rating: form.rating,
        comment: form.comment.trim(),
        images: imageUrls
      });

      setForm(initialForm);
      setMessage("Thanks. Your review is posted.");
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
    <div className="mt-10 max-w-xl border-t border-line pt-6">
      <h3 className="mb-3 text-xl">Write a review</h3>
      {reviewForm}
    </div>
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
