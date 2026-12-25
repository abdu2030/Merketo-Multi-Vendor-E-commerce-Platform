"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { messageFrom } from "@/lib/format";
import { ReportReason, reportReasons, reportReview } from "@/lib/reviews";

/** The button that had the focus is gone, so the keyboard goes on from here. */
const focusOn = (element: HTMLElement | null) => element?.focus();

/** Lets anyone tell us that a review, or the reply to it, is wrong. */
export function ReportReview({ name, reviewId }: { name: string; reviewId: string }) {
  const { accessToken } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [isSent, setIsSent] = useState(false);
  const [reason, setReason] = useState<ReportReason>();
  const [note, setNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!reason) {
      setError("Choose what is wrong with it.");
      event.currentTarget.querySelector<HTMLElement>('[name="reason"]')?.focus();
      return;
    }

    setIsSaving(true);

    try {
      await reportReview(accessToken, reviewId, { reason, note: note.trim() || undefined });
      setIsSent(true);
      setIsOpen(false);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t send that. Please try again."));
    } finally {
      setIsSaving(false);
    }
  }

  if (isSent) {
    return (
      <p className="mt-1 py-1 text-sm text-muted outline-none" ref={focusOn} role="status" tabIndex={-1}>
        Thank you. We’ll have a look at it.
      </p>
    );
  }

  return (
    <>
      <button className="mt-1 py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" onClick={() => setIsOpen(true)} type="button">
        Report<span className="sr-only"> the review from {name}</span>
      </button>
      {isOpen ? (
        <Dialog isBusy={isSaving} onClose={() => setIsOpen(false)} title="What is wrong with this review?">
          <form className="mt-3 grid gap-5" noValidate onSubmit={submit}>
            <p>We read every report, and take a review down when it breaks our rules. A low rating alone isn’t a reason.</p>
            <fieldset>
              <legend className="sr-only">Reason</legend>
              {(Object.keys(reportReasons) as ReportReason[]).map((value) => (
                <label className="flex w-fit cursor-pointer items-center gap-3 py-2" key={value}>
                  <input checked={reason === value} className="tick" name="reason" onChange={() => setReason(value)} type="radio" value={value} />
                  {reportReasons[value]}
                </label>
              ))}
            </fieldset>
            <Field hint="Only we read this." label="Tell us more (optional)">
              <textarea className="field" maxLength={500} onChange={(event) => setNote(event.target.value)} rows={3} value={note} />
            </Field>
            {error ? <Notice>{error}</Notice> : null}
            <div className="flex flex-wrap items-center gap-6">
              <button className="btn" disabled={isSaving} type="submit">
                {isSaving ? "Sending..." : "Send report"}
              </button>
              <button className="link" disabled={isSaving} onClick={() => setIsOpen(false)} type="button">
                Cancel
              </button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </>
  );
}
