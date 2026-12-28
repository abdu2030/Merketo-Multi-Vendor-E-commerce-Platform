import type { ReactNode } from "react";
import { ReviewPhotos } from "@/components/reviews/review-photos";
import { Star } from "@/components/ui/icons";
import { formatDate } from "@/lib/format";
import { fitWords, Review } from "@/lib/reviews";

/** What one buyer says, with what they bought, how it fits, and what the stall says to it. */
export function ReviewCard({
  children,
  review: { bought, comment, createdAt, fit, name, photos, rating, reply, usualSize },
  stall,
  thing
}: {
  children?: ReactNode;
  review: Review;
  stall: string;
  /** The product, when the page isn't about it already. */
  thing?: ReactNode;
}) {
  return (
    <article className="min-w-0">
      <p className="flex items-center gap-1.5">
        <Star size={16} />
        <span className="font-semibold">{rating}</span>
        <span className="sr-only">out of 5</span>
      </p>
      <p className="mt-2 whitespace-pre-line break-words">{comment}</p>
      <ReviewPhotos name={name} photos={photos} />
      {thing || bought || fit ? (
        <p className="mt-3 break-words text-sm">
          {thing || bought ? (
            <>
              Bought {thing}
              {thing && bought ? ", " : null}
              {bought}
              {usualSize ? `, usually wears ${usualSize}` : null}.{" "}
            </>
          ) : null}
          {fit ? `${fitWords[fit]}.` : null}
        </p>
      ) : null}
      <p className="mt-1 text-sm text-muted">
        {/* The server can be in another time zone, where it is still yesterday. */}
        {name}, <span suppressHydrationWarning>{formatDate(createdAt)}</span>
      </p>
      {reply ? (
        <div className="mt-3 border-l-[3px] border-line pl-3.5">
          <p className="break-words text-sm font-semibold">{stall} replied</p>
          <p className="mt-0.5 whitespace-pre-line break-words">{reply.text}</p>
        </div>
      ) : null}
      {children}
    </article>
  );
}
