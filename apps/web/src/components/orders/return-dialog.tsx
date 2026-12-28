"use client";

import { FormEvent, useId, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { PhotoPicker } from "@/components/ui/photo-picker";
import { Notice } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { formatDays, formatMoney, messageFrom } from "@/lib/format";
import type { BuyerOrderDetail } from "@/lib/orders";
import { priceReturn, reasons, Returnable, ReturnPhoto, ReturnReason, ReturnWish } from "@/lib/returns";

const MOST_PHOTOS = 4;

/** Asks what the buyer wants to give back to one stall, or what never came, and says what they get for it. */
export function ReturnDialog({
  offer: offerNow,
  onAsk,
  onClose,
  order,
  startReason = "",
  startWith,
  upload
}: {
  offer: Returnable;
  onAsk: (wish: ReturnWish) => Promise<void>;
  onClose: () => void;
  order: BuyerOrderDetail;
  startReason?: ReturnReason | "";
  /** What is in the parcel whose button opened this. */
  startWith: string[];
  upload: (file: string) => Promise<ReturnPhoto>;
}) {
  const id = useId();
  // What it opened with. The API says so when that isn't right any more.
  const [offer] = useState(offerNow);
  const [reason, setReason] = useState(startReason);
  const neverCame = reason === "NOT_ARRIVED";
  const rows = offer.items
    .filter(({ canBeMissing }) => canBeMissing || !neverCame)
    .map((item) => ({ ...item, thing: order.items.find((thing) => thing.id === item.itemId)! }));
  const [quantities, setQuantities] = useState<Record<string, number>>(() => {
    const start = rows.filter(({ itemId }) => startWith.includes(itemId));

    // Usually the whole parcel is missing.
    return start.length === 1 || neverCame ? Object.fromEntries(start.map(({ amountsCents, itemId }) => [itemId, amountsCents.length])) : {};
  });
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<ReturnPhoto[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showsProblems, setShowsProblems] = useState(false);
  const [error, setError] = useState("");
  /** What the API said about the note, until someone changes it. */
  const [refusal, setRefusal] = useState("");
  const { name: stall } = rows[0].thing.store;
  const { currency } = order.totals;
  const chosen = rows.flatMap(({ itemId }) => (quantities[itemId] ? [{ itemId, quantity: quantities[itemId] }] : []));
  const { amountCents, deliveryCents } = priceReturn(offer, chosen, reason || undefined);
  const stallPays = reasons.find(({ value }) => value === reason)?.fromStall;
  const nothingProblem = chosen.length ? undefined : neverCame ? "Choose what hasn’t arrived." : "Choose what you want to return.";
  const reasonProblem = reason ? undefined : "Choose why you’re returning it.";

  function choose(itemId: string, quantity: number) {
    const { [itemId]: _before, ...others } = quantities;

    setQuantities(quantity ? { ...others, [itemId]: quantity } : others);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowsProblems(true);
    setError("");
    const { elements } = event.currentTarget;
    const focus = (name: string) => {
      const found = elements.namedItem(name);
      (found instanceof RadioNodeList ? (found[0] as HTMLElement) : (found as HTMLElement | null))?.focus();
    };

    if (nothingProblem || !reason) {
      focus(nothingProblem ? "thing" : "reason");
      return;
    }

    setIsSaving(true);

    try {
      await onAsk({ storeId: offer.storeId, items: chosen, reason, note: note.trim() || undefined, photoIds: neverCame ? [] : photos.map((photo) => photo.id), amountCents });
    } catch (caught) {
      const aboutNote = caught instanceof ApiError ? caught.fields.find(({ field }) => field === "note") : undefined;

      setIsSaving(false);

      if (aboutNote) {
        setRefusal(aboutNote.messages.join(" "));
        focus("note");
      } else {
        setError(messageFrom(caught, "We couldn’t send that. Please try again."));
      }
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={neverCame ? `Tell ${stall} what hasn’t arrived` : `Return something to ${stall}`}>
      <form className="mt-4 grid gap-6" noValidate onSubmit={submit}>
        <fieldset aria-describedby={showsProblems && nothingProblem ? `${id}-things` : undefined}>
          <legend className="text-sm font-medium">{neverCame ? "What hasn’t arrived?" : "What do you want to return?"}</legend>
          <ul className="mt-2 border-b border-line">
            {rows.map(({ amountsCents, itemId, thing, until }) => {
              const quantity = quantities[itemId] ?? 0;

              return (
                <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-t border-line py-3" key={itemId}>
                  <label className="flex min-w-0 flex-1 basis-60 cursor-pointer gap-3 py-1">
                    <input checked={quantity > 0} className="tick mt-[3px]" name="thing" onChange={() => choose(itemId, quantity ? 0 : amountsCents.length)} type="checkbox" />
                    <span className="min-w-0 break-words">
                      <span className="block font-medium">{thing.productTitle}</span>
                      {thing.optionLabel ? <span className="block text-sm text-muted">{thing.optionLabel}</span> : null}
                      <span className="block text-sm text-muted">
                        {formatMoney(amountsCents[(quantity || amountsCents.length) - 1], currency)} back{until ? `, until ${formatDays(until, until)}` : ""}
                      </span>
                    </span>
                  </label>
                  {quantity && amountsCents.length > 1 ? (
                    <select
                      aria-label={`How many of ${thing.productTitle}`}
                      className="field ml-[30px] h-11 w-28 sm:ml-0"
                      onChange={(event) => choose(itemId, Number(event.target.value))}
                      value={quantity}
                    >
                      {amountsCents.map((_, index) => (
                        <option key={index} value={index + 1}>
                          {index + 1} of {amountsCents.length}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {showsProblems && nothingProblem ? (
            <p className="mt-1.5 text-sm text-tomato" id={`${id}-things`}>
              {nothingProblem}
            </p>
          ) : null}
        </fieldset>

        <Field label="Why?" problem={showsProblems ? reasonProblem : undefined} problemId={`${id}-reason`}>
          <select
            aria-describedby={showsProblems && reasonProblem ? `${id}-reason` : undefined}
            aria-invalid={showsProblems && Boolean(reasonProblem)}
            className="field"
            name="reason"
            onChange={(event) => setReason(event.target.value as ReturnReason | "")}
            value={reason}
          >
            <option value="">Choose one</option>
            {reasons
              .filter(({ value }) => value !== "NOT_ARRIVED" || offer.items.some(({ canBeMissing }) => canBeMissing))
              .map(({ label, value }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </select>
        </Field>

        <Field hint={`${stall} reads this. You can leave it empty.`} label="Tell them more" problem={refusal || undefined} problemId={`${id}-note`}>
          <textarea
            aria-describedby={refusal ? `${id}-note` : undefined}
            aria-invalid={Boolean(refusal)}
            className="field"
            maxLength={600}
            name="note"
            onChange={(event) => {
              setRefusal("");
              setNote(event.target.value);
            }}
            rows={3}
            value={note}
          />
        </Field>

        <div hidden={neverCame}>
          <PhotoPicker
            hint={stallPays ? "Show what is wrong with it. That often gets you a faster answer." : `Up to ${MOST_PHOTOS}, if there is something to show.`}
            isDisabled={isSaving}
            label="Photos"
            most={MOST_PHOTOS}
            onBusy={setIsAdding}
            onChange={setPhotos}
            photos={photos}
            upload={upload}
          />
        </div>

        {chosen.length && reason ? (
          <div className="bg-linen px-4 py-3">
            <p>
              {neverCame ? "If it doesn’t turn up, you get " : "You get "}
              <strong className="font-semibold">{formatMoney(amountCents, currency)}</strong> back{neverCame ? "" : ` when ${stall} has it`}
              {deliveryCents ? `, with the ${formatMoney(deliveryCents, currency)} you paid for delivery` : ""}.
            </p>
            <p className="mt-1 text-sm text-muted">
              {neverCame
                ? `${stall} has 3 days to find out where it is. After that, we look at it ourselves.`
                : `${stallPays ? `${stall} pays the postage to get it back.` : "You pay the postage to send it back."} Don’t send anything before they tell you where to.`}
            </p>
          </div>
        ) : null}
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving || isAdding} type="submit">
            {isSaving ? "Sending..." : `Ask ${stall.length > 20 ? "the stall" : stall}`}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Close
          </button>
        </div>
      </form>
    </Dialog>
  );
}
