import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { RefundList } from "@/components/orders/refund-list";
import { ParcelProgress } from "@/components/orders/parcel-progress";
import { Awning, stallColor } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";
import { SummaryRow } from "@/components/ui/states";
import { addressLines } from "@/lib/addresses";
import { formatDate, formatMoney } from "@/lib/format";
import type { BuyerOrderDetail } from "@/lib/orders";
import type { Refund } from "@/lib/refunds";

/** One order, for whoever may see it. */
export function OrderView({
  children,
  heading,
  order,
  renderBelowItem,
  renderParcelAction,
  renderRefundAction,
  viewer = "buyer"
}: {
  /** What just happened, above the parcels. */
  children?: ReactNode;
  /** Instead of telling the buyer how far it is. */
  heading?: string;
  order: BuyerOrderDetail;
  renderBelowItem?: (item: OrderItem) => ReactNode;
  renderParcelAction?: (items: OrderItem[]) => ReactNode;
  renderRefundAction?: (refund: Refund) => ReactNode;
  viewer?: "admin" | "buyer";
}) {
  const { currency, discountCents, shippingCents, subtotalCents, taxCents, totalCents } = order.totals;
  const parcels = groupByParcel(order.items);
  const { label, phone } = order.shippingAddress ?? {};
  const lines = [label, ...addressLines(order.shippingAddress ?? {}), phone].flatMap((line) => line || []);

  return (
    <>
      <h1 className="text-4xl lg:text-5xl">{heading ?? headingFor(order.status, parcels)}</h1>
      <p className="mt-3 text-muted">
        Order {order.orderNumber}, placed {formatDate(order.placedAt)}
      </p>
      {children}

      <div className="mt-7 grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start xl:gap-12">
        <div className="grid gap-5">
          {parcels.map((items) => {
            const [{ id, store, trackingPage }] = items;

            return (
              <section aria-label={`Parcel from ${store.name}`} className="border border-t-0 border-line" key={id}>
                <Awning color={stallColor(store.slug)} />
                <div className="px-3.5 pb-5 pt-2.5 sm:px-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-6">
                    <h2 className="font-sans text-base font-semibold tracking-normal">
                      <Link className="inline-block py-1 underline-offset-4 hover:underline" href={`/stalls/${store.slug}`}>
                        {store.name}
                      </Link>
                    </h2>
                    {trackingPage ? (
                      <a className="link py-1 text-sm" href={trackingPage} rel="noreferrer" target="_blank">
                        Track parcel<span className="sr-only"> from {store.name}, opens in a new tab</span>
                      </a>
                    ) : null}
                    {renderParcelAction?.(items)}
                  </div>
                  <ParcelProgress item={items[0]} paidAt={order.placedAt} promise={order.deliveries.find(({ storeId }) => storeId === store.id)} />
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
                      {renderBelowItem?.(item)}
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
              {discountCents ? (
                <SummaryRow label={order.discountCode ? `Discount, ${order.discountCode}` : "Discount"} value={`−${formatMoney(discountCents, currency)}`} />
              ) : null}
              {taxCents ? <SummaryRow label={order.taxBasisPoints ? `Tax, ${order.taxBasisPoints / 100}%` : "Tax"} value={formatMoney(taxCents, currency)} /> : null}
            </dl>
            <p className="figure mt-3 flex justify-between border-t border-edge pt-3 text-2xl">
              <span>Total</span>
              <span>{formatMoney(totalCents, currency)}</span>
            </p>
          </section>
          <RefundList order={order} renderAction={renderRefundAction} viewer={viewer} />
          <section>
            <h2 className="text-xl">Delivering to</h2>
            <address className="mt-2 not-italic">
              {lines.length ? lines.map((line, index) => <p key={index}>{line}</p>) : <p>No address was saved with this order.</p>}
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

export type OrderItem = BuyerOrderDetail["items"][number];

/** A stall can send its things separately, so a parcel is what shares a stall, a stage, a courier and a tracking number. */
function groupByParcel(items: OrderItem[]) {
  const parcels = new Map<string, OrderItem[]>();

  for (const item of items) {
    const key = [item.store.id, item.sellerFulfillmentStatus, item.courier, item.trackingNumber].join("|");
    parcels.set(key, [...(parcels.get(key) ?? []), item]);
  }

  return [...parcels.values()];
}

function headingFor(orderStatus: BuyerOrderDetail["status"], parcels: OrderItem[][]) {
  if (orderStatus === "CANCELLED") return "This order was cancelled";
  if (orderStatus === "REFUNDED") return "This order was refunded";

  // What was cancelled or refunded says so itself. This is about the rest.
  const statuses = parcels.map(([{ sellerFulfillmentStatus }]) => sellerFulfillmentStatus).filter((status) => status !== "CANCELLED" && status !== "REFUNDED");
  const delivered = statuses.filter((status) => status === "DELIVERED").length;
  const onTheWay = statuses.filter((status) => status === "SHIPPED").length;

  if (statuses.length && delivered === statuses.length) return statuses.length === 1 ? "Your parcel has arrived" : "Every parcel has arrived";
  if (onTheWay) return statuses.length === 1 ? "Your parcel is on the way" : `${onTheWay} of ${statuses.length} parcels on the way`;
  if (delivered) return `${delivered} of ${statuses.length} parcels delivered`;
  if (statuses.includes("PROCESSING")) return "Your order is being packed";

  return "Your order is placed";
}
