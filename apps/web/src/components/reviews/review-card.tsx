import type { ReactNode } from "react";
import { Star } from "@/components/ui/icons";
import { Photo } from "@/components/ui/photo";
import { formatDate } from "@/lib/format";

type Review = { rating: number; comment: string; images: string[]; createdAt: string; buyer: { fullName: string } };

export function ReviewCard({ bought = "this", review }: { bought?: ReactNode; review: Review }) {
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
        {review.buyer.fullName}, {formatDate(review.createdAt)}, bought {bought}
      </p>
    </article>
  );
}
