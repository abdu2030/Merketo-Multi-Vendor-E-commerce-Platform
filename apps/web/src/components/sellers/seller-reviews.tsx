"use client";

import { useCallback, useState } from "react";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { ReviewCard } from "@/components/reviews/review-card";
import { useSeller } from "@/components/sellers/seller-shell";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { usePages } from "@/components/ui/use-pages";
import { plural } from "@/lib/format";
import { getSellerReviews, removeReply, replyToReview, SellerReview } from "@/lib/reviews";

type Step = "remove" | "reply";

/** What buyers wrote, and where the stall says something to it. */
export function SellerReviews() {
  const { accessToken } = useAuth();
  const { overview } = useSeller();
  const [onlyUnanswered, setOnlyUnanswered] = useState(false);
  const { change, error, isLoading, news, reload, showMore, shown } = usePages(
    useCallback((page: number) => getSellerReviews(accessToken, page, onlyUnanswered), [accessToken, onlyUnanswered]),
    "We couldn’t load the reviews. Please try again."
  );
  const [open, setOpen] = useState<{ review: SellerReview; step: Step } | null>(null);
  const stall = overview?.store?.name ?? "Your stall";

  const changeAndClose = (request: Promise<void>, text: string) => change(request, text).then(() => setOpen(null));

  return (
    <>
      <PageHead title="Reviews">
        <p>Everyone can read your replies, under the review they belong to. The buyer gets an email about the first one.</p>
      </PageHead>
      {news ? (
        <Notice className="mt-6" tone={news.tone}>
          {news.text}
        </Notice>
      ) : null}
      {shown ? (
        <div className="mt-6 flex flex-wrap gap-2">
          {[false, true].map((unanswered) => (
            <button aria-pressed={onlyUnanswered === unanswered} className="chip" key={String(unanswered)} onClick={() => setOnlyUnanswered(unanswered)} type="button">
              {unanswered ? `Without a reply (${shown.unanswered})` : "All"}
            </button>
          ))}
        </div>
      ) : null}
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {!shown && isLoading ? <Loading>Loading your reviews...</Loading> : null}
      {shown?.items.length ? (
        <ul aria-busy={isLoading} className="mt-2">
          {shown.items.map((review) => (
            <li className="max-w-2xl border-b border-line py-6" key={review.id}>
              <ReviewCard review={review} stall={stall} thing={review.product.title}>
                <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
                  <button className={review.reply ? "link text-sm" : "btn btn-outline btn-small"} onClick={() => setOpen({ review, step: "reply" })} type="button">
                    {review.reply ? "Change your reply" : "Reply"}
                    <span className="sr-only"> to {review.name}</span>
                  </button>
                  {review.reply ? (
                    <button className="link text-sm" onClick={() => setOpen({ review, step: "remove" })} type="button">
                      Delete your reply<span className="sr-only"> to {review.name}</span>
                    </button>
                  ) : null}
                </div>
              </ReviewCard>
            </li>
          ))}
        </ul>
      ) : shown ? (
        <div className="mt-6">
          {onlyUnanswered ? (
            <Empty title="You’ve replied to all of them">New reviews show up here.</Empty>
          ) : (
            <Empty title="No reviews yet">Buyers can review something once you’ve sent it. You get an email when they do.</Empty>
          )}
        </div>
      ) : null}
      {shown?.hasMore ? (
        <button className="btn btn-outline btn-small mt-8" disabled={isLoading} onClick={() => void showMore()} type="button">
          {isLoading ? "Loading..." : "Show more reviews"}
        </button>
      ) : null}

      {open?.step === "reply" ? (
        <DecisionDialog
          action={open.review.reply ? "Save your reply" : "Post your reply"}
          needsReason
          onClose={() => setOpen(null)}
          onDecide={(text) => changeAndClose(replyToReview(accessToken!, open.review.id, text!), open.review.reply ? "Saved." : "Posted. Everyone can read it now.")}
          reasonLabel="Your reply"
          startWith={open.review.reply?.text}
          text={`${open.review.name} gave it ${plural(open.review.rating, "star")}: “${shorten(open.review.comment)}”`}
          title={`Reply to ${open.review.name}`}
        />
      ) : null}
      {open?.step === "remove" ? (
        <DecisionDialog
          action="Yes, delete it"
          needsReason={false}
          onClose={() => setOpen(null)}
          onDecide={() => changeAndClose(removeReply(accessToken!, open.review.id), "Your reply is gone.")}
          text="Nobody can read it any more. You can write a new one."
          title="Delete your reply?"
        />
      ) : null}
    </>
  );
}

const shorten = (text: string) => (text.length > 200 ? `${text.slice(0, 200).trimEnd()}…` : text);
