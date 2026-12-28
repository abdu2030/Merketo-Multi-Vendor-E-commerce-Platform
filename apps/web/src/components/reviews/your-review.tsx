"use client";

import { useEffect, useRef, useState } from "react";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import type { OrderItem } from "@/components/orders/order-view";
import { ReviewCard } from "@/components/reviews/review-card";
import { ReviewDialog } from "@/components/reviews/review-dialog";
import { Notice } from "@/components/ui/states";
import type { BuyerOrderDetail, OrderAccess } from "@/lib/orders";
import { addReviewPhoto, deleteReview, postReview } from "@/lib/reviews";

/** Under a thing in an order: what the buyer wrote about it, or the button to write it. */
export function YourReview({
  access,
  item: { id: itemId, productTitle, store },
  onChange,
  order: { reviewable, reviews }
}: {
  access: OrderAccess;
  item: OrderItem;
  onChange: (request: Promise<BuyerOrderDetail>, text: string) => Promise<void>;
  order: BuyerOrderDetail;
}) {
  const [open, setOpen] = useState<"delete" | "write" | null>(null);
  const review = reviews.find((one) => one.itemId === itemId);
  const offer = reviewable.find((one) => one.itemId === itemId);
  const place = useRef<HTMLDivElement>(null);
  const shownReview = useRef(review?.id);

  // The button that had the focus is gone after a change, so the keyboard goes on from here.
  useEffect(() => {
    if (shownReview.current !== review?.id) {
      shownReview.current = review?.id;
      place.current?.focus();
    }
  }, [review?.id]);

  async function change(request: Promise<BuyerOrderDetail>, text: string) {
    await onChange(request, text);
    setOpen(null);
  }

  if (review) {
    return (
      <section aria-label={`Your review of ${productTitle}`} className="mt-4 bg-linen px-4 py-4 outline-none" ref={place} tabIndex={-1}>
        {review.takenDownFor === null ? null : (
          <Notice className="mb-4 bg-paper">
            We took your review down, so only you can see it.{review.takenDownFor ? ` ${review.takenDownFor}` : ""}
          </Notice>
        )}
        <ReviewCard review={review} stall={store.name}>
          {review.takenDownFor === null ? (
            <button className="link mt-2 text-sm" onClick={() => setOpen("delete")} type="button">
              Delete your review
            </button>
          ) : null}
        </ReviewCard>
        {open === "delete" ? (
          <DecisionDialog
            action="Yes, delete it"
            needsReason={false}
            onClose={() => setOpen(null)}
            onDecide={() => change(deleteReview(access, review.id), "Your review is gone. You can write a new one.")}
            text="Your words and photos go away for everyone. After that you can write a new review."
            title="Delete your review?"
          />
        ) : null}
      </section>
    );
  }

  return offer ? (
    <div className="outline-none" ref={place} tabIndex={-1}>
      <button className="link mt-3 text-sm" onClick={() => setOpen("write")} type="button">
        Write a review<span className="sr-only"> of {productTitle}</span>
      </button>
      {open === "write" ? (
        <ReviewDialog
          asksFit={offer.asksFit}
          itemId={itemId}
          onClose={() => setOpen(null)}
          onPost={(written) => change(postReview(access, written), "Thank you. Your review is posted.")}
          title={productTitle}
          upload={(file) => addReviewPhoto(access, itemId, file)}
        />
      ) : null}
    </div>
  ) : null;
}
