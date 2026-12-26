"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { ReportDialog, Reported } from "@/components/ui/report-dialog";
import { reportReasons, reportReview } from "@/lib/reviews";

/** Lets anyone tell us that a review, or the reply to it, is wrong. */
export function ReportReview({ name, reviewId }: { name: string; reviewId: string }) {
  const { accessToken } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [isSent, setIsSent] = useState(false);

  if (isSent) {
    return <Reported className="mt-1" />;
  }

  return (
    <>
      <button className="mt-1 py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" onClick={() => setIsOpen(true)} type="button">
        Report<span className="sr-only"> the review from {name}</span>
      </button>
      {isOpen ? (
        <ReportDialog
          onClose={() => setIsOpen(false)}
          onReport={async (report) => {
            await reportReview(accessToken, reviewId, report);
            setIsSent(true);
          }}
          reasons={reportReasons}
          title="What is wrong with this review?"
        >
          We read every report, and take a review down when it breaks our rules. A low rating alone isn’t a reason.
        </ReportDialog>
      ) : null}
    </>
  );
}
