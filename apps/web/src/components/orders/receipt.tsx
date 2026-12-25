"use client";

import type { OrderItem } from "@/components/orders/order-view";
import { PaymentRows } from "@/components/orders/payment-rows";
import { RefundList } from "@/components/orders/refund-list";
import Link from "@/components/ui/link";
import { LogoMark } from "@/components/ui/logo";
import { Empty } from "@/components/ui/states";
import { addressLines } from "@/lib/addresses";
import { BRAND } from "@/lib/brand";
import { formatDate, formatMoney } from "@/lib/format";
import { type BuyerOrderDetail, type OrderAccess, wasPaid } from "@/lib/orders";

/** What someone paid, to print or to keep as a file. The rest of the site stays off the paper. */
export function Receipt({ access, order }: { access: OrderAccess; order: BuyerOrderDetail }) {
  const { buyerName, deliveries, items, orderNumber, placedAt, totals } = order;
  const address = addressLines(order.shippingAddress ?? {});
  const stalls = [...new Set(items.map(({ store }) => store.id))].map((storeId) => ({
    delivery: deliveries.find((one) => one.storeId === storeId),
    items: items.filter(({ store }) => store.id === storeId)
  }));

  const back = (
    <Link className="mb-2 inline-block py-1 text-sm text-muted underline underline-offset-4 hover:text-ink print:hidden" href={access.page}>
      Back to the order
    </Link>
  );

  if (!wasPaid(order)) {
    return (
      <>
        {back}
        <Empty isPage title="There’s no receipt for this order">
          It hasn’t been paid.
        </Empty>
      </>
    );
  }

  return (
    <>
      {/* Browsers suggest this as the name of the file. */}
      <title>{`Receipt ${orderNumber}`}</title>
      {/* Without a margin, there is no room for the date and address that browsers add. The receipt brings its own. */}
      <style>{"@page { margin: 0 }"}</style>
      {back}
      <div className="max-w-3xl print:max-w-none print:p-[14mm] print:[box-decoration-break:clone]">
        <div className="flex items-start justify-between gap-6">
          <h1 className="text-4xl lg:text-5xl">Receipt</h1>
          <p className="flex items-center gap-2 font-display text-xl font-bold tracking-[-0.035em]">
            <LogoMark className="h-[18px] w-[22px] [print-color-adjust:exact]" />
            {BRAND}
          </p>
        </div>
        <p className="mt-3 text-muted">
          Order {orderNumber}, paid {formatDate(placedAt)}
        </p>

        <div className="mt-7 grid gap-6 border-t border-line pt-5 sm:grid-cols-2 print:grid-cols-2">
          {buyerName ? (
            <section>
              <h2 className="font-sans text-sm font-normal tracking-normal text-muted">Bought by</h2>
              <p className="mt-1 break-words">{buyerName}</p>
            </section>
          ) : null}
          {address.length ? (
            <section>
              <h2 className="font-sans text-sm font-normal tracking-normal text-muted">Delivery address</h2>
              <address className="mt-1 break-words not-italic">
                {address.map((line, index) => (
                  <span className="block" key={index}>
                    {line}
                  </span>
                ))}
              </address>
            </section>
          ) : null}
        </div>

        {stalls.map(({ delivery, items: theirs }) => (
          <StallTable currency={totals.currency} deliveryCents={delivery?.priceCents} items={theirs} key={theirs[0].store.id} />
        ))}

        <div className="mt-8 grid gap-7 break-inside-avoid sm:ml-auto sm:max-w-sm print:ml-auto print:w-1/2">
          <section>
            <h2 className="text-xl">Payment</h2>
            <PaymentRows order={order} />
          </section>
          <RefundList order={order} viewer="buyer" />
        </div>

        <p className="mt-8 border-t border-line pt-4 text-sm text-muted">
          All prices are in {totals.currency}. Each stall sells its own things, and {BRAND} took the payment.
        </p>
        <div className="mt-7 print:hidden">
          <button className="btn" onClick={() => window.print()} type="button">
            Print or save
          </button>
          <p className="mt-3 text-sm text-muted">To keep it as a file, choose “Save as PDF” where you pick a printer.</p>
        </div>
      </div>
    </>
  );
}

function StallTable({ currency, deliveryCents, items }: { currency: string; deliveryCents?: number; items: OrderItem[] }) {
  return (
    <table className="mt-8 w-full border-b border-line text-left">
      <caption className="pb-2 text-left font-display text-xl font-semibold [overflow-wrap:anywhere]">{items[0].store.name}</caption>
      <thead className="text-sm text-muted">
        <tr>
          <th className="px-0 pb-2 font-normal" scope="col">
            Item
          </th>
          <th className="w-[4.5rem] px-0 pb-2 text-right font-normal sm:w-24" scope="col">
            Quantity
          </th>
          <th className="w-[4.75rem] px-0 pb-2 text-right font-normal sm:w-32" scope="col">
            Each
          </th>
          <th className="w-[5.25rem] px-0 pb-2 text-right font-normal sm:w-32" scope="col">
            Total
          </th>
        </tr>
      </thead>
      <tbody className="align-top">
        {items.map(({ id, optionLabel, productTitle, quantity, totalCents, unitPriceCents }) => (
          <tr className="break-inside-avoid border-t border-line" key={id}>
            <td className="px-0 py-2.5 [overflow-wrap:anywhere]">
              {productTitle}
              {optionLabel ? <span className="block text-sm text-muted">{optionLabel}</span> : null}
            </td>
            <td className="px-0 py-2.5 text-right">{quantity}</td>
            <td className="py-2.5 pl-2 pr-0 text-right">{formatMoney(unitPriceCents, currency)}</td>
            <td className="py-2.5 pl-2 pr-0 text-right">{formatMoney(totalCents, currency)}</td>
          </tr>
        ))}
        {deliveryCents === undefined ? null : (
          <tr className="border-t border-line">
            <td className="px-0 py-2.5" colSpan={3}>
              Delivery
            </td>
            <td className="px-0 py-2.5 text-right">{deliveryCents ? formatMoney(deliveryCents, currency) : "Free"}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
