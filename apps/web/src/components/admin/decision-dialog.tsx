"use client";

import { FormEvent, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { problemsFrom } from "@/lib/format";

const SHORTEST_REASON = 5;

/** Asks for a last yes, and a reason whenever the answer is no. */
export function DecisionDialog({
  action,
  needsReason,
  onClose,
  onDecide,
  reasonLabel = "Reason",
  startWith = "",
  text,
  title
}: {
  action: string;
  needsReason: boolean;
  onClose: () => void;
  onDecide: (reason?: string) => Promise<void>;
  reasonLabel?: string;
  /** The reason as it is now, to change it. */
  startWith?: string;
  text: string;
  title: string;
}) {
  const [reason, setReason] = useState(startWith);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (needsReason && reason.trim().length < SHORTEST_REASON) {
      setError("Write at least 5 characters.");
      return;
    }

    setIsSaving(true);
    setError("");

    try {
      await onDecide(reason.trim() || undefined);
    } catch (caught) {
      setError(problemsFrom(caught, "We couldn’t save your decision. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={title}>
      <form className="mt-3 grid gap-5" onSubmit={handleSubmit}>
        <p>{text}</p>
        {needsReason ? (
          <Field label={reasonLabel}>
            <textarea className="field" onChange={(event) => setReason(event.target.value)} rows={4} value={reason} />
          </Field>
        ) : null}
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : action}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
