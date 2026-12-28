"use client";

import { FormEvent, useId, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import Link from "@/components/ui/link";
import { Notice } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { formatMoney, messageFrom, toCents } from "@/lib/format";
import type { GiveBackChoice, MoneyLeft } from "@/lib/refunds";
import { isMissing, OrderReturn } from "@/lib/returns";

const DELIVERY = "delivery";
const SHORTEST_REASON = 5;

export type RefundableThing = { id: string; name: string; optionLabel: string | null; status: string };

type Row = { id: string; name: string; optionLabel: string | null; leftCents: number; status?: string };

const isClosed = (status?: string) => status === "CANCELLED" || status === "REFUNDED";
const wasSent = (status?: string) => status === "SHIPPED" || status === "DELIVERED" || status === "REFUNDED";

/**
 * Lets a seller or an administrator choose what the buyer gets back from one stall's part of an order.
 * It keeps what it opened with. When a lost answer makes someone press again, the API can tell that it was already done.
 */
export function GiveBackDialog({
  answerFirst,
  currency,
  forReturn: returnNow,
  left: leftNow,
  onClose,
  onGiveBack,
  startWith,
  things: thingsNow,
  title
}: {
  /** The return that the buyer waits for, and where to answer it, when this isn't about that one. */
  answerFirst?: { href: string; one: OrderReturn };
  currency: string;
  /** What the buyer gives back for it. It then starts with what they were promised. */
  forReturn?: OrderReturn;
  left: MoneyLeft;
  onClose: () => void;
  onGiveBack: (choice: GiveBackChoice) => Promise<void>;
  /** The thing whose button opened this. Everything when it was a button for the whole parcel. */
  startWith?: string;
  things: RefundableThing[];
  title: string;
}) {
  const id = useId();
  const [{ forReturn, left, things }] = useState({ forReturn: returnNow, left: leftNow, things: thingsNow });
  // It has to be on its way at least, or here without the buyer having said so. After a refund, someone has decided about that already.
  const canRestock = forReturn?.status === "ACCEPTED" || (Boolean(forReturn?.sentAt) && forReturn?.status !== "REFUNDED");
  const everything: Row[] = [
    ...things.map((thing) => ({ ...thing, leftCents: left.items.find(({ itemId }) => itemId === thing.id)?.amountCents ?? 0 })),
    { id: DELIVERY, name: "Delivery", optionLabel: null, leftCents: left.deliveryCents }
  ];
  const rows = everything.filter((row) => row.leftCents > 0 || (row.id !== DELIVERY && !isClosed(row.status) && !wasSent(row.status)));
  const delivery = rows.find(({ id }) => id === DELIVERY);
  const sentSomething = things.some(({ status }) => wasSent(status));
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    if (forReturn) {
      return startWithMissing(rows, forReturn.missing);
    }

    const starts = rows.filter((row) => row.id !== DELIVERY && (!startWith || row.id === startWith));

    return followWithDelivery({}, Object.fromEntries(starts.map((row) => [row.id, inDollars(row.leftCents)])));
  });
  const [restock, setRestock] = useState(canRestock && Boolean(forReturn?.sentAt) && forReturn?.reason !== "FAULTY");
  const [reason, setReason] = useState(forReturn ? (isMissing(forReturn) ? "It never arrived." : "For your return.") : "");
  const [showsProblems, setShowsProblems] = useState(false);
  const [error, setError] = useState("");
  /** What the API said about the reason, until someone changes it. */
  const [refusal, setRefusal] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const chosen = rows.filter((row) => amounts[row.id] !== undefined);
  const problemWith = (row: Row) => {
    const cents = toCents(amounts[row.id]);

    if (cents === undefined || (!cents && row.leftCents)) return "Enter an amount, such as 12.50.";

    return cents > row.leftCents ? `The most you can give back is ${formatMoney(row.leftCents, currency)}.` : undefined;
  };
  const totalCents = chosen.reduce((total, row) => total + (toCents(amounts[row.id]) ?? 0), 0);
  const reasonProblem = reason.trim().length < SHORTEST_REASON ? "Tell the buyer why, in 5 characters or more." : refusal || undefined;

  /** When nothing will be sent any more, the buyer gets the money for the delivery back too. */
  function followWithDelivery(before: Record<string, string>, after: Record<string, string>) {
    const sendsNothing = (chosenAmounts: Record<string, string>) =>
      !sentSomething && rows.every((row) => row.id === DELIVERY || isClosed(row.status) || chosenAmounts[row.id] !== undefined);

    if (!delivery || sendsNothing(before) === sendsNothing(after)) return after;

    const { [DELIVERY]: _delivery, ...things } = after;

    return sendsNothing(after) ? { ...things, [DELIVERY]: inDollars(delivery.leftCents) } : things;
  }

  function toggle(row: Row) {
    setAmounts((before) => {
      const { [row.id]: current, ...others } = before;
      const after = current === undefined ? { ...others, [row.id]: inDollars(row.leftCents) } : others;

      return row.id === DELIVERY ? after : followWithDelivery(before, after);
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setShowsProblems(true);
    const form = event.currentTarget;
    const wrong = chosen.find(problemWith);

    if (!chosen.length) {
      setError("Choose what to give money back for.");
      return;
    }

    if (wrong || reasonProblem) {
      (form.elements.namedItem(wrong ? `amount-${wrong.id}` : "reason") as HTMLElement | null)?.focus();
      return;
    }

    const cents = (row: Row) => toCents(amounts[row.id])!;
    setIsSaving(true);

    try {
      await onGiveBack({
        items: chosen.filter((row) => row.id !== DELIVERY).map((row) => ({ itemId: row.id, amountCents: cents(row), status: row.status! })),
        deliveryCents: chosen.filter((row) => row.id === DELIVERY).reduce((_, row) => cents(row), 0),
        leftCents: left.totalCents,
        reason: reason.trim(),
        endsReturn: forReturn && { returnId: forReturn.id, missingCents: forReturn.missing.totalCents, restock }
      });
    } catch (caught) {
      const aboutReason = caught instanceof ApiError ? caught.fields.find(({ field }) => field === "reason") : undefined;

      setIsSaving(false);

      if (aboutReason) {
        setRefusal(aboutReason.messages.join(" "));
        (form.elements.namedItem("reason") as HTMLElement | null)?.focus();
      } else {
        setError(messageFrom(caught, "We couldn’t save that. Please try again."));
      }
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={title}>
      <form className="mt-4 grid gap-5" noValidate onSubmit={submit}>
        {answerFirst ? (
          <p className="border-l-[3px] border-marigold bg-linen px-4 py-3">
            {isMissing(answerFirst.one) ? "The buyer says that something in this order never arrived." : "The buyer is returning something from this order."} Give the money for that{" "}
            <Link className="link" href={answerFirst.href} onClick={onClose}>
              {isMissing(answerFirst.one) ? "in your answer" : "from the return"}
            </Link>
            , so that it isn’t paid twice.
          </p>
        ) : null}
        <fieldset>
          <legend className="text-muted">Choose what the buyer gets money back for. The amounts are what they really paid.</legend>
          <ul className="mt-3 border-b border-line">
            {rows.map((row) => {
              const isChosen = amounts[row.id] !== undefined;
              const problem = isChosen && showsProblems ? problemWith(row) : undefined;

              return (
                <li className="grid gap-x-6 gap-y-2 border-t border-line py-3 sm:grid-cols-[minmax(0,1fr)_150px] sm:items-start" key={row.id}>
                  <label className="flex min-w-0 cursor-pointer gap-3 py-1">
                    <input checked={isChosen} className="tick mt-[3px]" onChange={() => toggle(row)} type="checkbox" />
                    <span className="min-w-0 break-words">
                      <span className="block font-medium">{row.name}</span>
                      {row.optionLabel ? <span className="block text-sm text-muted">{row.optionLabel}</span> : null}
                      <span className="block text-sm text-muted">{row.leftCents ? `${formatMoney(row.leftCents, currency)} left to give back` : "The buyer paid nothing for it"}</span>
                    </span>
                  </label>
                  {isChosen && row.leftCents ? (
                    <div className="pl-8 sm:pl-0">
                      <input
                        aria-describedby={`${id}-${row.id}`}
                        aria-invalid={Boolean(problem)}
                        aria-label={`Dollars back for ${row.name}`}
                        className="field h-11"
                        inputMode="decimal"
                        name={`amount-${row.id}`}
                        onChange={(event) => setAmounts((current) => ({ ...current, [row.id]: event.target.value }))}
                        value={amounts[row.id]}
                      />
                    </div>
                  ) : null}
                  {isChosen ? (
                    <p className={`pl-8 text-sm sm:col-span-2 ${problem ? "text-tomato" : "text-muted"}`} id={`${id}-${row.id}`}>
                      {problem ?? whatHappens(row, toCents(amounts[row.id]))}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </fieldset>
        {canRestock ? (
          <label className="flex cursor-pointer gap-3">
            <input checked={restock} className="tick mt-[3px]" onChange={() => setRestock((before) => !before)} type="checkbox" />
            <span>
              <span className="block font-medium">Put it back in the shop</span>
              <span className="block text-sm text-muted">Only when it’s back, and as good as new.</span>
            </span>
          </label>
        ) : null}
        <Field hint="The buyer reads this in an email and on their order." label="Reason" problem={showsProblems ? reasonProblem : undefined} problemId={`${id}-reason`}>
          <textarea
            aria-describedby={showsProblems && reasonProblem ? `${id}-reason` : undefined}
            aria-invalid={showsProblems && Boolean(reasonProblem)}
            className="field"
            maxLength={300}
            name="reason"
            onChange={(event) => {
              setRefusal("");
              setReason(event.target.value);
            }}
            rows={3}
            value={reason}
          />
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : totalCents || !chosen.length ? `Give back ${formatMoney(totalCents, currency)}` : "Cancel it"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Close
          </button>
        </div>
      </form>
    </Dialog>
  );

  function whatHappens(row: Row, cents?: number) {
    if (row.id === DELIVERY || isClosed(row.status) || cents === undefined) return "";
    if (cents < row.leftCents) return "It stays in the order.";

    if (canRestock || (forReturn && isMissing(forReturn))) return "It’s marked as refunded.";

    return wasSent(row.status) ? "It’s marked as refunded, and stays with the buyer." : "It’s cancelled and goes back in the shop, so don’t send it.";
  }
}

/** What the buyer was promised and didn't get yet. */
function startWithMissing(rows: Row[], { deliveryCents, items }: MoneyLeft) {
  return Object.fromEntries(
    rows.flatMap((row) => {
      const cents = row.id === DELIVERY ? deliveryCents : items.find(({ itemId }) => itemId === row.id)?.amountCents;

      return cents ? [[row.id, inDollars(cents)]] : [];
    })
  );
}

const inDollars = (cents: number) => (cents / 100).toFixed(2);
