"use client";

import { FormEvent, ReactNode, useId, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Star } from "@/components/ui/icons";
import { PhotoPicker } from "@/components/ui/photo-picker";
import { Notice } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { messageFrom, plural } from "@/lib/format";
import { fitWords, NewReview, ReviewFit } from "@/lib/reviews";

const MOST_PHOTOS = 4;
const SHORTEST = 10;

/** Asks a buyer what they think of something they got. */
export function ReviewDialog({
  asksFit,
  itemId,
  onClose,
  onPost,
  title,
  upload
}: {
  /** Only when they bought it in a size. */
  asksFit: boolean;
  itemId: string;
  onClose: () => void;
  onPost: (review: NewReview) => Promise<void>;
  title: string;
  upload: (file: string) => Promise<{ id: string; url: string }>;
}) {
  const id = useId();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [fit, setFit] = useState<ReviewFit>();
  const [usualSize, setUsualSize] = useState("");
  const [photos, setPhotos] = useState<{ id: string; url: string }[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showsProblems, setShowsProblems] = useState(false);
  /** What the API said about a field, until someone changes it. */
  const [refusals, setRefusals] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const starsProblem = showsProblems && !rating ? "Choose 1 to 5 stars." : undefined;
  const commentProblem = refusals.comment ?? (showsProblems && comment.trim().length < SHORTEST ? `Write at least ${SHORTEST} characters about it.` : undefined);
  const accept = (field: string) => setRefusals(({ [field]: _gone, ...others }) => others);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowsProblems(true);
    setError("");
    const form = event.currentTarget;
    const focus = (name: string) => form.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();

    if (!rating || comment.trim().length < SHORTEST) {
      focus(rating ? "comment" : "rating");
      return;
    }

    setIsSaving(true);

    try {
      await onPost({ itemId, rating, comment: comment.trim(), fit, usualSize: usualSize.trim() || undefined, photoIds: photos.map((photo) => photo.id) });
    } catch (caught) {
      const refused = caught instanceof ApiError ? caught.fields.filter(({ field }) => field === "comment" || field === "usualSize") : [];

      setIsSaving(false);
      setRefusals(Object.fromEntries(refused.map(({ field, messages }) => [field, messages.join(" ")])));

      if (refused.length) {
        focus(refused[0].field);
      } else {
        setError(messageFrom(caught, "We couldn’t post your review. Please try again."));
      }
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={`Review ${title}`}>
      <form className="mt-4 grid gap-6" noValidate onSubmit={submit}>
        <Choices label="How many stars?" problem={starsProblem} problemId={`${id}-stars`}>
          <div className="-ml-1.5 flex">
            {[1, 2, 3, 4, 5].map((stars) => (
              <label className="relative cursor-pointer p-1.5 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink" key={stars}>
                <input checked={rating === stars} className="sr-only" name="rating" onChange={() => setRating(stars)} type="radio" value={stars} />
                <Star filled={stars <= rating} size={32} />
                <span className="sr-only">{plural(stars, "star")}</span>
              </label>
            ))}
          </div>
        </Choices>

        <Field hint="Everyone can read this, with your first name and the first letter of your last name." label="What should other buyers know?" problem={commentProblem} problemId={`${id}-comment`}>
          <textarea
            aria-describedby={commentProblem ? `${id}-comment` : undefined}
            aria-invalid={Boolean(commentProblem)}
            className="field"
            maxLength={1000}
            name="comment"
            onChange={(event) => {
              accept("comment");
              setComment(event.target.value);
            }}
            rows={4}
            value={comment}
          />
        </Field>

        {asksFit ? (
          <div className="grid gap-6 sm:grid-cols-[3fr_2fr]">
            <Choices label="How does it fit? (optional)">
              <div className="flex flex-wrap gap-2">
                {(Object.keys(fitWords) as ReviewFit[]).map((value) => (
                  <label className="chip chip-choice" key={value}>
                    <input checked={fit === value} className="sr-only" name="fit" onChange={() => setFit(value)} type="radio" value={value} />
                    {fitWords[value]}
                  </label>
                ))}
              </div>
            </Choices>
            <Field hint="Such as 41 or M." label="The size you usually wear (optional)" problem={refusals.usualSize} problemId={`${id}-size`}>
              <input
                aria-describedby={refusals.usualSize ? `${id}-size` : undefined}
                aria-invalid={Boolean(refusals.usualSize)}
                className="field"
                maxLength={20}
                name="usualSize"
                onChange={(event) => {
                  accept("usualSize");
                  setUsualSize(event.target.value);
                }}
                value={usualSize}
              />
            </Field>
          </div>
        ) : null}

        <PhotoPicker
          hint={`Up to ${MOST_PHOTOS}. Others like to see it in a real home, or on a real person.`}
          isDisabled={isSaving}
          label="Photos (optional)"
          most={MOST_PHOTOS}
          onBusy={setIsAdding}
          onChange={setPhotos}
          photos={photos}
          upload={upload}
        />

        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving || isAdding} type="submit">
            {isSaving ? "Posting..." : "Post review"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Close
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Choices({ children, label, problem, problemId }: { children: ReactNode; label: string; problem?: string; problemId?: string }) {
  return (
    <fieldset aria-describedby={problem ? problemId : undefined}>
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      {children}
      {problem ? (
        <p className="mt-1.5 text-sm text-tomato" id={problemId}>
          {problem}
        </p>
      ) : null}
    </fieldset>
  );
}
