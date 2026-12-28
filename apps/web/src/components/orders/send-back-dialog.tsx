"use client";

import { FormEvent, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { problemsFrom } from "@/lib/format";
import type { OrderReturn } from "@/lib/returns";

export type SentBack = { courier?: string; trackingNumber?: string };

/** The buyer has sent it back, or got the number wrong the first time. */
export function SendBackDialog({ one, onClose, onSend, stall }: { one: OrderReturn; onClose: () => void; onSend: (sent: SentBack) => Promise<void>; stall: string }) {
  const [courier, setCourier] = useState(one.courier ?? "");
  const [trackingNumber, setTrackingNumber] = useState(one.trackingNumber ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError("");

    try {
      await onSend({ courier: courier.trim() || undefined, trackingNumber: trackingNumber.trim() || undefined });
    } catch (caught) {
      setError(problemsFrom(caught, "We couldn’t save that. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={`On its way to ${stall}`}>
      <form className="mt-3 grid gap-5" onSubmit={submit}>
        <p>Keep the receipt until you have your money. You can leave these empty, but they help when a parcel gets lost.</p>
        <Field label="Courier or post office">
          <input className="field" maxLength={60} onChange={(event) => setCourier(event.target.value)} value={courier} />
        </Field>
        <Field label="Tracking number">
          <input className="field" maxLength={80} onChange={(event) => setTrackingNumber(event.target.value)} value={trackingNumber} />
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : `Tell ${stall.length > 20 ? "the stall" : stall}`}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Close
          </button>
        </div>
      </form>
    </Dialog>
  );
}
