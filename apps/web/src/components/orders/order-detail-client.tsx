"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { ParcelProgress } from "@/components/orders/parcel-progress";
import { ProductReviewsPanel } from "@/components/reviews/product-reviews-panel";
import { Awning, stallColor } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { Empty, Loading, SummaryRow } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { BuyerOrderDetail, getBuyerOrder } from "@/lib/orders";

export function OrderDetailClient({ orderId }: { orderId: string }) {
  const { accessToken, isLoading: authLoading } = useAuth();
  const [order, setOrder] = useState<BuyerOrderDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrder = useCallback(async () => {
    if (!accessToken) {
      setOrder(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      setOrder(await getBuyerOrder(accessToken, orderId));
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 404
          ? "Check the link, or find it in your orders."
          : "Check your connection, wait a minute, then try again."
      );
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, orderId]);

  useEffect(() => {
    if (!authLoading) {
      void loadOrder();
    }
  }, [authLoading, loadOrder]);

  if (authLoading || isLoading) {
    return <Loading>Loading your order...</Loading>;
  }

  if (error || !order) {
    return (
      <Empty
        action={
          <>
            <button className="btn" onClick={() => void loadOrder()} type="button">
              Try again
            </button>
            <Link className="link" href="/dashboard/orders">
              See your orders
            </Link>
          </>
        }
        isPage
        title="We couldn’t find that order"
      >
        {error}
      </Empty>
    );
  }

  const { currency, discountCents, shippingCents, subtotalCents, taxCents, totalCents } = order.totals;
  const parcels = groupByParcel(order.items);
  const addressLines = formatAddress(order.shippingAddress);
  const canReview = ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"].includes(order.status);

  return (
    <>
      <Link className="inline-block py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href="/dashboard/orders">
        Your orders
      </Link>
      <h1 className="mt-2 text-4xl lg:text-5xl">{headingFor(order.status, parcels)}</h1>
      <p className="mt-3 text-muted">
        Order {order.orderNumber}, placed {formatDate(order.placedAt)}
      </p>

      <div className="mt-7 grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start xl:gap-12">
        <div className="grid gap-5">
          {parcels.map((items) => {
            const [{ id, sellerFulfillmentStatus, store, trackingNumber }] = items;

            return (
              <section aria-label={`Parcel from ${store.name}`} className="border border-t-0 border-line" key={id}>
                <Awning color={stallColor(store.slug)} />
                <div className="px-3.5 pb-5 pt-2.5 sm:px-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-6">
                    <h2 className="font-sans text-base font-semibold tracking-normal">{store.name}</h2>
                    <Link className="link text-sm" href={`/products?storeSlug=${store.slug}`}>
                      Visit stall
                    </Link>
                  </div>
                  <ParcelProgress
                    paidAt={formatDateTime(order.placedAt)}
                    status={sellerFulfillmentStatus}
                    trackingNumber={trackingNumber}
                  />
                  {items.map((item) => (
                    <article className="mt-5 border-t border-line pt-5" key={item.id}>
                      <div className="flex gap-4">
                        <Photo alt="" className="h-[72px] w-[72px] flex-none" src={item.productImage} />
                        <div className="min-w-0 flex-1">
                          <Link className="inline-block break-words py-0.5 font-medium underline-offset-4 hover:underline" href={`/products/${item.product.slug}`}>
                            {item.productTitle}
                          </Link>
                          {item.optionLabel ? <p className="break-words text-sm text-muted">{item.optionLabel}</p> : null}
                          <p className="text-sm text-muted">
                            Quantity {item.quantity}
                            {item.quantity > 1 ? `, ${formatMoney(item.unitPriceCents, currency)} each` : null}
                          </p>
                        </div>
                        <p className="font-semibold">{formatMoney(item.totalCents, currency)}</p>
                      </div>
                      {canReview ? (
                        <div className="mt-4">
                          <ProductReviewsPanel compact productId={item.productId} productTitle={item.productTitle} showList={false} />
                        </div>
                      ) : null}
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <aside className="grid gap-7 bg-linen p-5 sm:p-6">
          <section>
            <h2 className="text-xl">Payment</h2>
            <dl className="mt-3">
              <SummaryRow label="Items" value={formatMoney(subtotalCents, currency)} />
              {shippingCents ? <SummaryRow label="Delivery" value={formatMoney(shippingCents, currency)} /> : null}
              {taxCents ? <SummaryRow label="Tax" value={formatMoney(taxCents, currency)} /> : null}
              {discountCents ? <SummaryRow label="Discount" value={`−${formatMoney(discountCents, currency)}`} /> : null}
            </dl>
            <p className="figure mt-3 flex justify-between border-t border-edge pt-3 text-2xl">
              <span>Total</span>
              <span>{formatMoney(totalCents, currency)}</span>
            </p>
          </section>
          <section>
            <h2 className="text-xl">Delivering to</h2>
            <address className="mt-2 not-italic">
              {addressLines.length ? addressLines.map((line) => <p key={line}>{line}</p>) : <p>No address was saved with this order.</p>}
            </address>
          </section>
          {order.payment?.providerRef ? (
            <section>
              <h2 className="text-xl">Payment reference</h2>
              <p className="mt-2 break-all text-sm text-muted">{order.payment.providerRef}</p>
            </section>
          ) : null}
        </aside>
      </div>
    </>
  );
}

type OrderItem = BuyerOrderDetail["items"][number];

/** A stall can send its things separately, so a parcel is what shares a stall, a stage and a tracking number. */
function groupByParcel(items: OrderItem[]) {
  const parcels = new Map<string, OrderItem[]>();

  for (const item of items) {
    const key = [item.store.id, item.sellerFulfillmentStatus, item.trackingNumber].join("|");
    parcels.set(key, [...(parcels.get(key) ?? []), item]);
  }

  return [...parcels.values()];
}

function headingFor(orderStatus: BuyerOrderDetail["status"], parcels: OrderItem[][]) {
  if (orderStatus === "CANCELLED") return "This order was cancelled";
  if (orderStatus === "REFUNDED") return "This order was refunded";

  const statuses = parcels.map(([{ sellerFulfillmentStatus }]) => sellerFulfillmentStatus);
  const delivered = statuses.filter((status) => status === "DELIVERED").length;
  const onTheWay = statuses.filter((status) => status === "SHIPPED").length;

  if (statuses.length && delivered === statuses.length) return statuses.length === 1 ? "Your parcel has arrived" : "Every parcel has arrived";
  if (onTheWay) return statuses.length === 1 ? "Your parcel is on the way" : `${onTheWay} of ${statuses.length} parcels on the way`;
  if (delivered) return `${delivered} of ${statuses.length} parcels delivered`;
  if (statuses.includes("PROCESSING")) return "Your order is being packed";

  return "Your order is placed";
}

function formatAddress(address: unknown) {
  if (!address || typeof address !== "object") {
    return [];
  }

  const record = address as Record<string, unknown>;
  const lines = [record.label, record.line1, record.line2, [record.city, record.state, record.postalCode].filter(Boolean).join(", "), record.country]
    .filter((line): line is string => typeof line === "string" && line.trim().length > 0)
    .map((line) => line.trim());

  return lines;
}
