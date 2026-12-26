"use client";

import { useCallback } from "react";
import { useOwnData } from "@/components/auth/use-own-data";
import { PayoutStatus } from "@/components/payouts/payout-status";
import Link from "@/components/ui/link";
import { Loading, Notice, PageHead, SummaryRow } from "@/components/ui/states";
import { formatDate, formatDay, formatMoney } from "@/lib/format";
import { getSellerPayout, StatementLine } from "@/lib/payouts";

/** Every sale and refund in one payout, and where the money went. */
export function PayoutStatement({ id }: { id: string }) {
  const { data: payout, error, isLoading, reload } = useOwnData(
    useCallback((accessToken: string) => getSellerPayout(accessToken, id), [id]),
    "We couldn’t load this payout. Please try again."
  );
  const back = (
    <Link className="mb-2 inline-block py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href="/dashboard/seller/payouts">
      Back to your payouts
    </Link>
  );

  if (!payout) {
    return (
      <>
        {back}
        <PageHead title="Payout" />
        {isLoading ? (
          <Loading>Loading this payout...</Loading>
        ) : (
          <Notice className="mt-6">
            {error}{" "}
            <button className="link" onClick={() => void reload()} type="button">
              Try again
            </button>
          </Notice>
        )}
      </>
    );
  }

  const { account, amountCents, day, failureReason, lines, reference, totals } = payout;

  return (
    <div className="max-w-3xl">
      {back}
      <PageHead title={formatMoney(amountCents, "USD")}>
        <p>Payout of Friday {formatDay(day)}</p>
      </PageHead>
      <p className="mt-4">
        <PayoutStatus payout={payout} />
      </p>
      {failureReason ? (
        <Notice className="mt-4">
          {failureReason} The money is still yours, and we send it again. Please{" "}
          <Link className="link" href="/dashboard/seller/payouts">
            check your details
          </Link>
          .
        </Notice>
      ) : null}
      {account ? (
        <p className="mt-2">
          To {account.bank}, the account of {account.holder} that ends in {account.ending}.{reference ? ` The reference is ${reference}.` : ""}
        </p>
      ) : null}

      <dl className="mt-8 max-w-sm border-y border-line py-3">
        <SummaryRow label="Your things" value={formatMoney(totals.itemsCents, "USD")} />
        <SummaryRow label="Delivery" value={formatMoney(totals.deliveryCents, "USD")} />
        <SummaryRow label="Marketplace fee" value={formatMoney(0 - totals.feeCents, "USD")} />
        <SummaryRow className="mt-2 border-t border-line pt-3 font-semibold" label="You get" value={formatMoney(amountCents, "USD")} />
      </dl>

      <h2 className="mt-10 text-[1.375rem]">What is in it</h2>
      <ul className="mt-3 border-b border-line">
        {lines.map((line) => (
          <li className="flex items-baseline justify-between gap-6 border-t border-line py-2.5" key={line.id}>
            <div className="min-w-0">
              <p className="truncate font-medium">{line.orderNumber}</p>
              <p className="text-sm text-muted">
                {line.amountCents < 0 ? "Given back" : "Sold"} {formatDate(line.createdAt)}: {describe(line)}
              </p>
            </div>
            <p className="flex-none font-semibold">{formatMoney(line.amountCents, "USD")}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function describe({ deliveryCents, feeCents, itemsCents }: StatementLine) {
  const parts: [string, number][] = [
    ["things", itemsCents],
    ["delivery", deliveryCents],
    ["fee", -feeCents]
  ];

  return parts
    .filter(([, cents]) => cents)
    .map(([name, cents]) => `${name} ${formatMoney(cents, "USD")}`)
    .join(", ");
}
