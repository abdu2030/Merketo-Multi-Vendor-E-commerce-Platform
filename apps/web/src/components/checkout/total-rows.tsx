import type { useCartDelivery } from "@/components/checkout/use-cart-delivery";
import type { useDiscount } from "@/components/checkout/use-discount";
import { Notice, SummaryRow } from "@/components/ui/states";
import type { CartSummary } from "@/lib/cart";
import type { CartDiscount } from "@/lib/discounts";
import { formatMoney, plural } from "@/lib/format";

type Quote = ReturnType<typeof useCartDelivery>;
type Discount = Pick<ReturnType<typeof useDiscount>, "applied" | "isChecking">;

/** Items, delivery, any discount, any tax and what they come to together, before anyone pays. */
export function TotalRows({ cart, discount, quote }: { cart: CartSummary; discount?: Discount; quote: Quote }) {
  const { delivery, hasFailed, tryAgain } = quote;
  const applied = discount?.applied ?? null;
  const isChecking = quote.isChecking || Boolean(discount?.isChecking);
  const parcels = delivery?.stalls.length ?? 0;
  const { lessCents, tax, totalCents } = sumUp(cart, quote, applied);

  return (
    <div aria-busy={isChecking}>
      <dl>
        <SummaryRow label={plural(cart.totals.totalQuantity, "item")} value={formatMoney(cart.totals.subtotalCents, "USD")} />
        <SummaryRow label={parcels > 1 ? `Delivery, ${plural(parcels, "parcel")}` : "Delivery"} value={describePrice(quote)} />
        {applied && lessCents ? <SummaryRow label={`Discount, ${applied.code}`} value={`−${formatMoney(lessCents, "USD")}`} /> : null}
        {tax?.cents ? <SummaryRow label={`Tax, ${tax.basisPoints / 100}%`} value={formatMoney(tax.cents, "USD")} /> : null}
      </dl>
      {hasFailed ? (
        <Notice className="mt-3 lg:bg-paper">
          We couldn’t check what delivery costs.{" "}
          <button className="link" onClick={tryAgain} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      <div className="figure mt-4 flex justify-between gap-4 border-t border-edge pt-4 text-2xl lg:text-3xl">
        <p>Total</p>
        <p className={isChecking ? "text-muted" : ""}>{formatMoney(totalCents, "USD")}</p>
      </div>
    </div>
  );
}

function describePrice({ delivery, isChecking }: Quote) {
  if (!delivery) {
    return isChecking ? "Checking..." : "Not known";
  }

  if (delivery.stalls.some(({ delivers }) => !delivers)) {
    return "Not possible";
  }

  return delivery.totalCents ? formatMoney(delivery.totalCents, "USD") : "Free";
}

export function sumUp(cart: CartSummary, { delivery }: Pick<Quote, "delivery">, discount: CartDiscount | null) {
  // A total without delivery can't lose the price of it either.
  const lessCents = discount && (delivery || discount.kind !== "FREE_DELIVERY") ? discount.cents : 0;
  const tax = delivery && (discount ?? delivery).tax;

  return { lessCents, tax, totalCents: cart.totals.subtotalCents + (delivery?.totalCents ?? 0) - lessCents + (tax?.cents ?? 0) };
}

export function totalWith(cart: CartSummary, quote: Quote, discount: CartDiscount | null = null) {
  return formatMoney(sumUp(cart, quote, discount).totalCents, "USD");
}
