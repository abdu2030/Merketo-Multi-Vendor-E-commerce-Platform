import { SummaryRow } from "@/components/ui/states";
import { formatMoney } from "@/lib/format";
import type { OrderDetail } from "@/lib/orders";

/** What an order cost, line by line, and the total. */
export function PaymentRows({ order: { discountCode, taxBasisPoints, totals } }: { order: OrderDetail }) {
  const { currency, discountCents, shippingCents, subtotalCents, taxCents, totalCents } = totals;

  return (
    <>
      <dl className="mt-3">
        <SummaryRow label="Items" value={formatMoney(subtotalCents, currency)} />
        {shippingCents ? <SummaryRow label="Delivery" value={formatMoney(shippingCents, currency)} /> : null}
        {discountCents ? <SummaryRow label={discountCode ? `Discount, ${discountCode}` : "Discount"} value={`−${formatMoney(discountCents, currency)}`} /> : null}
        {taxCents ? <SummaryRow label={taxBasisPoints ? `Tax, ${taxBasisPoints / 100}%` : "Tax"} value={formatMoney(taxCents, currency)} /> : null}
      </dl>
      <p className="figure mt-3 flex justify-between border-t border-edge pt-3 text-2xl">
        <span>Total</span>
        <span>{formatMoney(totalCents, currency)}</span>
      </p>
    </>
  );
}
