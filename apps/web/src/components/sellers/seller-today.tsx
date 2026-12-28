"use client";

import { ReactNode, useCallback, useState } from "react";
import { useOwnData } from "@/components/auth/use-own-data";
import { DueDay } from "@/components/sellers/due-day";
import { useSeller } from "@/components/sellers/seller-shell";
import { PauseButton, PauseNotice } from "@/components/sellers/stall-pause";
import { StallSetup } from "@/components/sellers/stall-setup";
import Link from "@/components/ui/link";
import { Photo } from "@/components/ui/photo";
import { Figure, Figures, Loading, Notice, PageHead } from "@/components/ui/states";
import { useOnReturn } from "@/components/ui/use-on-return";
import { SalesChart } from "@/components/work/sales-chart";
import { formatCount, formatDate, formatDays, formatMoney, plural } from "@/lib/format";
import { getSellerToday, LowProduct, OrderToSend } from "@/lib/seller-dashboard";

const FIRST_ROWS = 5;
/** Of the things in one order, or of the sizes that one product is low in. */
const MOST_LINES = 3;

/** What a seller has to do first, and how the stall is doing. */
export function SellerToday() {
  const { error: stallError, overview, refresh } = useSeller();
  const { data: today, error, isLoading, reload } = useOwnData(getSellerToday, "We couldn’t load your stall. Please try again.");
  const showNewest = useCallback(() => Promise.all([reload(), refresh()]), [refresh, reload]);
  const problem = error || stallError;
  const notice = problem ? (
    <Notice className="mt-6">
      {problem}{" "}
      <button className="link" onClick={() => void showNewest()} type="button">
        Try again
      </button>
    </Notice>
  ) : null;

  // Sellers leave this page open all day.
  useOnReturn(showNewest);

  if (overview?.setup) {
    return <StallSetup notice={notice} setup={overview.setup} />;
  }

  // A new stall has another front page, so wait until we know which one it is.
  if (!today || !(overview || stallError)) {
    return (
      <>
        <PageHead title="Today" />
        {isLoading || !problem ? <Loading>Loading your stall...</Loading> : notice}
      </>
    );
  }

  const { nextPayout, rating, runningLow, sales, toSend } = today;
  const waitingReturns = overview?.waiting.returns ?? 0;
  const unreadMessages = overview?.waiting.messages ?? 0;
  const lastDays = `last ${sales.days.length} days`;

  return (
    <>
      <PageHead
        actions={
          <>
            <PauseButton />
            <Link className="btn btn-small" href="/dashboard/seller/products/new">
              Add a product
            </Link>
          </>
        }
        title={toSend.count ? `${plural(toSend.count, "order")} to send` : "Nothing to send right now"}
      />
      {notice}
      <PauseNotice />
      {overview?.store && overview.store.dispatchDays === null ? (
        <Notice className="mt-6">
          You haven’t set your delivery prices, so buyers pay nothing for delivery.{" "}
          <Link className="link" href="/dashboard/seller/delivery">
            Set delivery prices
          </Link>
        </Notice>
      ) : null}

      {waitingReturns ? (
        <Notice className="mt-6" tone="note">
          {waitingReturns === 1 ? "1 return is waiting for you." : `${formatCount(waitingReturns)} returns are waiting for you.`}{" "}
          <Link className="link" href="/dashboard/seller/returns">
            See your returns
          </Link>
        </Notice>
      ) : null}

      {unreadMessages ? (
        <Notice className="mt-6" tone="note">
          {unreadMessages === 1 ? "A buyer wrote to you." : `Buyers wrote to you in ${formatCount(unreadMessages)} conversations.`}{" "}
          <Link className="link" href="/dashboard/seller/messages">
            Read your messages
          </Link>
        </Notice>
      ) : null}

      {toSend.count ? (
        <Rows all={<Link className="link" href="/dashboard/seller/orders">See all your orders</Link>} className="mt-6" count={toSend.count}>
          {toSend.orders.map((order) => (
            <OrderRow key={order.id} order={order} />
          ))}
        </Rows>
      ) : (
        <p className="mt-4 max-w-xl text-muted">New orders show up here as soon as they’re paid.</p>
      )}

      {toSend.count > 1 ? (
        <p className="mt-3">
          <Link className="link" href="/dashboard/seller/orders/packing-slips">
            Print all packing slips
          </Link>
        </p>
      ) : null}

      <div className="my-10">
        <Figures>
          <Figure
            label={`Sales, ${lastDays}`}
            note={formatDays(sales.days[0].day, sales.days[sales.days.length - 1].day)}
            value={formatMoney(sales.cents, sales.currency)}
          />
          <Figure
            label={`Orders, ${lastDays}`}
            note={sales.orders ? `${formatMoney(sales.cents / sales.orders, sales.currency)} on average` : undefined}
            value={formatCount(sales.orders)}
          />
          <Figure
            label={`Next payout, Friday ${formatDays(nextPayout.day, nextPayout.day, "short")}`}
            note={
              <Link className="link" href="/dashboard/seller/payouts">
                {nextPayout.hasAccount ? "After our fee" : "Add where to send it"}
              </Link>
            }
            value={formatMoney(Math.max(nextPayout.amountCents, 0), "USD")}
          />
          <Figure
            label="Rating"
            note={
              rating.reviews ? (
                <Link className="link" href="/dashboard/seller/reviews">
                  {plural(rating.reviews, "review")}
                </Link>
              ) : (
                "Your first review shows up here"
              )
            }
            value={rating.reviews ? rating.average.toFixed(1) : "None yet"}
          />
        </Figures>
      </div>

      <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_300px] xl:gap-[52px]">
        <SalesChart
          currency={sales.currency}
          empty={`No sales in the last ${sales.days.length} days.`}
          note="After your discounts and refunds, without delivery and tax"
          parts={sales.days.map(({ cents, day }) => ({ cents, from: day, to: day }))}
          title="Sales by day"
        />
        <section>
          <h2 className="text-[1.375rem]">Running low</h2>
          {runningLow.count ? (
            <Rows all={<Link className="link" href="/dashboard/seller/products">See all your products</Link>} className="mt-3" count={runningLow.count}>
              {runningLow.products.map((product) => (
                <LowRow key={product.id} product={product} />
              ))}
            </Rows>
          ) : (
            <p className="mt-3 text-muted">{runningLow.onSale ? "Everything in the shop has enough stock." : "Nothing is in the shop yet."}</p>
          )}
        </section>
      </div>
    </>
  );
}

/** The first few rows, with the others behind a button. A very long list ends with a way to the rest. */
function Rows({ all, children, className, count }: { all: ReactNode; children: ReactNode[]; className: string; count: number }) {
  const [showsMore, setShowsMore] = useState(false);
  const more = children.length - FIRST_ROWS;

  return (
    <div className={className}>
      <ul className="border-b border-line">{showsMore ? children : children.slice(0, FIRST_ROWS)}</ul>
      {more > 0 ? (
        <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
          <button aria-expanded={showsMore} className="link py-1" onClick={() => setShowsMore(!showsMore)} type="button">
            {showsMore ? "Show fewer" : `Show ${more} more`}
          </button>
          {showsMore && count > children.length ? (
            <span className="py-1">
              These are {formatCount(children.length)} of {formatCount(count)}. {all}
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

function OrderRow({ order: { city, id: orderId, isBeingPacked, items, orderNumber, placedAt, sendBy } }: { order: OrderToSend }) {
  const more = items.length - MOST_LINES;
  const quantity = items.reduce((total, item) => total + item.quantity, 0);

  return (
    <li className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 border-t border-line py-3 sm:grid-cols-[52px_minmax(0,1fr)_auto] xl:grid-cols-[52px_minmax(0,1fr)_160px_auto]">
      <Photo alt="" className="h-[52px] w-[52px] self-start" src={items[0].productImage} />
      <div className="min-w-0">
        {items.slice(0, MOST_LINES).map(({ id, optionLabel, productTitle, quantity: many }) => (
          <div key={id}>
            <p className="flex font-medium">
              <span className="truncate">{productTitle}</span>
              {many > 1 ? <span className="flex-none whitespace-pre"> × {many}</span> : null}
            </p>
            {optionLabel ? <p className="truncate text-sm font-semibold">{optionLabel}</p> : null}
          </div>
        ))}
        {more > 0 ? <p className="text-sm">and {plural(more, "other thing")}</p> : null}
        <p className="truncate text-sm text-muted">{[orderNumber, plural(quantity, "item"), city].filter(Boolean).join(", ")}</p>
      </div>
      <div className="col-start-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:col-start-3 sm:grid sm:justify-items-end xl:contents">
        <div className="text-sm">
          {sendBy ? <DueDay className="font-semibold" sendBy={sendBy} /> : <p className="font-semibold">Paid {formatDate(placedAt)}</p>}
          {isBeingPacked ? <p className="text-muted">Being packed</p> : null}
        </div>
        <div className="flex items-center gap-5">
          <Link className="link" href={`/dashboard/seller/orders#${orderId}`}>
            Send<span className="sr-only"> order {orderNumber}</span>
          </Link>
          <Link className="btn btn-outline btn-small flex-none" href={`/dashboard/seller/orders/packing-slips?order=${orderId}`}>
            Packing slip<span className="sr-only"> for order {orderNumber}</span>
          </Link>
        </div>
      </div>
    </li>
  );
}

function StockLeft({ quantity }: { quantity: number }) {
  return <span className={`flex-none ${quantity ? "text-muted" : "font-semibold text-tomato"}`}>{quantity ? `${quantity} left` : "Sold out"}</span>;
}

function LowRow({ product: { id, image, options, stockQuantity, title } }: { product: LowProduct }) {
  const more = options.length - MOST_LINES;

  return (
    <li className="flex items-center gap-3.5 border-t border-line py-2.5">
      <Photo alt="" className="h-11 w-11 flex-none self-start" src={image} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate text-base font-medium">{title}</p>
        {options.length ? (
          options.slice(0, MOST_LINES).map((option) => (
            <p className="flex gap-2" key={option.name}>
              <span className="truncate text-muted">{option.name}</span> <StockLeft quantity={option.stockQuantity} />
            </p>
          ))
        ) : (
          <p>
            <StockLeft quantity={stockQuantity} />
          </p>
        )}
        {more > 0 ? <p className="text-muted">and {formatCount(more)} more</p> : null}
      </div>
      <Link className="link py-2 text-sm" href={`/dashboard/seller/products/stock#${id}`}>
        Restock<span className="sr-only"> {title}</span>
      </Link>
    </li>
  );
}
