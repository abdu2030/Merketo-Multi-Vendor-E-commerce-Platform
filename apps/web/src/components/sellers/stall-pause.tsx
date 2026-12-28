"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useSeller } from "@/components/sellers/seller-shell";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { formatDay, messageFrom, plural } from "@/lib/format";
import { openStall, pauseStall } from "@/lib/seller-dashboard";

/** Closes the stall for a while. When it is closed already, the same button opens it. */
export function PauseButton() {
  const { accessToken } = useAuth();
  const { overview, refresh } = useSeller();
  const [isAsking, setIsAsking] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [error, setError] = useState("");
  const isPaused = Boolean(overview?.store?.pause);

  async function open() {
    if (isOpening) {
      return;
    }

    setIsOpening(true);
    setError("");

    try {
      await openStall(accessToken!);
      await refresh();
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t open your stall. Please try again."));
    } finally {
      setIsOpening(false);
    }
  }

  if (!overview?.store) {
    return null;
  }

  return (
    <>
      {/* Switching it off while it works would take the keyboard away from it. */}
      <button aria-disabled={isOpening} className="btn btn-outline btn-small" onClick={() => (isPaused ? void open() : setIsAsking(true))} type="button">
        {isOpening ? "Opening..." : isPaused ? "Open again" : "Pause stall"}
      </button>
      {error ? (
        <p className="w-full text-sm text-tomato" role="alert">
          {error}
        </p>
      ) : null}
      {isAsking ? <PauseDialog onClose={() => setIsAsking(false)} /> : null}
    </>
  );
}

/** Reminds the seller that nobody can buy anything, on the pages where they would wonder why. */
export function PauseNotice() {
  const { overview } = useSeller();
  const [isAsking, setIsAsking] = useState(false);
  const pause = overview?.store?.pause;

  if (!pause) {
    return null;
  }

  return (
    <>
      <Notice className="mt-6" tone="note">
        Your stall is on a break{pause.reopensOn ? `, and opens again on ${formatDay(pause.reopensOn)}` : " until you open it again"}. Shoppers can
        look around, but they can’t buy anything.{" "}
        <button className="link" onClick={() => setIsAsking(true)} type="button">
          {pause.reopensOn ? "Change the day" : "Set a day"}
        </button>
      </Notice>
      {isAsking ? <PauseDialog onClose={() => setIsAsking(false)} /> : null}
    </>
  );
}

/** The API counts days in UTC too. */
const dayInUtc = (daysFromNow: number) => new Date(Date.now() + daysFromNow * 24 * 60 * 60_000).toISOString().slice(0, 10);

function PauseDialog({ onClose }: { onClose: () => void }) {
  const { accessToken } = useAuth();
  const { overview, refresh } = useSeller();
  const pause = overview?.store?.pause;
  const toSend = overview?.waiting.orders ?? 0;
  const [day, setDay] = useState(pause?.reopensOn ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError("");

    try {
      await pauseStall(day || null, accessToken!);
      await refresh();
      onClose();
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t pause your stall. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={pause ? "When do you open again?" : "Pause your stall"}>
      <form className="mt-3 grid gap-5" onSubmit={handleSubmit}>
        {pause ? null : (
          <p>
            Shoppers can still look around, but they can’t buy anything until you open again.{" "}
            {toSend ? `You still have ${plural(toSend, "order")} to send, and one` : "An order"} that someone is paying for right now can still come in.
          </p>
        )}
        <Field className="sm:max-w-xs" hint="Your stall opens by itself on that day. Leave it empty if you don’t know yet." label="Open again on (optional)">
          <input className="field" max={dayInUtc(365)} min={dayInUtc(1)} onChange={(event) => setDay(event.target.value)} type="date" value={day} />
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : pause ? "Save" : "Pause stall"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
