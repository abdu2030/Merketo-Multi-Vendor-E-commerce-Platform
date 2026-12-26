"use client";

import { FormEvent, ReactNode, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { messageFrom } from "@/lib/format";

/** The button that had the focus is gone, so the keyboard goes on from here. */
const focusOn = (element: HTMLElement | null) => element?.focus();

/** Asks what is wrong with something. The text says what we do with it. */
export function ReportDialog<Reason extends string>({
  children,
  onClose,
  onReport,
  reasons,
  title
}: {
  children: ReactNode;
  onClose: () => void;
  onReport: (report: { note?: string; reason: Reason }) => Promise<void>;
  reasons: Record<Reason, string>;
  title: string;
}) {
  const [reason, setReason] = useState<Reason>();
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
      await onReport({ reason, note: note.trim() || undefined });
      onClose();
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t send that. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={title}>
      <form className="mt-3 grid gap-5" noValidate onSubmit={submit}>
        <p>{children}</p>
        <fieldset>
          <legend className="sr-only">Reason</legend>
          {(Object.keys(reasons) as Reason[]).map((value) => (
            <label className="flex w-fit cursor-pointer items-center gap-3 py-2" key={value}>
              <input checked={reason === value} className="tick" name="reason" onChange={() => setReason(value)} type="radio" value={value} />
              {reasons[value]}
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
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** In the place of the button that opened it. */
export function Reported({ className = "" }: { className?: string }) {
  return (
    <p className={`py-1 text-sm text-muted outline-none ${className}`} ref={focusOn} role="status" tabIndex={-1}>
      Thank you. We’ll have a look at it.
    </p>
  );
}
