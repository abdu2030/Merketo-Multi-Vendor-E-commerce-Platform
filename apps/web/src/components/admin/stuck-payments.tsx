"use client";

import { useCallback, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { DecisionDialog } from "@/components/admin/decision-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { Empty, Loading, Notice, PageHead, SummaryRow } from "@/components/ui/states";
import { usePages } from "@/components/ui/use-pages";
import { formatDate, formatMoney } from "@/lib/format";
import { getStuckPayments, settleStuckPayment, StuckPayment } from "@/lib/stuck-payments";

/** People who paid and have no order, and whose money doesn't get back to them. */
export function StuckPayments() {
  const { accessToken } = useAuth();
  const { refresh } = useAdmin();
  const { change, error, isLoading, news, reload, showMore, shown } = usePages(
    useCallback((page: number) => getStuckPayments(accessToken, page), [accessToken]),
    "We couldn’t load the payments. Please try again."
  );
  const [settling, setSettling] = useState<StuckPayment | null>(null);

  async function settle() {
    await change(settleStuckPayment(accessToken!, settling!.id), "Saved. The buyer has this money.");
    await refresh();
    setSettling(null);
  }

  return (
    <>
      <PageHead title="Stuck payments">
        <p>These people paid, and we couldn’t make their order. We gave the money back, but it doesn’t get to them.</p>
      </PageHead>
      {news ? (
        <Notice className="mt-6" tone={news.tone}>
          {news.text}
        </Notice>
      ) : null}
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void reload()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {!shown && isLoading ? <Loading>Loading the payments...</Loading> : null}
      {shown?.items.length ? (
        <ul aria-busy={isLoading} className="mt-6 max-w-3xl border-b border-line">
          {shown.items.map((payment) => (
            <PaymentRow key={payment.id} onSettle={() => setSettling(payment)} payment={payment} />
          ))}
        </ul>
      ) : shown ? (
        <div className="mt-6">
          <Empty title="No payment is stuck">One shows up here when we can’t make an order, and the refund doesn’t get to the buyer.</Empty>
        </div>
      ) : null}
      {shown?.hasMore ? (
        <button className="btn btn-outline btn-small mt-8" disabled={isLoading} onClick={() => void showMore()} type="button">
          {isLoading ? "Loading..." : "Show more payments"}
        </button>
      ) : null}

      {settling ? (
        <DecisionDialog
          action="The buyer has it"
          needsReason={false}
          onClose={() => setSettling(null)}
          onDecide={settle}
          text="Only say so when you have paid the buyer yourself, for example with a bank transfer, and Stripe shows that this refund didn’t get through. We won’t send this money any more."
          title={`${nameOf(settling)} has ${formatMoney(settling.amountCents, settling.currency)} back?`}
        />
      ) : null}
    </>
  );
}

function PaymentRow({ onSettle, payment }: { onSettle: () => void; payment: StuckPayment }) {
  const { amountCents, buyer, createdAt, currency, isRefused, stripeRef, whyNoOrder } = payment;

  return (
    <li className="border-t border-line py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <h2 className="break-words text-xl">{nameOf(payment)}</h2>
          {buyer?.email ? (
            <a className="link break-all text-sm" href={`mailto:${buyer.email}`}>
              {buyer.email}
            </a>
          ) : null}
        </div>
        <p className="figure text-2xl">{formatMoney(amountCents, currency)}</p>
      </div>
      <p className="mt-3 max-w-xl">
        {isRefused
          ? "Their bank refused the refund, so the money is back with us. Ask the buyer where they want it, pay them yourself, and then say so here."
          : "Stripe hasn’t taken this refund yet, and we ask again every 10 minutes. If that doesn’t help, give it back on Stripe’s own website, and it goes away here by itself. We don’t hear it when their bank refuses that one, so look there again a few days later. Or pay the buyer yourself, and say so here."}
      </p>
      <dl className="mt-3 max-w-xl">
        <SummaryRow label="Paid" value={formatDate(createdAt)} />
        <SummaryRow label="Why there’s no order" value={whyNoOrder} />
        <SummaryRow label={isRefused ? "Refund in Stripe" : "Payment in Stripe"} value={<span className="break-all">{stripeRef}</span>} />
      </dl>
      <button className="btn btn-outline btn-small mt-4" onClick={onSettle} type="button">
        The buyer has it<span className="sr-only"> ({nameOf(payment)})</span>
      </button>
    </li>
  );
}

const nameOf = ({ buyer }: StuckPayment) => buyer?.fullName ?? "Someone without an account";
