"use client";

import { useOwnData } from "@/components/auth/use-own-data";
import { PayoutStatus } from "@/components/payouts/payout-status";
import { FeeWords } from "@/components/sellers/fee-words";
import { PayoutDetails } from "@/components/sellers/payout-details";
import { useSeller } from "@/components/sellers/seller-shell";
import Link from "@/components/ui/link";
import { Figure, Figures, Loading, Notice, PageHead } from "@/components/ui/states";
import { useOnReturn } from "@/components/ui/use-on-return";
import { getFees } from "@/lib/fees";
import { formatDate, formatDay, formatDays, formatMoney, plural } from "@/lib/format";
import { DAYS_AFTER_ARRIVAL, getPayoutAccount, getSellerPayouts, WaitingOrder, WaitingOrders } from "@/lib/payouts";

async function getPage(accessToken: string) {
  const [payouts, account, fees] = await Promise.all([getSellerPayouts(accessToken), getPayoutAccount(accessToken), getFees().catch(() => null)]);

  return { ...payouts, account, fees };
}

/** What a stall gets next, what comes later, and what it got before. */
export function SellerPayouts() {
  const { refresh } = useSeller();
  const { data, error, isLoading, reload } = useOwnData(getPage, "We couldn’t load your payouts. Please try again.");
  const notice = error ? (
    <Notice className="mt-6">
      {error}{" "}
      <button className="link" onClick={() => void reload()} type="button">
        Try again
      </button>
    </Notice>
  ) : null;

  useOnReturn(reload);

  if (!data) {
    return (
      <>
        <PageHead title="Payouts" />
        {isLoading ? <Loading>Loading your payouts...</Loading> : notice}
      </>
    );
  }

  const { account, fees, later, next, paidCents, payouts } = data;
  const friday = `Friday ${formatDays(next.day, next.day)}`;
  const failed = payouts.filter(({ status }) => status === "FAILED");

  return (
    <>
      <PageHead title="Payouts">
        <p>
          We pay you every Friday, for orders that arrived at least {DAYS_AFTER_ARRIVAL} days before. {fees ? <FeeWords fees={fees} /> : null} When a fee changes, what you sold
          before keeps the old one.
        </p>
      </PageHead>
      {notice}
      {account ? null : (
        <Notice className="mt-6">
          Tell us where your money should go. Until then we can’t pay you.{" "}
          <a className="link" href="#payout-details">
            Go to your details
          </a>
        </Notice>
      )}
      {failed.map(({ amountCents, day, id }) => (
        <Notice className="mt-6" key={id}>
          Your payout of {formatMoney(amountCents, "USD")} on {formatDay(day)} didn’t get through.{" "}
          <Link className="link" href={`/dashboard/seller/payouts/${id}`}>
            See why
          </Link>
        </Notice>
      ))}

      <div className="my-10">
        <Figures>
          <Figure label="Next payout" note={next.amountCents > 0 ? friday : "Nothing is ready yet"} value={formatMoney(Math.max(next.amountCents, 0), "USD")} />
          <Figure label="Later" note={plural(later.count, "order")} value={formatMoney(later.amountCents, "USD")} />
          <Figure label="Sent to you so far" note={plural(payouts.filter(({ status }) => status === "PAID").length, "payout")} value={formatMoney(paidCents, "USD")} />
        </Figures>
      </div>
      {next.amountCents < 0 ? (
        <p className="mb-10 max-w-2xl border-l-[3px] border-marigold bg-linen px-4 py-3">
          More went back to buyers than you earned since your last payout. {formatMoney(-next.amountCents, "USD")} comes off the next money you get.
        </p>
      ) : null}

      <div className="grid gap-x-14 gap-y-10 xl:grid-cols-2">
        <Orders hidesDay nothing="Once an order has been with its buyer for a week, it shows up here." orders={next} title={`On ${friday}`} />
        <Orders nothing="Orders that aren’t ready to be paid out show up here." orders={later} title="Later" />
      </div>

      <PayoutDetails account={account} onSaved={() => Promise.all([reload(), refresh()]).then(() => undefined)} />

      <section className="mt-12">
        <h2 className="text-[1.375rem]">All your payouts</h2>
        {payouts.length ? (
          <ul className="mt-3 max-w-3xl border-b border-line">
            {payouts.map((payout) => (
              <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-line py-3" key={payout.id}>
                <div className="min-w-0">
                  <Link className="link font-medium" href={`/dashboard/seller/payouts/${payout.id}`}>
                    Friday {formatDay(payout.day)}
                  </Link>
                  <p className="text-sm">
                    <PayoutStatus payout={payout} />
                  </p>
                </div>
                <p className="figure text-xl">{formatMoney(payout.amountCents, "USD")}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-muted">Your first payout shows up here.</p>
        )}
      </section>
    </>
  );
}

function Orders({ hidesDay = false, nothing, orders: { count, orders }, title }: { hidesDay?: boolean; nothing: string; orders: WaitingOrders; title: string }) {
  return (
    <section className="min-w-0">
      <h2 className="text-[1.375rem]">{title}</h2>
      {orders.length ? (
        <ul className="mt-3 border-b border-line">
          {orders.map((order) => (
            <li className="flex items-baseline justify-between gap-6 border-t border-line py-2.5" key={order.orderNumber}>
              <div className="min-w-0">
                <p className="truncate font-medium">{order.orderNumber}</p>
                <p className="text-sm text-muted">{describe(order, hidesDay)}</p>
              </div>
              <p className="flex-none font-semibold">{formatMoney(order.amountCents, "USD")}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-muted">{nothing}</p>
      )}
      {count > orders.length ? <p className="mt-3 text-sm text-muted">and {plural(count - orders.length, "more order", "more orders")}</p> : null}
    </section>
  );
}

function describe({ amountCents, day, placedAt, waitsFor }: WaitingOrder, hidesDay: boolean) {
  if (amountCents < 0) {
    return "The buyer got money back";
  }

  const when = waitsFor === "SENDING" ? "you haven’t sent it yet" : waitsFor === "RETURN" ? "you haven’t settled it with the buyer yet" : day && !hidesDay ? `paid out on Friday ${formatDays(day, day)}` : "";

  return [`Bought ${formatDate(placedAt)}`, when].filter(Boolean).join(", ");
}
