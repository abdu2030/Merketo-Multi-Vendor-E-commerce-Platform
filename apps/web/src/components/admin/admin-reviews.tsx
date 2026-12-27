"use client";

import { useCallback, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { ReviewCard } from "@/components/reviews/review-card";
import Link from "@/components/ui/link";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { usePages } from "@/components/ui/use-pages";
import { formatDate } from "@/lib/format";
import { AdminReview, decideReview, getAdminReviews, reportReasons, ReviewDecision } from "@/lib/reviews";

/** Each way to decide, with what the dialog asks before it happens. */
const decisions: Record<ReviewDecision, { action: string; done: string; label: string; needsReason: boolean; text: string; title: string }> = {
  KEEP: {
    action: "Yes, keep it",
    done: "Kept. The reports are gone.",
    label: "Keep it",
    needsReason: false,
    text: "Everyone can still read it, and the reports go away. Nobody gets an email.",
    title: "Keep this review?"
  },
  TAKE_DOWN: {
    action: "Take it down",
    done: "Taken down. The buyer gets an email with your reason.",
    label: "Take it down",
    needsReason: true,
    text: "Nobody but the buyer can read it any more, and its stars no longer count. The buyer reads your reason in an email. You can put it back later.",
    title: "Take this review down?"
  },
  REMOVE_REPLY: {
    action: "Remove the reply",
    done: "Removed. The stall gets an email with your reason.",
    label: "Remove the reply",
    needsReason: true,
    text: "The review stays. The stall reads your reason in an email, and can write a new reply.",
    title: "Remove the stall’s reply?"
  },
  PUT_BACK: {
    action: "Yes, put it back",
    done: "It’s back. Its stars count again.",
    label: "Put it back",
    needsReason: false,
    text: "Everyone can read it again, and its stars count again.",
    title: "Put this review back?"
  }
};

/** Reviews that someone reported, and the ones that are gone. With `only`, the one review with that id. */
export function AdminReviews({ only }: { only?: string }) {
  const { accessToken } = useAuth();
  const { refresh, stats } = useAdmin();
  const [showsGone, setShowsGone] = useState(false);
  const { change, error, isLoading, news, reload, showMore, shown } = usePages(
    useCallback((page: number) => getAdminReviews(accessToken, page, showsGone, only), [accessToken, only, showsGone]),
    "We couldn’t load the reviews. Please try again."
  );
  const [open, setOpen] = useState<{ decision: ReviewDecision; review: AdminReview } | null>(null);

  async function decide(reason?: string) {
    const { decision, review } = open!;

    await change(decideReview(accessToken!, review.id, decision, reason), decisions[decision].done);
    await refresh();
    setOpen(null);
  }

  return (
    <>
      <PageHead title="Reviews">
        <p>Take a review down when it is fake, rude, not about the product, or has private details. A low rating alone isn’t a reason.</p>
      </PageHead>
      {news ? (
        <Notice className="mt-6" tone={news.tone}>
          {news.text}
        </Notice>
      ) : null}
      {only ? (
        <p className="mt-6">
          <Link className="link" href="/dashboard/admin/reviews">
            See every reported review
          </Link>
        </p>
      ) : (
        <div className="mt-6 flex flex-wrap gap-2">
          {[false, true].map((gone) => (
            <button aria-pressed={showsGone === gone} className="chip" key={String(gone)} onClick={() => setShowsGone(gone)} type="button">
              {gone ? "Taken down" : `Reported${stats ? ` (${stats.reportedReviews})` : ""}`}
            </button>
          ))}
        </div>
      )}
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {!shown && isLoading ? <Loading>Loading the reviews...</Loading> : null}
      {shown?.items.length ? (
        <ul aria-busy={isLoading} className="mt-2">
          {shown.items.map((review) => (
            <li className="max-w-2xl border-b border-line py-6" key={review.id}>
              <ReviewCard review={review} stall={review.store.name} thing={`${review.product.title} from ${review.store.name}`}>
                <Reports review={review} />
                <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
                  {optionsFor(review).map((decision, index) => (
                    <button className={index ? "link text-sm" : "btn btn-outline btn-small"} key={decision} onClick={() => setOpen({ decision, review })} type="button">
                      {decisions[decision].label}
                      <span className="sr-only"> (review from {review.name})</span>
                    </button>
                  ))}
                  {review.orderId ? (
                    <Link className="link text-sm" href={`/dashboard/admin/orders/${review.orderId}`}>
                      See the order
                    </Link>
                  ) : null}
                </div>
              </ReviewCard>
            </li>
          ))}
        </ul>
      ) : shown ? (
        <div className="mt-6">
          <Empty title={only ? "Nobody has to look at this review" : showsGone ? "Nothing was taken down" : "No reviews to check"}>
            {only
              ? "Someone has already decided about it, or it is gone."
              : showsGone
                ? "What you take down shows up here, and you can put it back."
                : "When someone reports a review, you decide about it here."}
          </Empty>
        </div>
      ) : null}
      {shown?.hasMore ? (
        <button className="btn btn-outline btn-small mt-8" disabled={isLoading} onClick={() => void showMore()} type="button">
          {isLoading ? "Loading..." : "Show more reviews"}
        </button>
      ) : null}

      {open ? <DecisionDialog {...decisions[open.decision]} onClose={() => setOpen(null)} onDecide={decide} /> : null}
    </>
  );
}

function optionsFor({ reply, takenDownFor }: AdminReview): ReviewDecision[] {
  if (takenDownFor !== null) {
    return ["PUT_BACK"];
  }

  return ["KEEP", "TAKE_DOWN", ...(reply ? ["REMOVE_REPLY" as const] : [])];
}

function Reports({ review: { reports, takenDownFor } }: { review: AdminReview }) {
  return (
    <div className="mt-4 bg-linen px-4 py-3">
      {takenDownFor === null ? (
        <>
          <h2 className="font-sans text-base font-semibold tracking-normal">What people reported</h2>
          <ul>
            {reports.map(({ createdAt, note, reason }, index) => (
              <li className="mt-1.5 break-words" key={index}>
                {reportReasons[reason]} <span className="text-sm text-muted">{formatDate(createdAt)}</span>
                {note ? <span className="block text-sm">“{note}”</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="break-words">Why it’s gone: {takenDownFor || "nobody wrote it down."}</p>
      )}
    </div>
  );
}
