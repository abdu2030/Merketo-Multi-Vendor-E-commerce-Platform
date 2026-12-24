import type { useCartDelivery } from "@/components/checkout/use-cart-delivery";
import { Notice, SummaryRow } from "@/components/ui/states";
import type { CartSummary } from "@/lib/cart";
import type { CartDiscount } from "@/lib/discounts";
import { formatMoney, plural } from "@/lib/format";

type Quote = ReturnType<typeof useCartDelivery>;

/** Items, delivery, any discount and what they come to together, before anyone pays. */
export function TotalRows({ cart, discount = null, quote }: { cart: CartSummary; discount?: CartDiscount | null; quote: Quote }) {
  const { delivery, hasFailed, isChecking, tryAgain } = quote;
  const parcels = delivery?.stalls.length ?? 0;
  const lessCents = centsOff(quote, discount);

  return (
    <div aria-busy={isChecking}>
      <dl>
        <SummaryRow label={plural(cart.totals.totalQuantity, "item")} value={formatMoney(cart.totals.subtotalCents, "USD")} />
        <SummaryRow label={parcels > 1 ? `Delivery, ${plural(parcels, "parcel")}` : "Delivery"} value={describePrice(quote)} />
        {discount && lessCents ? <SummaryRow label={`Discount, ${discount.code}`} value={`−${formatMoney(lessCents, "USD")}`} /> : null}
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
        <p className={isChecking ? "text-muted" : ""}>{totalWith(cart, quote, discount)}</p>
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

/** A total without delivery can't lose the price of it either. */
function centsOff({ delivery }: Quote, discount: CartDiscount | null) {
  return discount && (delivery || discount.kind !== "FREE_DELIVERY") ? discount.cents : 0;
}

export function totalWith(cart: CartSummary, quote: Quote, discount: CartDiscount | null = null) {
  return formatMoney(cart.totals.subtotalCents + (quote.delivery?.totalCents ?? 0) - centsOff(quote, discount), "USD");
}
