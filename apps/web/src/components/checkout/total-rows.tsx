import type { useCartDelivery } from "@/components/checkout/use-cart-delivery";
import { Notice, SummaryRow } from "@/components/ui/states";
import type { CartSummary } from "@/lib/cart";
import { formatMoney, plural } from "@/lib/format";

type Quote = ReturnType<typeof useCartDelivery>;

/** Items, delivery and what they come to together, before anyone pays. */
export function TotalRows({ cart, quote }: { cart: CartSummary; quote: Quote }) {
  const { delivery, hasFailed, isChecking, tryAgain } = quote;
  const parcels = delivery?.stalls.length ?? 0;

  return (
    <div aria-busy={isChecking}>
      <dl>
        <SummaryRow label={plural(cart.totals.totalQuantity, "item")} value={formatMoney(cart.totals.subtotalCents, "USD")} />
        <SummaryRow label={parcels > 1 ? `Delivery, ${plural(parcels, "parcel")}` : "Delivery"} value={describePrice(quote)} />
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
        <p className={isChecking ? "text-muted" : ""}>{totalWith(cart, quote)}</p>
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

export function totalWith(cart: CartSummary, { delivery }: Quote) {
  return formatMoney(cart.totals.subtotalCents + (delivery?.totalCents ?? 0), "USD");
}
