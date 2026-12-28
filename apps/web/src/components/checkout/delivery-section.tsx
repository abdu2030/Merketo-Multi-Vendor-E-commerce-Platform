import { CheckoutSection } from "@/components/checkout/checkout-section";
import type { useCartDelivery } from "@/components/checkout/use-cart-delivery";
import { StallName } from "@/components/ui/awning";
import Link from "@/components/ui/link";
import { Notice } from "@/components/ui/states";
import { groupByStore } from "@/lib/by-store";
import type { CartSummary } from "@/lib/cart";
import type { CartDelivery } from "@/lib/delivery";
import { formatDays, formatMoney } from "@/lib/format";

/** What each stall charges to send its parcel, and when it arrives. */
export function DeliverySection({ cart, quote }: { cart: CartSummary; quote: ReturnType<typeof useCartDelivery> }) {
  const { delivery, isChecking } = quote;
  const stalls = groupByStore(cart.items, (item) => item.product.store);
  const unreachable = delivery?.stalls.filter(({ delivers }) => !delivers) ?? [];

  return (
    <CheckoutSection title={stalls.length > 1 ? "Delivery from each stall" : "Delivery"}>
      <ul aria-busy={isChecking} className="mt-4 grid gap-x-7 gap-y-5 sm:grid-cols-2">
        {stalls.map(({ store }) => {
          const { price, when } = store.pause
            ? { price: "", when: "On a break, so you can’t buy from here now" }
            : describe(delivery?.stalls.find(({ storeId }) => storeId === store.id), isChecking);

          return (
            <li key={store.id}>
              <StallName className="font-semibold" store={store} />
              <div className={`mt-3 flex justify-between gap-4 rounded border border-edge px-4 py-3.5 ${isChecking ? "text-muted" : ""}`}>
                <p>{when}</p>
                <p className="font-semibold">{price}</p>
              </div>
            </li>
          );
        })}
      </ul>
      {unreachable.length ? (
        <Notice className="mt-5">
          {unreachable.map(({ storeName }) => storeName).join(" and ")} {unreachable.length === 1 ? "doesn’t" : "don’t"} deliver to {delivery?.country}. Choose
          another address, or{" "}
          <Link className="link" href="/cart">
            take those things out of your cart
          </Link>
          .
        </Notice>
      ) : null}
    </CheckoutSection>
  );
}

function describe(parcel: CartDelivery["stalls"][number] | undefined, isChecking: boolean) {
  if (!parcel) {
    return { price: "", when: isChecking ? "Checking the price..." : "We don’t know the price yet" };
  }

  if (!parcel.delivers) {
    return { price: "", when: "Can’t be delivered here" };
  }

  return {
    price: parcel.priceCents ? formatMoney(parcel.priceCents, "USD") : "Free",
    when: parcel.arrivesFrom && parcel.arrivesTo ? `Arrives ${formatDays(parcel.arrivesFrom, parcel.arrivesTo, "short")}` : "Delivery"
  };
}
