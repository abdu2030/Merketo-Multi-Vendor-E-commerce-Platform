"use client";

import { FormEvent, useCallback, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { PayoutStatus } from "@/components/payouts/payout-status";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import Link from "@/components/ui/link";
import { Empty, Loading, Notice, PageHead, SummaryRow } from "@/components/ui/states";
import { usePages } from "@/components/ui/use-pages";
import { AdminPayout, getAdminPayouts, markPayoutFailed, markPayoutSent } from "@/lib/admin-payouts";
import { formatDate, formatDay, formatMoney, plural, problemsFrom } from "@/lib/format";

const DAY = 86_400_000;
/** How long the page warns that a stall has other details than before. */
const DAYS_TO_WARN = 30;

/** Who has to be paid, and who was. The money itself moves at the marketplace's bank. */
export function AdminPayouts() {
  const { accessToken } = useAuth();
  const { refresh, stats } = useAdmin();
  const [showsSent, setShowsSent] = useState(false);
  const { change, error, isLoading, news, reload, showMore, shown } = usePages(
    useCallback((page: number) => getAdminPayouts(accessToken, page, showsSent), [accessToken, showsSent]),
    "We couldn’t load the payouts. Please try again."
  );
  const [open, setOpen] = useState<{ payout: AdminPayout; step: "failed" | "sent" } | null>(null);

  async function save(request: Promise<void>, text: string) {
    await change(request, text);
    await refresh();
    setOpen(null);
  }

  return (
    <>
      <PageHead title="Payouts">
        <p>Every Friday this fills up with what each stall gets. Send the money from the marketplace’s bank, then say here that you sent it.</p>
      </PageHead>
      {news ? (
        <Notice className="mt-6" tone={news.tone}>
          {news.text}
        </Notice>
      ) : null}
      <div className="mt-6 flex flex-wrap gap-2">
        {[false, true].map((sent) => (
          <button aria-pressed={showsSent === sent} className="chip" key={String(sent)} onClick={() => setShowsSent(sent)} type="button">
            {sent ? "Sent" : `To send${stats ? ` (${stats.unsentPayouts})` : ""}`}
          </button>
        ))}
      </div>
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {!shown && isLoading ? <Loading>Loading the payouts...</Loading> : null}
      {shown?.items.length ? (
        <>
          <p className="mt-6 text-muted">
            {plural(shown.count, "payout")}, {formatMoney(shown.totalCents, "USD")} in all.
          </p>
          <ul aria-busy={isLoading} className="mt-3 max-w-3xl border-b border-line">
            {shown.items.map((payout) => (
              <PayoutRow key={payout.id} onOpen={(step) => setOpen({ payout, step })} payout={payout} />
            ))}
          </ul>
        </>
      ) : shown ? (
        <div className="mt-6">
          <Empty title={showsSent ? "Nothing was sent yet" : "No payouts to send"}>
            {showsSent ? "Payouts that you sent show up here." : "The next ones are here on Friday, for the stalls that have something to get."}
          </Empty>
        </div>
      ) : null}
      {shown?.hasMore ? (
        <button className="btn btn-outline btn-small mt-8" disabled={isLoading} onClick={() => void showMore()} type="button">
          {isLoading ? "Loading..." : "Show more payouts"}
        </button>
      ) : null}

      {open?.step === "sent" ? (
        <SentDialog
          onClose={() => setOpen(null)}
          onSent={(reference) =>
            save(markPayoutSent(accessToken!, open.payout.id, { accountId: open.payout.sendTo!.accountId, reference, updatedAt: open.payout.updatedAt }), `Saved. We told ${open.payout.store.name} that the money is on its way.`)
          }
          payout={open.payout}
        />
      ) : null}
      {open?.step === "failed" ? (
        <DecisionDialog
          action="Tell the stall"
          needsReason
          onClose={() => setOpen(null)}
          onDecide={(reason) => save(markPayoutFailed(accessToken!, open.payout.id, { reason: reason!, updatedAt: open.payout.updatedAt }), `Saved. We told ${open.payout.store.name} why.`)}
          reasonLabel="What went wrong?"
          text="The stall reads this in an email, so that they can correct their details. The payout stays in your list until it is sent."
          title={`${formatMoney(open.payout.amountCents, "USD")} didn’t get to ${open.payout.store.name}?`}
        />
      ) : null}
    </>
  );
}

function PayoutRow({ onOpen, payout }: { onOpen: (step: "failed" | "sent") => void; payout: AdminPayout }) {
  const { amountCents, day, failureReason, reference, sendTo, sentTo, status, store } = payout;
  const forWhom = <span className="sr-only"> ({store.name}, Friday {formatDay(day)})</span>;

  return (
    <li className="border-t border-line py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <h2 className="break-words text-xl">
            {store.isOpen ? (
              <Link className="hover:underline" href={`/stalls/${store.slug}`}>
                {store.name}
              </Link>
            ) : (
              store.name
            )}
          </h2>
          <p className="text-sm text-muted">Friday {formatDay(day)}</p>
        </div>
        <p className="figure text-2xl">{formatMoney(amountCents, "USD")}</p>
      </div>
      {status === "PENDING" ? null : (
        <div className="mt-2 text-sm">
          <PayoutStatus payout={payout} />
          <p className="break-words">
            {failureReason ?? (sentTo ? `To ${sentTo.bank}, ${sentTo.holder}, ends in ${sentTo.ending}${reference ? `, reference ${reference}` : ""}` : "")}
          </p>
        </div>
      )}
      {store.isOpen ? null : <Notice className="mt-3">This stall is suspended. Make sure that it should get this.</Notice>}
      {sendTo ? (
        <dl className="mt-3 max-w-md">
          <SummaryRow label="Bank or service" value={sendTo.bank} />
          <SummaryRow label="Name" value={sendTo.holder} />
          <SummaryRow label="Number" value={<span className="font-semibold">{sendTo.number}</span>} />
        </dl>
      ) : null}
      {sendTo?.changedAt && Date.now() - Date.parse(sendTo.changedAt) < DAYS_TO_WARN * DAY ? (
        <Notice className="mt-3 max-w-xl">The stall changed this on {formatDate(sendTo.changedAt)}. If it looks odd, ask them before you send anything.</Notice>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        {sendTo ? (
          <button className="btn btn-small" onClick={() => onOpen("sent")} type="button">
            I sent it{forWhom}
          </button>
        ) : null}
        {status === "FAILED" ? null : (
          <button className="link text-sm" onClick={() => onOpen("failed")} type="button">
            {status === "PAID" ? "The money came back" : "I can’t send it"}
            {forWhom}
          </button>
        )}
      </div>
    </li>
  );
}

function SentDialog({ onClose, onSent, payout: { amountCents, sendTo, store } }: { onClose: () => void; onSent: (reference?: string) => Promise<void>; payout: AdminPayout }) {
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSaving(true);

    try {
      await onSent(reference.trim() || undefined);
    } catch (caught) {
      setError(problemsFrom(caught, "We couldn’t save this. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={`You sent ${formatMoney(amountCents, "USD")} to ${store.name}?`}>
      <form className="mt-3 grid gap-5" onSubmit={save}>
        <p className="break-words">
          To {sendTo!.bank}, {sendTo!.holder}, {sendTo!.number}. This only writes down that you did. The stall gets an email that the money is on its way.
        </p>
        <Field hint="What the bank calls this transfer. The stall sees it too." label="Reference (optional)">
          <input autoComplete="off" className="field" onChange={(event) => setReference(event.target.value)} value={reference} />
        </Field>
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : "Yes, I sent it"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
