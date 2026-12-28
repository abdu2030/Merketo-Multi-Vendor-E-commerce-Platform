"use client";

import { FormEvent, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/states";
import { RETURN_DAYS } from "@/lib/brand";
import { problemsFrom } from "@/lib/format";
import type { ReturnWish } from "@/lib/returns";

type Missing = { id: string; optionLabel: string | null; productTitle: string; quantity: number };

/** Something that the buyer missed is there after all. With more than one thing, they say which. */
export function ArrivedDialog({ onArrived, onClose, stall, things }: { onArrived: (items: ReturnWish["items"]) => Promise<void>; onClose: () => void; stall: string; things: Missing[] }) {
  const [quantities, setQuantities] = useState<Record<string, number>>(Object.fromEntries(things.map(({ id, quantity }) => [id, quantity])));
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const hasChoice = things.length > 1 || things[0].quantity > 1;
  const choose = (id: string, quantity: number) => setQuantities((before) => ({ ...before, [id]: quantity }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const arrived = things.map(({ id }) => ({ itemId: id, quantity: quantities[id] })).filter(({ quantity }) => quantity);

    if (!arrived.length) {
      setError("Choose what is here now.");
      return;
    }

    setIsSaving(true);
    setError("");

    try {
      await onArrived(arrived);
    } catch (caught) {
      setError(problemsFrom(caught, "We couldn’t save that. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={hasChoice ? "What is here now?" : "Did it arrive?"}>
      <form className="mt-3 grid gap-5" onSubmit={submit}>
        {hasChoice ? (
          <fieldset>
            <legend className="sr-only">What is here now</legend>
            <ul className="border-b border-line">
              {things.map(({ id, optionLabel, productTitle, quantity }) => (
                <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-t border-line py-3" key={id}>
                  <label className="flex min-w-0 flex-1 basis-60 cursor-pointer gap-3 py-1">
                    <input checked={quantities[id] > 0} className="tick mt-[3px]" onChange={() => choose(id, quantities[id] ? 0 : quantity)} type="checkbox" />
                    <span className="min-w-0 break-words">
                      <span className="block font-medium">{productTitle}</span>
                      {optionLabel ? <span className="block text-sm text-muted">{optionLabel}</span> : null}
                    </span>
                  </label>
                  {quantities[id] && quantity > 1 ? (
                    <select aria-label={`How many of ${productTitle}`} className="field ml-[30px] h-11 w-28 sm:ml-0" onChange={({ target }) => choose(id, Number(target.value))} value={quantities[id]}>
                      {Array.from({ length: quantity }, (_, index) => (
                        <option key={index} value={index + 1}>
                          {index + 1} of {quantity}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </li>
              ))}
            </ul>
          </fieldset>
        ) : null}
        <p>
          We tell {stall} that you have it now. You don’t get money back for it, or for the delivery. You can’t say again that it never came, but you have {RETURN_DAYS} days to return it.
          {hasChoice ? " Leave out what is still missing, and we go on with that." : ""}
        </p>
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : "Yes, I have it"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Close
          </button>
        </div>
      </form>
    </Dialog>
  );
}
