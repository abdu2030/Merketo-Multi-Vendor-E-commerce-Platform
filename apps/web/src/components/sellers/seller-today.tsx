"use client";

import Link from "@/components/ui/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { DueDay } from "@/components/sellers/due-day";
import { SalesByDay } from "@/components/sellers/sales-by-day";
import { needsAnswer, useSeller } from "@/components/sellers/seller-shell";
import { Photo } from "@/components/ui/photo";
import { Figure, Figures, Loading, Notice, PageHead } from "@/components/ui/states";
import { formatCount, formatDate, formatMoney, plural } from "@/lib/format";
import { getSellerProducts, SellerProduct } from "@/lib/seller-products";

const LOW_STOCK = 5;
const MOST_ROWS = 5;

export function SellerToday() {
  const { accessToken } = useAuth();
  const { error, isLoading, orders, overview, refresh, returns, toSend } = useSeller();
  const [products, setProducts] = useState<SellerProduct[]>([]);

  useEffect(() => {
    if (accessToken) {
      // Only the "Running low" list needs these. The products page reports any problem with them.
      getSellerProducts(accessToken).then(setProducts).catch(() => undefined);
    }
  }, [accessToken]);

  if (!orders || !overview) {
    return (
      <>
        <PageHead title="Today" />
        {isLoading ? (
          <Loading>Loading your stall...</Loading>
        ) : (
          <Notice className="mt-6">
            {error}{" "}
            <button className="link" onClick={() => void refresh()} type="button">
              Try again
            </button>
          </Notice>
        )}
      </>
    );
  }

  const sold = orders.items.filter(({ sellerFulfillmentStatus: status }) => status !== "CANCELLED" && status !== "REFUNDED");
  const salesCents = sold.reduce((sum, item) => sum + item.totalCents, 0);
  // What a buyer really paid is on each order.
  const notCounted = [sold.some(({ discount }) => discount) && "discounts", sold.some(({ refunds }) => refunds.length) && "refunds"].filter(Boolean).join(" and ");
  const itemsSold = sold.reduce((sum, item) => sum + item.quantity, 0);
  const onSale = products.filter(({ status }) => status === "APPROVED");
  const waitingReturns = returns?.returns.filter(needsAnswer).length ?? 0;
  const inReview = products.filter(({ status }) => status === "PENDING_REVIEW").length;
  const runningLow = onSale.filter(({ stockQuantity }) => stockQuantity <= LOW_STOCK).sort((a, b) => a.stockQuantity - b.stockQuantity);

  return (
    <>
      <PageHead
        actions={
          <Link className="btn btn-small" href="/dashboard/seller/products?new=1">
            Add a product
          </Link>
        }
        title={toSend.length ? `${plural(toSend.length, "order")} to send` : "Nothing to send right now"}
      />
      {error ? <Notice className="mt-6">{error}</Notice> : null}
      {overview.store && overview.store.dispatchDays === null ? (
        <Notice className="mt-6">
          You haven’t set your delivery prices, so buyers pay nothing for delivery.{" "}
          <Link className="link" href="/dashboard/seller/delivery">
            Set delivery prices
          </Link>
        </Notice>
      ) : null}

      {waitingReturns ? (
        <p className="mt-6 border-l-[3px] border-marigold bg-linen px-4 py-3">
          {waitingReturns === 1 ? "1 return is waiting for you." : `${waitingReturns} returns are waiting for you.`}{" "}
          <Link className="link" href="/dashboard/seller/returns">
            See your returns
          </Link>
        </p>
      ) : null}

      {toSend.length ? (
        <ul className="mt-6 border-b border-line">
          {toSend.slice(0, MOST_ROWS).map((item) => (
            <li className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 border-t border-line py-3 sm:grid-cols-[52px_minmax(0,1fr)_auto_120px]" key={item.id}>
              <Photo alt="" className="h-[52px] w-[52px]" src={item.productImage} />
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {item.productTitle}
                  {item.quantity > 1 ? ` × ${item.quantity}` : ""}
                </p>
                {item.optionLabel ? <p className="truncate text-sm font-semibold">{item.optionLabel}</p> : null}
                <p className="truncate text-sm text-muted">
                  {item.order.orderNumber}, {item.buyer.fullName}
                </p>
              </div>
              {item.delivery ? (
                <DueDay className="col-start-2 text-sm font-semibold sm:col-start-auto" sendBy={item.delivery.sendBy} />
              ) : (
                <p className="col-start-2 text-sm font-semibold sm:col-start-auto">
                  {item.sellerFulfillmentStatus === "PROCESSING" ? "Being packed" : `Paid ${formatDate(item.order.placedAt)}`}
                </p>
              )}
              <Link aria-label={`Send ${item.productTitle}`} className="btn btn-outline btn-small col-start-2 w-fit sm:col-start-auto sm:w-full" href="/dashboard/seller/orders">
                Send
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 max-w-xl text-muted">New orders show up here as soon as they’re paid.</p>
      )}
      {toSend.length > MOST_ROWS ? (
        <Link className="link mt-4 inline-block" href="/dashboard/seller/orders">
          See all {toSend.length} orders to send
        </Link>
      ) : null}

      <div className="my-10">
        <Figures>
          <Figure label="Sales" note={`${plural(itemsSold, "item")} sold${notCounted ? `, before ${notCounted}` : ""}`} value={formatMoney(salesCents, orders.metrics.currency)} />
          <Figure label="Orders" note={`${formatCount(toSend.length)} still to send`} value={formatCount(orders.metrics.orders)} />
          <Figure
            label="Products on sale"
            note={inReview ? `${formatCount(inReview)} in review` : `${plural(overview.metrics.products, "product")} in all`}
            value={formatCount(onSale.length)}
          />
        </Figures>
      </div>

      <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_300px] xl:gap-[52px]">
        <SalesByDay currency={orders.metrics.currency} items={sold} />
        <section>
          <h2 className="text-[1.375rem]">Running low</h2>
          {runningLow.length ? (
            <ul className="mt-3 border-b border-line">
              {runningLow.slice(0, MOST_ROWS).map((product) => (
                <li className="flex items-center gap-3.5 border-t border-line py-2.5" key={product.id}>
                  <Photo alt="" className="h-11 w-11 flex-none" src={product.images[0]?.url} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{product.title}</p>
                    <p className={`text-sm ${product.stockQuantity ? "text-muted" : "font-semibold text-tomato"}`}>
                      {product.stockQuantity ? `${product.stockQuantity} left` : "Sold out"}
                    </p>
                  </div>
                  <Link aria-label={`Restock ${product.title}`} className="link py-2 text-sm" href={`/dashboard/seller/products?edit=${product.id}`}>
                    Restock
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-muted">{onSale.length ? "Everything on sale has enough stock." : "Nothing is on sale yet."}</p>
          )}
        </section>
      </div>
    </>
  );
}
