"use client";

import { useState } from "react";
import { useOwnData } from "@/components/auth/use-own-data";
import { DueDay } from "@/components/sellers/due-day";
import { ThingsInParcel } from "@/components/sellers/things-in-parcel";
import Link from "@/components/ui/link";
import { LogoMark } from "@/components/ui/logo";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { addressLines } from "@/lib/addresses";
import { BRAND } from "@/lib/brand";
import { dayFromNow, formatDate, plural } from "@/lib/format";
import { getSellerOrders, needsSending, type PackingSlip, type SellerOrderItem, toPackingSlips } from "@/lib/seller-orders";

const ORDERS = "/dashboard/seller/orders";

/** What goes in the parcel, to print. One page for each parcel, and the rest of the site stays off the paper. */
export function PackingSlips({ orderId }: { orderId?: string }) {
  const { data: orders, error, isLoading, reload } = useOwnData(getSellerOrders, "We couldn’t load your orders. Please try again.");
  const slips = toPackingSlips(orders?.items ?? [], orderId);
  const back = (
    <Link className="mb-2 inline-block py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href={orderId ? `${ORDERS}#${orderId}` : ORDERS}>
      Back to your orders
    </Link>
  );

  if (!orders) {
    return (
      <>
        {back}
        <PageHead title="Packing slips" />
        {isLoading ? (
          <Loading>Loading your orders...</Loading>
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

  if (!slips.length) {
    return (
      <>
        {back}
        <Empty isPage title={orderId ? "There’s nothing to pack for this order" : "Nothing to pack right now"}>
          {orderId ? "It has arrived already, or it was cancelled." : "New orders show up here as soon as they’re paid."}
        </Empty>
      </>
    );
  }

  const isOne = slips.length === 1;

  return (
    <>
      {/* Browsers suggest this as the name of the file. */}
      <title>{isOne ? `Packing slip ${slips[0].items[0].order.orderNumber}` : `Packing slips ${dayFromNow()}`}</title>
      {/* Without a margin, there is no room for the date and address that browsers add. Each slip brings its own. */}
      <style>{"@page { margin: 0 }"}</style>
      <div className="max-w-3xl print:hidden">
        {back}
        <PageHead
          actions={
            <button className="btn" onClick={() => window.print()} type="button">
              Print
            </button>
          }
          title={isOne ? "Packing slip" : `${slips.length} packing slips`}
        >
          <p>{isOne ? "Put it in the parcel. It has no prices, so it can go in with a gift." : "Put each one in its parcel. They have no prices, so they can go in with a gift."}</p>
        </PageHead>
      </div>
      <div className="mt-7 grid max-w-3xl gap-8 print:mt-0 print:block print:max-w-none">
        {slips.map((slip) => (
          <Slip key={slip.items[0].id} slip={slip} stall={orders.store.name} />
        ))}
      </div>
    </>
  );
}

function Slip({ slip, stall }: { slip: PackingSlip; stall: string }) {
  const [{ buyer, courier, delivery, order, shippingAddress, trackingNumber }] = slip.items;
  /** What the seller leaves out for now. */
  const [without, setWithout] = useState<string[]>([]);
  const chosen = slip.items.filter(({ id }) => !without.includes(id));
  // What they chose can be cancelled while this page is open.
  const items = chosen.length ? chosen : slip.items;
  const separately = [...slip.items.filter((item) => !items.includes(item)), ...slip.separately];
  const count = items.reduce((total, { quantity }) => total + quantity, 0);
  const isHere = needsSending(items[0]);

  return (
    <article aria-label={`Slip for ${order.orderNumber}`} className="break-after-page last:break-after-auto">
      {isHere && slip.items.length > 1 ? (
        <ThingsInParcel
          className="mb-4 print:hidden"
          items={slip.items}
          legend="What goes in this parcel?"
          onChange={(things) => (things.length ? setWithout(slip.items.map(({ id }) => id).filter((id) => !things.includes(id))) : null)}
          things={items.map(({ id }) => id)}
        />
      ) : null}
      <div className="border border-line px-4 py-6 sm:px-8 sm:py-8 print:border-0 print:p-[14mm] print:[box-decoration-break:clone]">
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <h2 className="text-3xl [overflow-wrap:anywhere]">{stall}</h2>
            <p className="mt-1 text-muted">Packing slip</p>
          </div>
          <p className="flex flex-none items-center gap-2 font-display text-lg font-bold tracking-[-0.035em]">
            <LogoMark className="h-4 w-5 [print-color-adjust:exact]" />
            {BRAND}
          </p>
        </div>

        <div className="mt-6 grid gap-6 border-t border-line pt-5 sm:grid-cols-[minmax(0,1fr)_200px] print:grid-cols-[minmax(0,1fr)_200px]">
          <section>
            <h3 className="font-sans text-sm font-normal tracking-normal text-muted">Send to</h3>
            <address className="mt-1 text-xl not-italic [overflow-wrap:anywhere]">
              {[buyer.fullName, ...addressLines(shippingAddress ?? {}), shippingAddress?.phone].map((line, index) => (line ? <p key={index}>{line}</p> : null))}
            </address>
          </section>
          <dl className="grid content-start gap-3">
            <Fact label="Order">{order.orderNumber}</Fact>
            <Fact label="Paid">{formatDate(order.placedAt)}</Fact>
            {isHere || !trackingNumber ? null : <Fact label={courier ?? "Tracking number"}>{trackingNumber}</Fact>}
          </dl>
        </div>

        <table className="mt-7 w-full border-b border-line text-left">
          <thead className="text-sm text-muted">
            <tr>
              <th className="w-20 px-0 pb-2 font-normal" scope="col">
                Quantity
              </th>
              <th className="px-0 pb-2 font-normal" scope="col">
                In this parcel
              </th>
              <th className="w-16 px-0 pb-2 text-right font-normal" scope="col">
                Packed
              </th>
            </tr>
          </thead>
          <tbody className="align-top">
            {items.map(({ id, optionLabel, productTitle, quantity }) => (
              <tr className="break-inside-avoid border-t border-line" key={id}>
                <td className="px-0 py-2.5 text-xl font-semibold leading-6">{quantity}</td>
                <td className="px-0 py-2.5 [overflow-wrap:anywhere]">
                  {productTitle}
                  {optionLabel ? <span className="block font-semibold">{optionLabel}</span> : null}
                </td>
                <td className="px-0 py-2.5 text-right">
                  <span aria-hidden="true" className="inline-block h-5 w-5 border border-ink" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 font-semibold">{plural(count, "item")} in this parcel</p>
        {separately.length ? <p className="mt-1 [overflow-wrap:anywhere]">In another parcel: {separately.map(describe).join(", ")}</p> : null}

        <p className="mt-8 break-inside-avoid border-t border-line pt-4 text-sm text-muted">
          Is something missing or not right? Open your order with the link in your email. There you can write to {stall}, or ask to return something.
        </p>
      </div>
      {/* The buyer doesn't have to read when it was due. */}
      <div className="mt-2 flex flex-wrap gap-x-6 print:hidden">
        {isHere && delivery ? <DueDay sendBy={delivery.sendBy} /> : null}
        <Link className="link" href={`${ORDERS}#${order.id}`}>
          {isHere ? "Enter the tracking number" : "See the order"}
          <span className="sr-only"> {isHere ? "for " : ""}{order.orderNumber}</span>
        </Link>
      </div>
    </article>
  );
}

function Fact({ children, label }: { children: string; label: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

const describe = ({ optionLabel, productTitle, quantity }: SellerOrderItem) => `${quantity} × ${productTitle}${optionLabel ? ` (${optionLabel})` : ""}`;
